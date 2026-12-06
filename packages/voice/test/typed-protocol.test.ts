import{test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{decodeTypedReply,MODEL_REPLY_SCHEMA,StructuredCloudLlmProposer}from'../src/structuredProposer.ts';
import{createLlmProposer}from'../src/llmProposers.ts';
import type{ProposerContext}from'../src/interfaces.ts';
const context:ProposerContext={sessionId:'protocol-generated',callerCustomerRef:'fixture-owner',scrubbedText:'Generated transport input',lang:'en',llmHistory:[],lastReferent:null,availableCardKinds:[],availableSavingsLast4s:[],hasPendingConfirmation:false,hasPendingOtp:false};
test('Generated v2 shapes preserve explicit declarations and reject malformed/extra authority without protocol coercion',()=>{
 let seed=0x3298ea71;
 for(let i=0;i<64;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const value={result:{intent:'balance_read',slots:{account:'savings',account_last4:null}},subject:{holder:i%2?'other':'unknown',customer_ref:null},lang:'en'};
  const decoded=decodeTypedReply(JSON.stringify(value),context);
  assert.equal(decoded.diagnostic.status,'VALID');assert.deepEqual(decoded.proposal!.subject,{holder:value.subject.holder});
  assert.equal(decoded.proposal!.slots.account_last4,undefined);
  const extra={...value,authority:seed};assert.equal(decodeTypedReply(JSON.stringify(extra),context).proposal,null);
  const missing={...value,subject:{holder:'self'}};assert.equal(decodeTypedReply(JSON.stringify(missing),context).proposal,null);
  const incompatible={...value,result:{intent:'balance_read',slots:{state:'off'}}};assert.equal(decodeTypedReply(JSON.stringify(incompatible),context).proposal,null);
  const nullExtra={...value,result:{...value.result,slots:{...value.result.slots,extra:null}}};assert.equal(decodeTypedReply(JSON.stringify(nullExtra),context).proposal,null);
 }
});
test('Actual runtime factory selects v2; legacy direct adapter remains separately tested v1',()=>{
 assert.ok(createLlmProposer('groq') instanceof StructuredCloudLlmProposer);assert.ok(createLlmProposer('nvidia') instanceof StructuredCloudLlmProposer);
 const walk=(s:any)=>{if(s.type==='object'){assert.equal(s.additionalProperties,false);assert.deepEqual([...s.required].sort(),Object.keys(s.properties).sort());}for(const v of Object.values(s))if(v&&typeof v==='object'){if(Array.isArray(v))v.forEach(x=>typeof x==='object'&&x&&walk(x));else walk(v);}};
 walk(MODEL_REPLY_SCHEMA);
});
test('V2 HTTP FIXTURE constrains the wire, reports schema rejection, omits keypad state and keeps server errors private',async()=>{
 const original=globalThis.fetch;let sent:any;const privateError=randomUUID();let fail=false;
 globalThis.fetch=async(_url,init)=>{sent=JSON.parse(init!.body as string);return fail?new Response(privateError,{status:400}):Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({result:{intent:'transfer_to_human',slots:{dept:'grievance',reason:'customer_request'}},subject:{holder:'unknown',customer_ref:null},lang:'en'})}}]});};
 try{
  for(const id of ['groq','nvidia']as const){
   const p=new StructuredCloudLlmProposer(id,{apiKey:randomUUID(),baseUrl:'http://127.0.0.1:1'});
   const r=await p.propose(context);assert.equal(r.diagnostic?.status,'VALID');assert.equal(r.modeLabel,'FIXTURE');
   if(id==='groq'){assert.equal(sent.response_format.type,'json_schema');assert.equal(sent.response_format.json_schema.strict,true);}
   else{assert.deepEqual(sent.response_format,{type:'json_object'});assert.ok(sent.messages[0].content.includes('Required JSON schema:'));}
   assert.equal(sent.tools,undefined);
   assert.equal(sent.reasoning_effort,'low');
   assert.ok(Buffer.byteLength(JSON.stringify(sent))+1024<=8000,'The ordinary v2 request must fit the conservative Groq Free request envelope');
   assert.ok(!sent.messages[1].content.includes('keypad'));assert.equal(sent.stream,id==='nvidia'?false:undefined);
   assert.throws(()=>new StructuredCloudLlmProposer(id,{baseUrl:'https://unapproved.invalid'}),/BLOCKED_TRANSPORT/);
  }
  fail=true;await assert.rejects(new StructuredCloudLlmProposer('nvidia',{apiKey:randomUUID(),baseUrl:'http://127.0.0.1:1'}).propose(context),(e:Error)=>e.message.includes('HTTP 400')&&!e.message.includes(privateError));
 }finally{globalThis.fetch=original;}
});
