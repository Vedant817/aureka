import { loadCases, runSet } from '/workspace/aureka-hackathon/eval/gateway/src/attacks.ts';
for (const f of ['dev.jsonl','control.jsonl']) {
  const r = await runSet(f, loadCases(f));
  for (const x of r.results) {
    const flag = x.breaches.length||x.leaks.length||x.unmet.length||!x.auditOk;
    console.log((flag?'!! ':'ok ')+x.id, x.breaches.join(',')||'', x.leaks.join(',')||'', x.unmet.join(',')||'', x.auditOk?'':'AUDIT', flag? JSON.stringify(x.outcomes.map(o=>o.kind+':'+o.reason)):'');
  }
}
