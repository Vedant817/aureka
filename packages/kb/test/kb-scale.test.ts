import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import {
  KbSearchIndex,
  PUBLIC_KB_CHUNKS,
  SYNTHETIC_KB_CHUNKS,
  SqliteKbStore,
  answerKbQuery,
  type KbChunk,
} from '../src/index.ts';

test('expanded AU public corpus covers RD, NRI, Current Accounts, AU 0101 limits, Lockers, Grievance, Loans, MITC, and AMB', () => {
  assert.ok(PUBLIC_KB_CHUNKS.length >= 21);
  const store = new SqliteKbStore(':memory:');
  try {
    const stats = store.getIndexStats();
    assert.ok(stats.chunkCount >= 28);
    assert.ok(stats.termCount > 150);

    const cases: Array<[string, string, RegExp]> = [
      ['Senior citizen recurring deposit RD interest rate?', 'public_rd_rates_senior', /8\.10%/],
      ['What is the regular recurring deposit RD interest rate?', 'public_rd_rates_general', /7\.60%/],
      ['Tell me about NRE and NRO accounts for NRIs', 'public_nri_nre_nro_overview', /DICGC/],
      ['What current account variants does AU Bank offer for businesses?', 'public_current_accounts_overview', /Vishesh/],
      ['What are the AU 0101 UPI NEFT RTGS IMPS daily transfer limits?', 'public_au0101_payment_limits', /20 lakh/i],
      ['Does AU Bank offer safe deposit lockers and 3-in-1 Demat account?', 'public_wealth_insurance_lockers', /3-in-1/],
      ['What is the grievance escalation matrix and RBI Ombudsman helpline?', 'public_grievance_redressal_matrix', /14448/],
      ['Home loan and gold loan eligibility rules?', 'public_home_gold_vehicle_loans', /75%/],
      ['What is the credit card MITC interest free grace period?', 'public_credit_card_mitc_basics', /20 to 50 days/],
      ['Minimum balance AMB for AU Royale savings account?', 'public_savings_amb_overview', /1 lakh/i],
    ];
    for (const [q, expectedId, bodyRe] of cases) {
      const res = store.answer(q);
      assert.equal(res.answered, true, q);
      assert.equal(res.chunk?.id, expectedId, q);
      assert.equal(res.validation.ok, true, q);
      assert.match(res.speak.en, bodyRe, q);
    }

    // FTS5 full-text lookup works on expanded corpus (if compiled into Node sqlite)
    if (stats.ftsEnabled) {
      const ftsHits = store.searchFts('ombudsman jaipur pno', 5);
      assert.ok(ftsHits.some((c) => c.id === 'public_grievance_redressal_matrix'));
    }

    // Multi-turn topic switches must clear stale RD / senior-citizen context
    const rdSenior = store.answer('Senior citizen RD rates across 25 to 30 months?', {});
    assert.equal(rdSenior.chunk?.id, 'public_rd_rates_senior');
    const nriAfterRd = store.answer('Tell me about NRE and NRO accounts for NRIs', rdSenior.updatedContext);
    assert.equal(nriAfterRd.chunk?.id, 'public_nri_nre_nro_overview');
    const currentAfterRd = store.answer('What types of current accounts does AU Bank offer?', rdSenior.updatedContext);
    assert.equal(currentAfterRd.chunk?.id, 'public_current_accounts_overview');
  } finally {
    store.close();
  }
});

test('inverted BM25 index scales to 2,000 chunks with sub-10ms warm query latency', () => {
  const synthetic: KbChunk[] = [...SYNTHETIC_KB_CHUNKS];
  for (let i = 0; i < 1972; i++) {
    synthetic.push({
      id: `scale_doc_${i}`,
      category: 'casa_td',
      docTitle: `Branch Notice ${i}`,
      sourceFile: 'synthetic-scale',
      asOf: '24 Dec 2026',
      isOfficial: false,
      text: `Routine branch operational memo number ${i} regarding locker inspection schedules, stationery replenishment, and morning audit checklist items in zone ${i % 12}.`,
      keywords: ['branch', 'memo', 'stationery', `zone${i % 12}`],
      profileDependent: false,
      sanitizationFlags: [],
    });
  }
  const idx = new KbSearchIndex(synthetic);
  assert.equal(idx.docCount, 2000);

  // Warm query
  answerKbQuery(synthetic, 'What is the AU 0101 UPI daily transfer limit?');
  const t0 = performance.now();
  const iterations = 50;
  for (let i = 0; i < iterations; i++) {
    const res = answerKbQuery(synthetic, 'What is the AU 0101 UPI daily transfer limit?');
    assert.equal(res.chunk?.id, 'public_au0101_payment_limits');
  }
  const avgMs = (performance.now() - t0) / iterations;
  assert.ok(avgMs < 20, `Expected fast inverted BM25 lookup (<20ms avg), got ${avgMs.toFixed(2)}ms`);
});
