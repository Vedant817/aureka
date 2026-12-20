import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickInstanceIndex, sessionKeyFromPath } from '../sticky-lb.mjs';

test('sessionKeyFromPath extracts ids from api and ws per-call paths only', () => {
  assert.equal(sessionKeyFromPath('/api/call/S-abc/utterance'), 'S-abc');
  assert.equal(sessionKeyFromPath('/ws/call/S-xyz?callToken=t'), 'S-xyz');
  assert.equal(sessionKeyFromPath('/api/call/S-1/state'), 'S-1');
  assert.equal(sessionKeyFromPath('/api/call/start'), null);
  assert.equal(sessionKeyFromPath('/api/health'), null);
  assert.equal(sessionKeyFromPath('/'), null);
});

test('learned affinity wins over hash; round-robin for session-less routes', () => {
  const instances = ['a', 'b'];
  const affinity = new Map([['S-owned', 1]]);
  const rr = { value: 0 };
  assert.equal(pickInstanceIndex(instances, '/api/call/S-owned/utterance', rr, affinity), 1);
  assert.equal(pickInstanceIndex(instances, '/api/call/S-owned/utterance', rr, affinity), 1);
  const picks = [0, 1, 2, 3].map(() => pickInstanceIndex(instances, '/api/call/start', rr, affinity));
  assert.deepEqual(picks, [0, 1, 0, 1]);
});

test('hash fallback distributes sequential ids roughly evenly', () => {
  const instances = ['a', 'b'];
  const affinity = new Map();
  const rr = { value: 0 };
  const counts = [0, 0];
  for (let i = 0; i < 1000; i++) {
    counts[pickInstanceIndex(instances, `/api/call/S-${i}/utterance`, rr, affinity)]++;
  }
  assert.ok(counts[0] > 350 && counts[0] < 650, `skewed distribution: ${counts.join('/')}`);
});
