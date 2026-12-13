import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submissionSourceFiles } from '../build-submission.mjs';

test('Submission sources exclude local files, private data, media and deleted paths', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-submission-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('init', '--quiet');

  const clips = 'eval/benchmark/clips/provided';
  const write = (file) => {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'fixture content\n');
  };
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env.*\n!.env.example\n');
  for (const file of ['.env.example', '.env.private', `${clips}/README.md`, `${clips}/capture.wav`, 'docs/presentation/prototype-video/source.html', 'playback.mp4', 'removed.txt', 'src.ts']) write(file);
  git('add', '--all');
  git('add', '--force', '.env.private');
  fs.unlinkSync(path.join(dir, 'removed.txt'));
  write('.env.local');
  write('scratch.txt');

  assert.deepEqual(submissionSourceFiles(dir), [
    '.env.example', '.gitignore', 'docs/presentation/prototype-video/source.html', `${clips}/README.md`, 'src.ts',
  ]);
});
