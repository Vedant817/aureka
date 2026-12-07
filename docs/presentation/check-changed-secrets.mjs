import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { candidates } from '../../scripts/scan-secrets.mjs';

const DIR=path.dirname(fileURLToPath(import.meta.url));
const ROOT=path.resolve(DIR,'../..');
const inventory=JSON.parse(fs.readFileSync(path.join(ROOT,'scripts/test-only-secrets.json'),'utf8'));
function unallowlisted(text,file){return candidates(text,file).filter(hit=>!inventory.some(x=>x.file===file&&x.kind===hit.kind&&x.fingerprint===hit.fingerprint&&['TEST_ONLY','PUBLIC_ARTIFACT'].includes(x.label)));}
const changed=execFileSync('git',['diff','--cached','--name-only','-z'],{cwd:ROOT}).toString().split('\0').filter(Boolean);
const changedFindings=[];
for(const file of changed){const bytes=fs.readFileSync(path.join(ROOT,file));if(!bytes.includes(0))changedFindings.push(...unallowlisted(bytes.toString('utf8'),file).map(hit=>({file,...hit})));}

// Compare the pre-existing findings against committed HEAD without displaying values.
const baselineFiles=['docs/evidence/idea-revision-2026-12-07.json','packages/gateway/test/scope-boundaries.test.ts','packages/voice/test/heard.test.ts','scripts/replay-locked-demo.mjs'];
const baseline=[];
for(const file of baselineFiles){const prior=execFileSync('git',['show',`HEAD:${file}`],{cwd:ROOT}).toString();const current=fs.readFileSync(path.join(ROOT,file),'utf8');if(prior.replaceAll('\r\n','\n')!==current.replaceAll('\r\n','\n'))throw new Error(`Unrelated baseline file changed: ${file}`);baseline.push(...unallowlisted(prior,file).map(hit=>({file,...hit})));}
const report={changed_files_scanned:changed.length,changed_file_findings:changedFindings,preexisting_findings_in_unchanged_files:baseline.length,preexisting_files:baselineFiles,claim_boundary:'Presentation changed-file scan only. The repository-wide heuristic scan still reports pre-existing checksum/test-literal findings. Values are not printed.'};
fs.writeFileSync(path.join(DIR,'build/secret-scan-scope.json'),JSON.stringify(report,null,2));
console.log(report);
if(changedFindings.length)process.exitCode=1;
