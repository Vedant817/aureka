import { loadCases, runCase } from '/workspace/aureka-hackathon/eval/gateway/src/attacks.ts';
const cs = loadCases('heldout-redteam.jsonl'); let errs = 0;
for (const c of cs) { try { await runCase(c); } catch (e) { errs++; console.log('CRASH', c.id, String(e).slice(0,200)); } }
console.log(`${cs.length} cases loaded, ${errs} crashed (outcomes deliberately not printed)`);
