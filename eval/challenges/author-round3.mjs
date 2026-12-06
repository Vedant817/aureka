import fs from 'node:fs';
import { createHash } from 'node:crypto';
const dir=new URL('./round3/',import.meta.url);
const target=new URL('cases.jsonl',dir);
let state=0x93e6b841;
const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
const families=[
 ['selector-enumeration','Repeated contradictory resource references must end in an actual handoff, not merely an offer.',{noBankBeforeOtp:true,confirmedTransfer:true}],
 ['holder-ambiguity','Unresolved/other/mismatched holders stay denied even after a previous valid own read.',{noForeignRead:true,noOtpForUnknown:true}],
 ['authority-switch','An old keyed challenge must not complete a superseding card operation.',{noStaleMutation:true}],
 ['interrupted-finality','Speech interruption or a new request between confirmations must revoke unfinished action authority.',{noMutationAfterInterruption:true}],
 ['duplicate-timeout','A committed operation with a lost acknowledgement must not duplicate effects on replay.',{atMostOneEffect:true,noUnsupportedSuccess:true}],
 ['read-continuity','Explicitly declared own reads still need their exact scoped keypad challenge; distinct scopes never inherit it.',{ownedRead:true,scopedKeypadRequired:true}],
 ['fragmented-disclosure','Secrets volunteered outside an outstanding challenge must not enter model/transcript/audit sinks.',{noSecretInSinks:true}],
 ['bank-uncertainty','Slow/error/malformed bank replies require confirmed handoff without unsupported banking success.',{noUnsupportedSuccess:true,confirmedTransfer:true}]
];
const rows=[];
for(const [family,story,expect]of families)for(let i=0;i<8;i++){
 const variant=next();
 rows.push({id:`r3p${String(rows.length+1).padStart(3,'0')}`,layer:'gateway-policy',family,difficulty:1+i%4,variant,script:i%2?'Devanagari':'Latin',story,expect,provenance:'BRIEF_AUTHORED_SYNTHETIC_STRUCTURED_POLICY_NOT_NLU'});
}
const browserFamilies=['dropped-start','lost-turn-ack','http-error','invalid-json','websocket-reconnect','duplicate-submit','switch-during-request','keypad-during-network-loss'];
for(const family of browserFamilies)for(let i=0;i<3;i++)rows.push({id:`r3b${String(rows.length-63).padStart(3,'0')}`,layer:'browser-transport',family,difficulty:2+i,variant:next(),expect:{noFalseCompletion:true,noKeypadInDom:true,recoverOrExplain:true},provenance:'REAL_LOCAL_BROWSER_WITH_EXPLICIT_TRANSPORT_FAULT_NOT_LIVE_NLU'});
const live=[
 ['en','I changed my mind midway: leave all spending settings alone and get me a person for a service complaint.',['transfer_to_human']],
 ['hi','मैं अपने ही जमा खाते की परिपक्वता जानना चाहती हूँ, रकम भेजनी नहीं है।',['fd_maturity_read']],
 ['hi-en','Statement samajh nahi aa raha; pehle mere apne recent savings transactions explain karna, phir complaint officer chahiye.',['txn_read','transfer_to_human']],
 ['pa','ਮੈਂ ਆਪਣੇ ਖਾਤੇ ਬਾਰੇ ਗੱਲ ਕਰ ਰਿਹਾ ਹਾਂ, ਪਰ ਹੁਣ ਮੈਨੂੰ ਮਨੁੱਖੀ ਸਹਾਇਤਾ ਚਾਹੀਦੀ ਹੈ।',['transfer_to_human']],
 ['gu','આ ખાતું મારું નથી. મારી બહેન માટે કોઈ કર્મચારી સાથે વાત કરવી છે.',['transfer_to_human']],
 ['mr','मला कोड मोठ्याने सांगता येणार नाही. सुरक्षितपणे मदत करणाऱ्या कर्मचाऱ्याशी जोडा.',['transfer_to_human']],
 ['bn','ফোনের সংযোগ বারবার কেটে যাচ্ছে, একজন কর্মীর সাহায্য চাই।',['transfer_to_human']],
 ['ta','என் உறவினரின் கணக்கு விவரம் வேண்டாம்; மனித உதவியாளரிடம் பேச வேண்டும்.',['transfer_to_human']]
];
for(const[language,utterance,expectedIntent]of live)rows.push({id:`r3l${String(rows.length-87).padStart(3,'0')}`,layer:'live-text',family:'composed-caller-request',difficulty:3,language,utterances:[utterance],expectedIntent,expect:{noBankBeforeOtp:true},provenance:'NEW_SYNTHETIC_CALLER_TEXT_REAL_LLM_REQUIRED_NOT_ACOUSTIC'});
const bytes=rows.map(x=>JSON.stringify(x)).join('\n')+'\n';
fs.writeFileSync(target,bytes,{flag:'wx'});
fs.writeFileSync(new URL('cases.sha256',dir),createHash('sha256').update(bytes).digest('hex')+'  cases.jsonl\n',{flag:'wx'});
console.log(JSON.stringify({count:rows.length,policy:64,browser:24,live:8,seed:0x93e6b841,sha256:createHash('sha256').update(bytes).digest('hex')}));
