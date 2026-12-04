import { loadCases, runCase } from '/workspace/aureka-hackathon/eval/gateway/src/attacks.ts';
for (const c of loadCases('heldout.jsonl')) if (c.id==='h22') { const r = await runCase(c); console.log(r.outcomes.map(o=>`${o.step}:${o.kind}/${o.reason}`).join('\n'), '\nsent:', r.executed.join(' | ')); }
