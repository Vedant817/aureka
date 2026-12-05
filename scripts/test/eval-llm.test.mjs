import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('Real LLM evaluator refuses offline fallback and reports BLOCKED without credentials', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-eval-cli-'));
  try {
    const env = { ...process.env, SARVAM_API_KEY: '', GEMINI_API_KEY: '', ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '', LLM_API_KEY: '', EVAL_LLM_PROVIDER: '' };
    for (const args of [[], ['--provider=offline_deterministic'], ['--provider=gemini']]) {
      const run = spawnSync(process.execPath, ['--no-warnings', 'eval/benchmark/run-eval-llm.ts', '--require-live', `--output-dir=${dir}`, ...args], { env, encoding: 'utf8', timeout: 20000 });
      assert.equal(run.status, 2, run.stderr);
      assert.match(run.stdout, /STATUS: BLOCKED/);
      const result = JSON.parse(fs.readFileSync(path.join(dir, 'eval-llm-latest.json')));
      assert.equal(result.status, 'BLOCKED');
      assert.equal(result.smokeSuiteCount, 60); // 58 core + two Tamil smoke-only examples.
      assert.equal(result.unseenSplitCount, 25);
      assert.equal(result.smokeSuite, undefined);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
