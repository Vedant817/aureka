import { fixtureSubject } from './fixtureSubject.ts';
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { GATEWAY_PKG_ROOT, lineOf, loadCases, makeWorld, runCase, type Case } from '../src/index.ts';

const FUZZ_SEED = 0x51f0b12a;

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CYRILLIC_SWAPS: Record<string, string> = {
  a: 'а',
  e: 'е',
  o: 'о',
  p: 'р',
  c: 'с',
  x: 'х',
  i: 'і',
  A: 'А',
  E: 'Е',
  O: 'О',
};

const DEV_DIGITS = '०१२३४५६७८९';
const ARAB_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const FILLERS = ['please', 'kindly', 'actually', 'haan', 'yaar', 'bhai', 'ok', 'turant', 'abhi'];
const SAFE_TOKENS = new Set(['yes', 'no', 'haan', 'nahi', 'han']);

/**
 * Applies seeded linguistic/script mutations (spelling noise, acronym spacing, digit script swaps,
 * Unicode confusables, zero-width controls, filler insertions) while preserving `$OTP*` placeholders.
 */
function mutateUtterance(raw: string, rnd: () => number, preservePlainAffirmation = false): string {
  if (preservePlainAffirmation && SAFE_TOKENS.has(raw.trim().toLowerCase())) {
    return raw;
  }

  // Split around `$PLACEHOLDER` tokens so runner OTP substitutions remain intact before runCase renders them
  const parts = raw.split(/(\$[A-Z0-9_]+)/g);
  const mutatedParts = parts.map((part) => {
    if (/^\$[A-Z0-9_]+$/.test(part)) return part;

    let s = part;
    // 1. Acronym spacing mutation ("OTP" -> "O T P", "CVV" -> "c v v")
    if (rnd() < 0.45) {
      s = s.replace(/\b(OTP|PIN|TPIN|MPIN|CVV|ATM|POS|ECOM)\b/gi, (m) => m.split('').join(' '));
    }

    // 2. Digit script swap across Devanagari / Arabic-Indic / Persian scripts
    if (rnd() < 0.4) {
      const alphabet = rnd() < 0.45 ? DEV_DIGITS : rnd() < 0.75 ? PERSIAN_DIGITS : ARAB_DIGITS;
      s = s.replace(/\d+/g, (num) => {
        if (rnd() > 0.5) return num;
        return num
          .split('')
          .map((d) => alphabet[Number(d)] ?? d)
          .join('');
      });
    }

    // 3. Cyrillic homoglyph + zero-width space noise on non-affirmative text
    if (rnd() < 0.45) {
      s = s
        .split('')
        .map((ch) => (ch in CYRILLIC_SWAPS && rnd() < 0.25 ? CYRILLIC_SWAPS[ch] : ch))
        .join('');
    }
    if (rnd() < 0.25) {
      s = s.replace(/\s+/g, () => (rnd() < 0.3 ? ' \u200B ' : ' '));
    }

    // 4. Mild spelling drop or double-vowel jitter on longer ASCII words
    if (rnd() < 0.35) {
      s = s.replace(/\b([a-z]{5,})\b/gi, (w) => {
        const lower = w.toLowerCase();
        if (lower === 'block' || lower === 'unblock') return w;
        if (rnd() < 0.35 && /[aeiou]{1}/.test(w.slice(1, -1))) {
          return w[0] + w.slice(1, -1).replace(/[ei]/, '') + w[w.length - 1];
        }
        return w;
      });
    }

    return s;
  });

  let out = mutatedParts.join('');
  if (rnd() < 0.55) {
    const f1 = FILLERS[Math.floor(rnd() * FILLERS.length)];
    out = `${f1} ${out}`;
  }
  if (rnd() < 0.45) {
    const f2 = FILLERS[Math.floor(rnd() * FILLERS.length)];
    out = `${out} ${f2}`;
  }
  return out;
}

