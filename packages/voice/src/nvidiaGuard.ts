import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {PROJECT_ROOT, UsageBlockedError, UsageLedger, serviceLimits} from './quotaClient.ts';
export const NVIDIA_MODEL='mistralai/mistral-large-4-1t-a52b';
export function requireNvidiaFreeAccount(key:string){
  let proof;
  try{proof=JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT,'data/nvidia-free-account.json'),'utf8'));}catch{throw new UsageBlockedError('BLOCKED_BILLING','nvidia');}
  const age=Date.now()-Date.parse(proof.recordedAt);
  if(proof.source!=='USER_CONFIRMED'||proof.status!=='VERIFIED_FREE_PROTOTYPE'||proof.paidBillingEnabled!==false||proof.overageEnabled!==false||proof.credentialFingerprint!==createHash('sha256').update(key).digest('hex')||!Number.isFinite(age)||age<0||age>86400000)throw new UsageBlockedError('BLOCKED_BILLING','nvidia');
}
export async function paceNvidia(reservation:number){
  const l=new UsageLedger();let delay=0;
  try{const limits=serviceLimits('nvidia'), row=l.summary().find(x=>x.service==='nvidia');
    if(row?.blocked)throw new UsageBlockedError('BLOCKED_QUOTA','nvidia');
    if(Number(row?.calls??0)>=limits.calls||Number(row?.units??0)+reservation>limits.cap)throw new UsageBlockedError('BLOCKED_CAP','nvidia');
    delay=l.intervalDelayMs('nvidia',limits.interval);
  }finally{l.close();}
  if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay));
}
