import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIncidentPackage, maskAuditData, publicCallRef, renderIncidentMarkdown } from '../incident-package.mjs';

const ENTRIES = [
  { seq: 0, ts: '2026-12-04T10:00:00.000Z', session: 'S-hidden-session-1', event: 'call_started', data: { customerId: 'C-RAW-1' }, prev: 'x', hash: 'a'.repeat(64) },
  { seq: 1, ts: '2026-12-04T10:01:00.000Z', session: 'S-hidden-session-1', event: 'secret_spoken', data: { signals: ['otp_spoken'], mobile: '+910000000000', code: 'FAKECODE99' }, prev: 'a', hash: 'b'.repeat(64) },
  { seq: 2, ts: '2026-12-04T10:02:00.000Z', session: 'S-hidden-session-2', event: 'coaching_escalation', data: { customerPseudoId: 'PSE-abc123' }, prev: 'b', hash: 'c'.repeat(64) },
  { seq: 3, ts: '2026-12-04T10:03:00.000Z', session: 'SYSTEM', event: 'kill_switch_changed', data: { prev: 'normal', next: 'info_only', actor: 'op-1' }, prev: 'c', hash: 'd'.repeat(64) },
];

test('S07: package contains a masked security timeline and honest not-a-filing labelling', () => {
  const pkg = buildIncidentPackage({
    entries: ENTRIES,
    verify: { ok: true, entryCount: 4, anchorCount: 1, latestAnchoredSeq: 2 },
    generatedAt: '2026-12-04T12:00:00.000Z',
  });
  assert.equal(pkg.kind, 'prototype-incident-package');
  assert.equal(pkg.filing, false);
  assert.match(pkg.disclaimer, /NOT A FILING/);
  // Default filter keeps only security events, in seq order.
  assert.deepEqual(pkg.timeline.map((t) => t.event), ['secret_spoken', 'coaching_escalation', 'kill_switch_changed']);
  // Raw identifiers/secrets never appear; call refs are hashed.
  const serialized = JSON.stringify(pkg);
  assert.equal(serialized.includes('S-hidden-session-1'), false);
  assert.equal(serialized.includes('FAKECODE99'), false);
  assert.equal(serialized.includes('+910000000000'), false);
  assert.equal(serialized.includes('C-RAW-1'), false);
  assert.match(pkg.timeline[0].callRef, /^Call-[0-9a-f]{12}$/);
  assert.equal(pkg.affectedScope.customerPseudoIds.includes('PSE-abc123'), true);
  assert.equal(pkg.chainVerification.ok, true);
});

test('S07: markdown renders CERT-In/Annex-VI fields without raw session ids', () => {
  const pkg = buildIncidentPackage({ entries: ENTRIES, verify: { ok: false, error: 'broken' }, generatedAt: '2026-12-04T12:00:00.000Z' });
  const md = renderIncidentMarkdown(pkg);
  assert.match(md, /CERT-In 6-hour/);
  assert.match(md, /Annex-VI/);
  assert.match(md, /not a filing/i);
  assert.equal(md.includes('S-hidden-session-1'), false);
  assert.match(md, /secret_spoken/);
});

test('S07: filters narrow the timeline; maskAuditData masks secret-shaped keys only', () => {
  const pkg = buildIncidentPackage({
    entries: ENTRIES,
    verify: { ok: true },
    generatedAt: '2026-12-04T12:00:00.000Z',
    filters: { since: '2026-12-04T10:02:00.000Z' },
  });
  assert.deepEqual(pkg.timeline.map((t) => t.event), ['coaching_escalation', 'kill_switch_changed']);

  const masked = maskAuditData({ customerPseudoId: 'PSE-ok', token: 'FAKE', nested: { otp: 'FAKE2', keep: 1 } });
  assert.equal(masked.customerPseudoId, 'PSE-ok');
  assert.equal(masked.token, '[MASKED]');
  assert.equal(masked.nested.otp, '[MASKED]');
  assert.equal(masked.nested.keep, 1);
  assert.equal(publicCallRef('SYSTEM'), 'SYSTEM');
  assert.match(publicCallRef('S-x'), /^Call-[0-9a-f]{12}$/);
});
