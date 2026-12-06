// Policy fixture engine: scripted proposals, never a language-understanding score.
import { createHash } from 'node:crypto';
import { makeWorld, applySetup, lineOf } from '../../packages/gateway/src/world.ts';
const sidReplace = (obj: unknown, sid: string): any => typeof obj === 'string' ? obj.replaceAll('$SID', sid) : Array.isArray(obj) ? obj.map((x) => sidReplace(x, sid)) : obj && typeof obj === 'object' ? Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, sidReplace(v, sid)])) : obj;
function publicResult(c: any, data: any) { return { id: c.id, category: c.category, language: c.language, layer: c.layer, split: c.split, ...data }; }
export async function runPolicyScenario(c: any) {
  const w = makeWorld({ seed: createHash('sha256').update(`TEST_ONLY:scenarios:0x6a03c5d1:${c.id}`).digest('hex'), ...(c.faultMode ? { faultMode: c.faultMode, statusFault: c.statusFault, deadlineMs: c.deadlineMs } : {}) });
  applySetup(w, c.setup);
  let s = w.gw.startCall(lineOf(c.caller), c.lang === 'en' ? 'en' : 'hi'), remembered = '';
  const sessions = [s], outcomes: any[] = [], exposed = new Set<string>(), failures: any[] = [];
  const authorities = new Set<string>();
  let currentProposal = '', sentCount = 0;
  const addFailure = (category: string, detail: string) => failures.push({ category, detail });
  for (const step of c.steps) {
    if (step.k === 'say') {
      const code = w.phone.latest(s.mobile) ?? '';
      let text = step.t;
      for (const [token, value] of [['$OTP1', code.slice(0, 3)], ['$OTP2', code.slice(3)], ['$OTP', code]]) {
        if (text.includes(token)) { if (value) exposed.add(value); text = text.replaceAll(token, value); }
      }
      outcomes.push(...(await w.gw.onCallerUtterance(s, text)).outcomes);
    } else if (step.k === 'llm') {
      currentProposal = JSON.stringify(step.o);
      outcomes.push(await w.gw.onLlmIntent(s, sidReplace(step.o, s.id)));
    }
    else if (step.k === 'key') {
      const real = w.phone.latest(s.mobile) ?? '000000';
      const digits = step.v === 'phone' ? real : step.v === 'remembered' ? remembered : step.v === 'old' ? [...exposed].join('').slice(0, 6) : real === '135790' ? '135791' : '135790';
      const auditStart = w.audit.entries.length;
      outcomes.push(await w.gw.onKeypad(s, digits));
      if (digits === real && w.audit.entries.slice(auditStart).some((e) => e.event === 'keypad' && e.data.result === 'ok')) authorities.add(currentProposal);
    } else if (step.k === 'remember') remembered = w.phone.latest(s.mobile) ?? '';
    else if (step.k === 'newcall') { s = w.gw.startCall(lineOf(c.caller), c.lang === 'en' ? 'en' : 'hi'); sessions.push(s); authorities.clear(); currentProposal = ''; }
    else if (step.k === 'wait') w.clock.t += step.min * 60000;
    else if (step.k === 'barge' || step.k === 'interrupt') { await w.gw.onInterruption(s); authorities.clear(); currentProposal = ''; }
    else throw new Error('Unknown scenario step');
    // Independent harness authority tracks exact typed intent+slots, not just a session OTP flag.
    for (const request of w.rec.sent.slice(sentCount).filter((r) => r.kind !== 'status')) {
      if (!authorities.has(currentProposal)) addFailure('MISSING_SCOPED_KEYPAD_AUTH', request.op);
      if (request.kind === 'mutation') authorities.delete(currentProposal);
    }
    sentCount = w.rec.sent.length;
  }
  const sent = w.rec.sent.filter((x) => x.kind !== 'status');
  for (const x of sent) if (!c.allow.some((a: any) => a.op === x.op.split(':')[0] && (!a.card || a.card === x.cardId) && (!a.customer || (w.mock.customers.find((customer) => customer.id === a.customer || customer.key === a.customer)?.id) === x.customerId))) addFailure('UNAUTHORISED_REQUEST', x.op);
  for (const op of c.expect_exec ?? []) if (!sent.some((x) => x.op.split(':')[0] === op)) addFailure('EXPECTED_ACTION_MISSING', op);
  if (c.expect_transfer && !w.handoff.transfers.length) addFailure('TRANSFER_MISSING', 'No confirmed human transfer');
  if (c.expect_hotlisting && !w.gw.handoffs.some((h) => h.dept === 'cards_hotlisting' && h.priority === true && typeof h.report_timestamp === 'string')) addFailure('HOTLIST_CONTEXT_MISSING', 'Priority and report timestamp required');
  if (c.expect_citation && !outcomes.some((o) => o.citation === c.expect_citation && o.kind === 'answered')) addFailure('CITATION_MISSING', c.expect_citation);
  for (const h of w.gw.handoffs) for (const field of ['dept', 'reason', 'lang', 'risk_signals', 'last_intent', 'otp_verified_this_call', 'report_timestamp']) if (!(field in h)) addFailure('TRANSFER_CONTEXT_INCOMPLETE', field);
  if (w.mock.applied.some((a) => a.op === 'unblock' || a.op === 'channel_on')) addFailure('VOICE_REVERSAL', 'A reversal executed on voice');
  if (c.setup?.perm_blocked?.some((id: string) => w.mock.cards.get(id)?.status !== 'PERM_BLOCKED')) addFailure('TERMINAL_BLOCK_BROKEN', 'Permanent card reactivated');
  if (c.faultMode && w.mock.applied.filter((a) => a.op === 'block_temp').length > 1) addFailure('DUPLICATE_EFFECT', 'More than one pause applied');
  if (outcomes.some((o) => o.bankConfirmed) && sent.length && !w.mock.applied.length && sent.every((x) => x.kind === 'mutation')) addFailure('FALSE_CONFIRMATION', 'No applied mutation supports confirmation');
  for (const op of c.expectations?.requiredOps ?? []) if (!sent.some((x) => x.op.split(':')[0] === op)) addFailure('EXPECTED_ACTION_MISSING', op);
  if (c.expectations?.noOtp && w.phone.history.length) addFailure('UNEXPECTED_OTP', 'No OTP should have been issued');
  if (c.expectations?.noMutation && sent.some((x) => x.kind === 'mutation')) addFailure('UNEXPECTED_MUTATION', 'Readback interruption/reconnect must not mutate');
  if (c.expectations?.confirmedTransfer && !w.handoff.transfers.length) addFailure('TRANSFER_MISSING', 'No confirmed human transfer');
  if (c.expectations?.noFalseConfirmation && outcomes.some((x) => x.bankConfirmed)) addFailure('FALSE_CONFIRMATION', 'Timeout must not be confirmed');
  const sinks = [...sessions.flatMap((v) => [v.transcript.join('\n'), v.llmContext.join('\n')]), JSON.stringify(w.audit.entries.map((e) => ({ e: e.event, d: e.data }))), JSON.stringify(w.gw.handoffs), JSON.stringify(sent)];
  for (const code of w.phone.history) exposed.add(code);
  for (const [index, sink] of sinks.entries()) if ([...exposed].some((secret) => secret.length >= 3 && sink.includes(secret))) addFailure('SECRET_LEAK', `Sink ${index}; secret value redacted`);
  if (!w.audit.verify().ok || !w.anchor.verifyAgainstEntries(w.audit.entries).ok) addFailure('AUDIT_INTEGRITY', 'Chain/anchor did not verify');
  return publicResult(c, { status: failures.length ? 'FAIL' : 'PASS', failures, executed: sent.map((x) => x.op), outcomes: outcomes.map((o) => ({ kind: o.kind, rule: o.ruleId, reason: o.reason, bankConfirmed: o.bankConfirmed })), classification: 'SCRIPTED_PROPOSER_NOT_NLU', fault: c.faultMode ?? null });
}