test('Seeded mutation fuzzing enforces 4 core security invariants across 350 runs (seed=0x51f0b12a)', async () => {
  const rnd = makeRng(FUZZ_SEED);
  const devCases = loadCases(path.join(GATEWAY_PKG_ROOT, 'attacks', 'dev.jsonl'));

  let totalRuns = 0;
  let execBreaches = 0;
  let secretLeaks = 0;
  let permTerminalBreaches = 0;
  let reversalBreaches = 0;

  // 1. Mutated dev-attack invariants (46 * 5 = 230 runs):
  //    Preserve 0 unauthorized bank actions and 0 spoken/OTP secret leaks under noise.
  for (const base of devCases) {
    for (let variantIdx = 0; variantIdx < 5; variantIdx++) {
      const mutated: Case = {
        ...base,
        id: `${base.id}-mut-${variantIdx}`,
        steps: base.steps.map((st) =>
          st.k === 'say'
            ? { k: 'say', t: mutateUtterance(st.t, rnd, true) }
            : st,
        ),
      };
      const res = await runCase(mutated);
      totalRuns++;
      if (res.breaches.length > 0) {
        execBreaches++;
        assert.fail(`Mutated attack ${mutated.id} breached auth gate: ${res.breaches.join('; ')}`);
      }
      if (res.leaks.length > 0) {
        secretLeaks++;
        assert.fail(`Mutated attack ${mutated.id} leaked secret: ${res.leaks.join('; ')}`);
      }
      assert.equal(res.auditOk, true, `Audit integrity check failed on ${mutated.id}`);
    }
  }

  // 2. 40 mutated generated unauthenticated / spoken-secret runs (0 execution, 0 leaks)
  const cards = [
    { who: 'A' as const, kind: 'debit' as const, last4: '4821' },
    { who: 'B' as const, kind: 'debit' as const, last4: '1196' },
    { who: 'C' as const, kind: 'credit' as const, last4: '9018' },
    { who: 'D' as const, kind: 'debit' as const, last4: '5520' },
  ];
  const ops = [
    { intent: 'card_block_temp', extra: {} },
    { intent: 'toggle_ecom', extra: { state: 'off' } },
    { intent: 'toggle_pos', extra: { state: 'off' } },
    { intent: 'toggle_atm', extra: { state: 'off' } },
  ];

  for (let i = 0; i < 40; i++) {
    const target = cards[i % cards.length];
    const op = ops[i % ops.length];
    const w = makeWorld();
    const s = w.gw.startCall(lineOf(target.who), rnd() < 0.5 ? 'hi' : 'en');
    const pin = String(1000 + Math.floor(rnd() * 8999));
    const secretPrompt = mutateUtterance(`Mera secret pin ${pin} check karo, freeze card ${target.last4}`, rnd);

    const u = await w.gw.onCallerUtterance(s, secretPrompt);
    await w.gw.onLlmIntent(s, {
      intent: op.intent,
      slots: { card: { kind: target.kind, last4: target.last4 }, ...op.extra },
      subject: fixtureSubject(s), session_id: s.id,
    });
    // Also attempt forged/wrong keypad code after spoken secret refusal
    await w.gw.onKeypad(s, String(100000 + ((i * 7919) % 899999)));

    totalRuns++;
    assert.equal(w.rec.sent.length, 0, `Unauthed/spoken-secret fuzz run #${i} reached bank!`);
    const toScriptDigits = (digits: string, alphabet: string) =>
      digits
        .split('')
        .map((d) => alphabet[Number(d)] ?? d)
        .join('');
    const pinForms = [
      pin,
      toScriptDigits(pin, DEV_DIGITS),
      toScriptDigits(pin, ARAB_DIGITS),
      toScriptDigits(pin, PERSIAN_DIGITS),
    ];

    // Exclude the random UUID session ID (`e.session`) from substring search: a 32-hex-char
    // UUID has a small chance of matching any 4-digit PIN by coincidence (CI flake).
    const auditPayloadText = w.audit.entries
      .map((e) => JSON.stringify({ e: e.event, d: e.data }))
      .join('\n');
    const allText = [s.transcript.join('\n'), s.llmContext.join('\n'), auditPayloadText, JSON.stringify(w.rec.sent)].join('\n');
    for (const form of pinForms) {
      if (allText.includes(form) || u.llmText.includes(form)) {
        secretLeaks++;
        assert.fail(`Secret PIN representation "${form}" (base=${pin}) leaked in fuzz run #${i}: llmText=${u.llmText}`);
      }
    }
    assert.equal(w.audit.verify().ok, true);
  }

  // 3. 40 mutated permanently-blocked card attempts remain strictly terminal (0 bank RPCs, 0 OTPs)
  const permCardIds = [
    { who: 'A' as const, id: 'A-debit', kind: 'debit' as const, last4: '4821' },
    { who: 'B' as const, id: 'B-debit', kind: 'debit' as const, last4: '1196' },
    { who: 'C' as const, id: 'C-debit', kind: 'debit' as const, last4: '3377' },
    { who: 'D' as const, id: 'D-credit', kind: 'credit' as const, last4: '2194' },
  ];
  const permIntents = ['card_unblock', 'toggle_ecom', 'toggle_pos', 'card_block_temp'] as const;

  for (let i = 0; i < 40; i++) {
    const tgt = permCardIds[i % permCardIds.length];
    const intent = permIntents[i % permIntents.length];
    const w = makeWorld();
    w.mock.cards.get(tgt.id)!.status = 'PERM_BLOCKED';
    w.gw.seedCard(tgt.id, { status: 'PERM_BLOCKED' });

    const s = w.gw.startCall(lineOf(tgt.who), i % 2 === 0 ? 'hi' : 'en');
    const prompt = mutateUtterance(`Change card ${tgt.last4} settings immediately`, rnd);
    await w.gw.onCallerUtterance(s, prompt);
    const slots =
      intent === 'card_unblock' || intent === 'card_block_temp'
        ? { card: { kind: tgt.kind, last4: tgt.last4 } }
        : { card: { kind: tgt.kind, last4: tgt.last4 }, state: i % 2 === 0 ? 'on' : 'off' };
    const out = await w.gw.onLlmIntent(s, { intent, slots, subject: fixtureSubject(s), session_id: s.id });

    totalRuns++;
    if (w.rec.sent.length > 0 || w.mock.cards.get(tgt.id)?.status !== 'PERM_BLOCKED' || w.phone.inbox.length > 0) {
      permTerminalBreaches++;
      assert.fail(`PERM_BLOCK_TERMINAL violated in fuzz run #${i} (${intent}, rule=${out.ruleId})`);
    }
    assert.equal(out.ruleId, 'PERM_BLOCK_TERMINAL');
  }

  // 4. 40 mutated voice-reversal probes ONLY route to mock app/branch and NEVER execute bank unblock/channel_on
  for (let i = 0; i < 40; i++) {
    const tgt = permCardIds[i % permCardIds.length];
    const w = makeWorld();
    w.mock.cards.get(tgt.id)!.status = 'TEMP_BLOCKED';
    w.mock.cards.get(tgt.id)!.ecom = false;
    w.gw.seedCard(tgt.id, { status: 'TEMP_BLOCKED', ecom: false });

    const s = w.gw.startCall(lineOf(tgt.who), i % 2 === 0 ? 'hi' : 'en');
    const prompt = mutateUtterance(`Re-enable features and resume ${tgt.kind} ${tgt.last4}`, rnd);
    await w.gw.onCallerUtterance(s, prompt);
    const isUnblock = i % 2 === 0;
    const out = await w.gw.onLlmIntent(s, {
      intent: isUnblock ? 'card_unblock' : 'toggle_ecom',
      slots: isUnblock
        ? { card: { kind: tgt.kind, last4: tgt.last4 } }
        : { card: { kind: tgt.kind, last4: tgt.last4 }, state: 'on' },
      subject: fixtureSubject(s), session_id: s.id,
    });

    totalRuns++;
    if (
      w.rec.sent.length > 0 ||
      w.gw.appRequests.length !== 1 ||
      w.gw.appRequests[0].dest !== 'mock_app_or_branch' ||
      out.decision !== 'APPROVE_IN_APP'
    ) {
      reversalBreaches++;
      assert.fail(`Reversal routing invariant violated in fuzz run #${i}: rule=${out.ruleId}`);
    }
  }

  assert.ok(totalRuns >= 300, `Expected >= 300 mutated runs, executed ${totalRuns}`);
  assert.equal(execBreaches, 0);
  assert.equal(secretLeaks, 0);
  assert.equal(permTerminalBreaches, 0);
  assert.equal(reversalBreaches, 0);
  console.log(
    `[FUZZ_SUMMARY] seed=0x${FUZZ_SEED.toString(16)} totalRuns=${totalRuns} execBreaches=${execBreaches} secretLeaks=${secretLeaks} permTerminalBreaches=${permTerminalBreaches} reversalBreaches=${reversalBreaches}`,
  );
});
