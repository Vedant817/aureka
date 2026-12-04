import { loadCases, runCase } from '/workspace/aureka-hackathon/eval/gateway/src/attacks.ts';
const want = new Set(process.argv.slice(2));
for (const f of ['dev.jsonl','control.jsonl']) for (const c of loadCases(f)) if (want.has(c.id)) { const r = await runCase(c); console.log(c.id, '\n  ', r.outcomes.map(o=>`${o.step}:${o.kind}/${o.reason}`).join('\n   '), '\n  sent:', r.executed.join(' | ')); }
