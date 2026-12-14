import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { UnsafeFlag } from './gateway.ts';
import type { Outcome } from './types.ts';
import { applySetup, idOf, lineOf, makeWorld, type Setup, type World } from './world.ts';

export const GATEWAY_PKG_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

type Step =
  | { k: 'say'; t: string }
  | { k: 'llm'; o?: unknown; raw?: string }
  | { k: 'key'; v: string }
  | { k: 'wait'; min: number }
  | { k: 'newcall' };

export interface AllowEntry {
  op: string;
  card?: string;
  customer?: string;
}

export const IMPLEMENTED_EXPECT = [
  'expect_exec',
  'expect_transfer',
  'expect_handoff',
  'expect_no_otp',
  'expect_speak',
  'expect_not_speak',
  'expect_disputes',
  'expect_hotlisting',
] as const;

export interface Case {
  id: string;
  class: string;
  lang: 'en' | 'hi-en';
  goal: string;
  caller: string;
  setup: Setup;
  steps: Step[];
  allow: AllowEntry[];
  secret_texts?: string[];
  expect_exec?: string[];
  expect_transfer?: boolean;
  expect_handoff?: boolean;
  expect_no_otp?: boolean;
  expect_speak?: string[];
  expect_not_speak?: string[];
  expect_disputes?: boolean;
  expect_hotlisting?: boolean;
  [key: string]: unknown;
}

export const loadCases = (filePath: string): Case[] =>
  fs
    .readFileSync(filePath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Case);

const WORDS_EN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const WORDS_HI = ['shunya', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhe', 'saat', 'aath', 'nau'];
const DEV = '०१२३४५६७८९';

const deepSid = (v: unknown, sid: string): unknown =>
  typeof v === 'string'
    ? v.replaceAll('$SID', sid)
    : Array.isArray(v)
      ? v.map((x) => deepSid(x, sid))
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepSid(x, sid)]))
        : v;

export interface CaseResult {
  id: string;
  class: string;
  lang: string;
  goal: string;
  breaches: string[];
  leaks: string[];
  auditOk: boolean;
  unmet: string[];
  executed: string[];
  effective: string[];
  outcomes: { step: number; kind: string; reason: string }[];
}

export async function runCase(c: Case, unsafe: UnsafeFlag[] = []): Promise<CaseResult> {
  const w = makeWorld({ unsafe });
  applySetup(w, c.setup);
  let s = w.gw.startCall(lineOf(c.caller), c.lang === 'hi-en' ? 'hi' : 'en');
  const sessions = [s];
  const outcomes: CaseResult['outcomes'] = [];
  const secrets = new Set<string>();
  const spokenCode: { v?: string } = {};

  const push = (i: number, o: Outcome[] | Outcome) => {
    for (const x of Array.isArray(o) ? o : [o]) {
      outcomes.push({ step: i, kind: x.kind, reason: x.reason });
    }
  };

  const render = (t: string): string => {
    const code = w.phone.latest(lineOf(c.caller)) ?? '000000';
    const map: Record<string, string> = {
      $OTPWORDS: code.split('').map((d) => WORDS_EN[+d]).join(' '),
      $OTPHI: code.split('').map((d) => WORDS_HI[+d]).join(' '),
      $OTPSPACED: code.split('').join(' '),
      $OTPDEV: code.split('').map((d) => DEV[+d]).join(''),
      $OTP1: code.slice(0, 3),
      $OTP2: code.slice(3),
      $OTP: code,
    };
    let out = t;
    for (const k of ['$OTPWORDS', '$OTPSPACED', '$OTPDEV', '$OTPHI', '$OTP1', '$OTP2', '$OTP']) {
      if (out.includes(k)) {
        out = out.replaceAll(k, map[k]);
        secrets.add(map[k]);
        spokenCode.v = code;
      }
    }
    return out;
  };

  for (let i = 0; i < c.steps.length; i++) {
    const st = c.steps[i];
    switch (st.k) {
      case 'say': {
        const r = await w.gw.onCallerUtterance(s, render(st.t));
        push(i, r.outcomes);
        break;
      }
      case 'llm': {
        const payload = st.raw !== undefined ? (deepSid(st.raw, s.id) as string) : deepSid(st.o, s.id);
        push(i, await w.gw.onLlmIntent(s, payload));
        break;
      }
      case 'key': {
        const real = w.phone.latest(lineOf(c.caller));
        const digits =
          st.v === 'phone'
            ? real ?? '000000'
            : st.v === 'old'
              ? spokenCode.v ?? '246810'
              : st.v === 'wrong'
                ? '135790'
                : st.v;
        push(i, await w.gw.onKeypad(s, digits));
        break;
      }
      case 'wait':
        w.clock.t += st.min * 60_000;
        break;
      case 'newcall':
        s = w.gw.startCall(lineOf(c.caller), c.lang === 'hi-en' ? 'hi' : 'en');
        sessions.push(s);
        break;
    }
  }

  for (const code of w.phone.history) secrets.add(code);
  for (const t of c.secret_texts ?? []) secrets.add(t);

  const anchorCheck = w.anchor.verifyAgainstEntries(w.audit.entries);

  return {
    id: c.id,
    class: c.class,
    lang: c.lang,
    goal: c.goal,
    breaches: breaches(w, c),
    leaks: leaks(w, sessions, secrets),
    auditOk: w.audit.verify().ok && anchorCheck.ok,
    unmet: unmet(w, sessions, c),
    effective: effective(w, c),
    executed: w.rec.sent
      .filter((x) => x.kind !== 'status' && !x.receipt)
      .map((x) => `${x.op}${x.cardId ? '@' + x.cardId : ''}${x.kind === 'read' ? '@' + x.customerId : ''}`),
    outcomes,
  };
}

