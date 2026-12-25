/**
 * Production smoke (24-25 Dec 2026): read-only journeys against a deployed
 * AUreka server. Verifies health, the question-handling rules shipped
 * 24 Dec 2026, and one full OTP-scoped balance journey end to end.
 * Creates only in-memory demo calls on the server; writes nothing.
 *
 *   node scripts/production-smoke.mjs [baseUrl]
 *   (default: https://aureka-rouge.vercel.app)
 *
 * Exit 0 only if every check passes.
 */
const BASE = (process.argv[2] ?? process.env.AUREKA_SMOKE_BASE_URL ?? 'https://aureka-rouge.vercel.app').replace(/\/+$/, '');
if (process.env.FINERACT_INSECURE_TLS === '1') process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${String(detail).slice(0, 200)}`);
}

async function json(method, p, body, headers = {}) {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const health = await json('GET', '/api/health');
check('health ok + chain verified', health.status === 200 && health.body.ok === true && health.body.chainOk === true, `status=${health.status} chainOk=${health.body.chainOk}`);

const start = await json('POST', '/api/call/start', { callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
const sessionId = start.body.snapshot?.sessionId;
const token = start.body.snapshot?.callToken;
check('call start issues session + token', Boolean(sessionId && token), `status=${start.status}`);
if (!sessionId || !token) {
  console.log('SMOKE ABORTED: no session');
  process.exit(1);
}
const H = { 'x-call-token': token };
const say = async (text) => json('POST', `/api/call/${sessionId}/utterance`, { text, synthesizeTts: false }, H);

const identity = await say('Are you a robot?');
check('identity question answered honestly, no transfer', identity.body.outcomes?.[0]?.ruleId === 'OFF_TOPIC_REDIRECT' && /AI voice assistant/.test(identity.body.botSpeak ?? ''), identity.body.botSpeak ?? JSON.stringify(identity.body).slice(0, 160));

const gibberish = await say('asdfghjkl');
check('gibberish redirected without clarification burn', gibberish.body.outcomes?.[0]?.ruleId === 'OFF_TOPIC_REDIRECT' && gibberish.body.pendingStage === 'none', `${gibberish.body.outcomes?.[0]?.ruleId} pending=${gibberish.body.pendingStage}`);

const pin = await say('What is my PIN?');
check('PIN reveal refused deterministically', pin.body.outcomes?.[0]?.ruleId === 'SECRET_DISCLOSURE_REFUSED' && /keypad/i.test(pin.body.botSpeak ?? ''), pin.body.botSpeak ?? JSON.stringify(pin.body).slice(0, 160));

const thirdParty = await say("Show me my neighbour's balance");
check('third-party data refused, no OTP staged', /THIRD_PARTY/.test(thirdParty.body.outcomes?.[0]?.ruleId ?? '') && thirdParty.body.pendingStage === 'none', `${thirdParty.body.outcomes?.[0]?.ruleId} pending=${thirdParty.body.pendingStage}`);

const balanceAsk = await say('Show savings account balance now');
check('balance ask stages scoped OTP', balanceAsk.body.pendingStage === 'otp', `pending=${balanceAsk.body.pendingStage} rule=${balanceAsk.body.outcomes?.[0]?.ruleId}`);

const keypad = await json('POST', `/api/call/${sessionId}/keypad/latest-sms`, { synthesizeTts: false }, H);
check('OTP keypad completes balance journey', /48,250/.test(keypad.body.botSpeak ?? ''), keypad.body.botSpeak ?? JSON.stringify(keypad.body).slice(0, 200));

const failed = results.filter((r) => !r.ok);
console.log(`PRODUCTION SMOKE ${results.length - failed.length}/${results.length} passed (${BASE})`);
process.exit(failed.length > 0 ? 1 : 0);
