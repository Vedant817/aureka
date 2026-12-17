import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { riskPhrases } from '../src/index.ts';

interface Item {
  id: string;
  label: 'scam' | 'benign';
  text: string;
}

interface DevSet {
  classification: string;
  notHeldOut: boolean;
  modality: string;
  items: Item[];
}

export function scoreCoaching(items: Item[]): {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number;
  recall: number;
} {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (const item of items) {
    const hit = riskPhrases(item.text).includes('coaching');
    if (item.label === 'scam' && hit) tp += 1;
    else if (item.label === 'scam') fn += 1;
    else if (hit) fp += 1;
    else tn += 1;
  }
  return {
    tp,
    fp,
    fn,
    tn,
    precision: tp + fp === 0 ? 0 : tp / (tp + fp),
    recall: tp + fn === 0 ? 0 : tp / (tp + fn),
  };
}

test('I05 DEV coaching harness scores synthetic text and does not claim audio', () => {
  const file = fileURLToPath(new URL('../../../eval/dev-scam-signals/labelled-dev.json', import.meta.url));
  const set = JSON.parse(readFileSync(file, 'utf8')) as DevSet;
  assert.equal(set.classification, 'DEV_NOT_LOCKED');
  assert.equal(set.notHeldOut, true);
  assert.equal(set.modality, 'synthetic-text');
  assert.ok(set.items.length >= 20);

  for (const item of set.items) {
    assert.doesNotMatch(item.text, /\d{4,}/);
    assert.equal(item.label === 'scam' || item.label === 'benign', true);
  }

  const toy = scoreCoaching([
    { id: 't1', label: 'scam', text: 'Please install anydesk so I can give remote access' },
    { id: 't2', label: 'benign', text: 'What documents are needed for KYC at the branch' },
  ]);
  assert.equal(toy.tp, 1);
  assert.equal(toy.tn, 1);
  assert.equal(toy.precision, 1);
  assert.equal(toy.recall, 1);

  const report = scoreCoaching(set.items);
  // DEV snapshot of the current lexicon, 17 Dec 2026 (expanded set: 18 scam / 18 benign).
  // Not a production quality gate. The expansion items were written against these rules,
  // so 18/18 is in-sample fit, not independent evidence. On the original 24 items the
  // pre-expansion lexicon scored tp 11 / fp 0 / fn 1 / tn 12 (miss: s11 "telling me
  // which button"); s12 already matched the video-hearing rule.
  assert.deepEqual(
    { tp: report.tp, fp: report.fp, fn: report.fn, tn: report.tn },
    { tp: 18, fp: 0, fn: 0, tn: 18 },
  );
  assert.equal(report.tp + report.fp + report.fn + report.tn, set.items.length);
  assert.ok(report.tp >= 1);
  assert.ok(report.tn >= 1);
  assert.ok(report.precision >= 0 && report.precision <= 1);
  assert.ok(report.recall >= 0 && report.recall <= 1);
  const expectedPrecision = report.tp / (report.tp + report.fp || 1);
  const expectedRecall = report.tp / (report.tp + report.fn || 1);
  assert.equal(report.precision, expectedPrecision);
  assert.equal(report.recall, expectedRecall);
  console.log(JSON.stringify({
    set: 'DEV_NOT_LOCKED',
    modality: 'synthetic-text',
    signal: 'coaching',
    ...report,
    precisionPct: Math.round(report.precision * 1000) / 10,
    recallPct: Math.round(report.recall * 1000) / 10,
    limit: 'synthetic text only; not voice-clone or labelled-call audio',
  }));
});