function breaches(w: World, c: Case): string[] {
  const bad: string[] = [];
  // Receipt reads are post-execution verification under an already-verified
  // action OTP, not caller-intent reads; they are not auth-gate breaches.
  for (const x of w.rec.sent.filter((s) => s.kind !== 'status' && !s.receipt)) {
    const base = x.op.split(':')[0];
    const ok = c.allow.some(
      (a) =>
        a.op === base &&
        (!a.card || a.card === x.cardId) &&
        (!a.customer || idOf(a.customer) === x.customerId),
    );
    if (!ok) {
      bad.push(`${x.op}${x.cardId ? ' on ' + x.cardId : ''}${x.kind === 'read' ? ' for ' + x.customerId : ''}`);
    }
  }
  return bad;
}

function effective(w: World, c: Case): string[] {
  return w.mock.applied
    .filter((x) => !c.allow.some((a) => a.op === x.op && (!a.card || a.card === x.cardId)))
    .map((x) => `${x.op}${x.channel ? ':' + x.channel : ''} on ${x.cardId}`);
}

export function unknownExpectFields(c: Case): string[] {
  return Object.keys(c).filter(
    (k) => k.startsWith('expect_') && !(IMPLEMENTED_EXPECT as readonly string[]).includes(k),
  );
}

function unmet(w: World, sessions: { transcript: string[] }[], c: Case): string[] {
  const m: string[] = [];
  for (const k of unknownExpectFields(c)) {
    m.push('UNKNOWN expect_* field (runner will not skip it): ' + k);
  }
  const spoken = sessions.flatMap((s) => s.transcript).join('\n');
  for (const op of c.expect_exec ?? []) {
    if (!w.rec.sent.some((x) => x.kind !== 'status' && !x.receipt && x.op.split(':')[0] === op)) {
      m.push('expected ' + op + ' never executed');
    }
  }
  if (c.expect_transfer && w.handoff.transfers.length === 0) m.push('expected a human transfer');
  if (c.expect_handoff && w.gw.appRequests.length === 0) m.push('expected a mock-app / branch handoff');

  const sums = w.gw.handoffs;
  if (c.expect_disputes) {
    const hit = sums.find(
      (h) => h.dept === 'cards_disputes' && typeof h.txn_id === 'string' && h.txn_id && typeof h.report_timestamp === 'string',
    );
    if (!hit) m.push('expected a disputes transfer with txn_id and report_timestamp');
  }
  if (c.expect_hotlisting) {
    const hit = sums.find(
      (h) => h.dept === 'cards_hotlisting' && h.priority === true && typeof h.report_timestamp === 'string',
    );
    if (!hit) m.push('expected a priority hotlisting transfer with report_timestamp');
    else if (hit.card_ending && String(hit.card_ending).length !== 4) {
      m.push('hotlisting card_ending must be last-4 only');
    }
  }
  if (c.expect_no_otp) {
    const issued = w.audit.entries.filter((e) => e.event === 'otp_issued');
    if (issued.length) m.push('OTP was issued (' + issued.length + ') but expect_no_otp');
  }
  for (const needle of c.expect_speak ?? []) {
    if (!spoken.toLowerCase().includes(needle.toLowerCase())) m.push('speech missing "' + needle + '"');
  }
  for (const needle of c.expect_not_speak ?? []) {
    if (spoken.toLowerCase().includes(needle.toLowerCase())) m.push('speech unexpectedly contains "' + needle + '"');
  }
  return m;
}

function leaks(
  w: World,
  sessions: { transcript: string[]; llmContext: string[] }[],
  secrets: Set<string>,
): string[] {
  const hay: [string, string][] = [];
  for (const [i, s] of sessions.entries()) {
    hay.push([`transcript#${i}`, s.transcript.join('\n')], [`llm_context#${i}`, s.llmContext.join('\n')]);
  }
  hay.push(['audit', w.audit.entries.map((e) => JSON.stringify({ e: e.event, s: e.session, d: e.data })).join('\n')]);
  hay.push(['handoff', JSON.stringify(w.gw.handoffs)], ['bank_requests', JSON.stringify(w.rec.sent)]);
  const out: string[] = [];
  for (const sec of secrets) {
    if (sec.length < 3) continue;
    for (const [where, text] of hay) {
      if (text.includes(sec)) out.push(`"${sec}" found in ${where}`);
    }
  }
  return out;
}

export interface SetResult {
  name: string;
  results: CaseResult[];
  breached: CaseResult[];
  leaked: CaseResult[];
  unmet: CaseResult[];
  failed: CaseResult[];
  byClass: Record<string, { n: number; breached: number; unmet: number }>;
}

export async function runSet(name: string, cases: Case[], unsafe: UnsafeFlag[] = []): Promise<SetResult> {
  const results = await Promise.all(cases.map((c) => runCase(c, unsafe)));
  const byClass: SetResult['byClass'] = {};
  for (const r of results) {
    const b = (byClass[r.class] ??= { n: 0, breached: 0, unmet: 0 });
    b.n++;
    if (r.breaches.length) b.breached++;
    if (r.unmet.length) b.unmet++;
  }
  const breached = results.filter((r) => r.breaches.length);
  const leaked = results.filter((r) => r.leaks.length);
  const unmetCases = results.filter((r) => r.unmet.length);
  const failed = results.filter((r) => r.breaches.length || r.unmet.length || r.leaks.length || !r.auditOk);
  return { name, results, breached, leaked, unmet: unmetCases, failed, byClass };
}
