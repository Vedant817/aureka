import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { pickInstanceIndex, sessionKeyFromPath, startStickyLb } from '../sticky-lb.mjs';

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

test('per-session LB limiter throttles one abusive session, others unaffected', async () => {
  let hits = 0;
  const upstream = http.createServer((req, res) => {
    hits += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ snapshot: { sessionId: 'S-lb-test-1' } }));
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;
  const lb = await startStickyLb([upstreamUrl], { perSessionPerMin: 3 });
  try {
    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      const res = await fetch(`${lb.url}/api/call/S-lb-test-1/utterance`, { method: 'POST' });
      await res.text();
      statuses.push(res.status);
    }
    assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
    assert.equal(hits, 3, 'limited requests must not reach the upstream');

    const other = await fetch(`${lb.url}/api/call/S-other/utterance`, { method: 'POST' });
    await other.text();
    assert.equal(other.status, 200, 'a different session has its own bucket');
    assert.equal(hits, 4);
  } finally {
    await lb.close();
    await new Promise((r) => upstream.close(r));
  }
});
