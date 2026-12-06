import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { BankStageTimer } from '../src/bankTiming.ts';
import type { BankClient, BankReadReq } from '@aureka/bank';

test('Actual bank stage timing isolates concurrent turns and counts in-flight timeout work without a guessed fraction', async () => {
  const timer = new BankStageTimer();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const bank = timer.wrap({ read: async () => { await pending; return {}; }, card: async () => ({}), status: async () => ({}) } as BankClient);
  const req: BankReadReq = { op: 'read_balance', customerId: 'fixture-customer', account: 'savings', idemKey: 'fixture-read' };
  const active = timer.run(async () => {
    const start = performance.now();
    const request = bank.read(req);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const elapsed = timer.elapsedMs();
    assert.ok(elapsed >= 20); assert.ok(elapsed <= performance.now() - start + 2);
    release(); await request;
    return timer.elapsedMs();
  });
  const unrelated = await timer.run(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); return timer.elapsedMs(); });
  assert.equal(unrelated, 0);
  assert.ok(await active >= 20);
  assert.equal(timer.elapsedMs(), 0);
});

test('Overlapping bank calls contribute union wall time instead of double-counting latency', async () => {
  const timer = new BankStageTimer();
  let resolve!: () => void;
  const both = new Promise<void>((done) => { resolve = done; });
  const bank = timer.wrap({ read: async () => both, card: async () => both, status: async () => both } as BankClient);
  await timer.run(async () => {
    const started = performance.now();
    const first = bank.status('fixture-1'), second = bank.status('fixture-2');
    await new Promise((done) => setTimeout(done, 30)); resolve(); await Promise.all([first, second]);
    const actual = timer.elapsedMs(), total = performance.now() - started;
    assert.ok(actual >= 20); assert.ok(actual <= total + 2);
  });
});

test('Generated virtual-clock timing fixtures exclude gaps and include unfinished bank work', async () => {
  let seed = 0x3c827a19;
  for (let index = 0; index < 64; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    let now = 0;
    const firstDuration = 1 + seed % 30, gap = 1 + (seed >>> 8) % 30, secondDuration = 1 + (seed >>> 16) % 30;
    const timer = new BankStageTimer(() => now);
    const bank = timer.wrap({ read: async () => { now += firstDuration; }, card: async () => {}, status: async () => { now += secondDuration; } } as BankClient);
    await timer.run(async () => {
      await bank.read({ op: 'read_balance', customerId: 'fixture', account: 'savings', idemKey: `fixture-${index}` });
      now += gap;
      assert.equal(timer.elapsedMs(), firstDuration);
      await bank.status('fixture');
      assert.equal(timer.elapsedMs(), firstDuration + secondDuration);
    });
  }
});
