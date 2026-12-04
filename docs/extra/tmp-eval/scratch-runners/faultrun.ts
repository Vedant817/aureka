import { runFaultMatrix } from '/workspace/aureka-hackathon/eval/gateway/test/faults.ts';
const t=Date.now(); const r = await runFaultMatrix();
console.log('cases', r.cases, 'ms', Date.now()-t, JSON.stringify(r.perCheck));
for (const f of r.failures.slice(0,25)) console.log('FAIL', f.action, f.mode, f.retry, f.notes.join(' | '), Object.entries(f.checks).filter(([,v])=>!v).map(([k])=>k));
console.log(r.taps.map(t=>t.name+':'+t.ok+' '+t.note).join('\n'));
