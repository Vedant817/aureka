import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submissionSourceFiles } from '../build-submission.mjs';

function submissionFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-submission-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('init', '--quiet');

  const write = (file) => {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'fixture content\n');
  };
  return { dir, git, write };
}

test('Submission sources exclude local assets, ignored code, private data, media and deleted docs', (t) => {
  const { dir, git, write } = submissionFixture(t);
  const clips = 'eval/benchmark/clips/provided';
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env.*\n!.env.example\napps/web/src/local.ts\n');
  for (const file of ['.env.example', '.env.private', `${clips}/README.md`, `${clips}/capture.wav`, 'docs/presentation/prototype-video/source.html', 'playback.mp4', 'apps/web/README.md', 'removed.txt', 'src.ts']) write(file);
  git('add', '--all');
  git('add', '--force', '.env.private');
  fs.unlinkSync(path.join(dir, 'removed.txt'));
  fs.unlinkSync(path.join(dir, 'apps/web/README.md'));
  write('.env.local');
  write('scratch.txt');
  write('design notes.pdf');
  write('user-upload.zip');
  write('apps/web/src/local.ts');
  write(`${clips}/local-loader.ts`);

  assert.deepEqual(submissionSourceFiles(dir), [
    '.env.example', '.gitignore', 'docs/presentation/prototype-video/source.html', `${clips}/README.md`, 'src.ts',
  ]);
});

test('Submission refuses untracked runtime sources until they are staged', (t) => {
  const { dir, git, write } = submissionFixture(t);
  const file = 'packages/voice/src/telephony.ts';
  write(file);
  assert.throws(() => submissionSourceFiles(dir), /Untracked runtime source: packages\/voice\/src\/telephony\.ts/);

  git('add', '--', file);
  assert.deepEqual(submissionSourceFiles(dir), [file]);
});

test('Submission refuses missing tracked runtime sources until deletion is staged', (t) => {
  const { dir, git, write } = submissionFixture(t);
  const file = 'apps/web/src/removed.tsx';
  write(file);
  git('add', '--', file);
  fs.unlinkSync(path.join(dir, file));
  assert.throws(() => submissionSourceFiles(dir), /Tracked runtime source is missing or cannot be packaged: apps\/web\/src\/removed\.tsx/);

  git('add', '--update', '--', file);
  assert.deepEqual(submissionSourceFiles(dir), []);
});
