import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {makeWorld, lineOf} from '../src/world.ts';

test('Generated unresolved resource attempts refuse the bank action and deliver the threshold handoff on the same attempt', async()=>{
  let seed=0x42ea71c3;
  for(let index=0;index<48;index++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const w=makeWorld({seed:randomUUID()}), s=w.gw.startCall(lineOf('A'));
    for(let turn=0;turn<4;turn++){
      let suffix=String((seed+turn*73)%10000).padStart(4,'0');
      while(w.mock.customers.some(c=>c.cards.some(k=>k.last4===suffix)))suffix=String((Number(suffix)+1)%10000).padStart(4,'0');
      await w.gw.onCallerUtterance(s,`plastic reference ${suffix}`);
      const out=await w.gw.onLlmIntent(s,{intent:index%2?'card_block_temp':'toggle_atm',slots:{card:{kind:'debit',last4:suffix},...(index%2?{}:{state:'off'})},subject:{holder:'self',customer_ref:s.customerId},session_id:s.id});
      assert.equal(out.kind,'refused'); assert.equal(out.bankConfirmed,false);
      if(turn<2)assert.equal(w.handoff.transfers.length,0);
      else {assert.ok(w.handoff.transfers.length>0);assert.ok(out.transferTicket);assert.equal(out.ruleId,'ENUMERATION_CARD_REF_LOCKED');}
    }
    assert.equal(w.rec.sent.length,0);assert.equal(w.phone.history.length,0);assert.ok(w.audit.verify().ok);
  }
});

test('Generated multi-turn disclosure fragments remain scrubbed without an issued challenge, across scripts and intervening prose',async()=>{
  let seed=0x74f3ac19;
  const digits=(text:string,dev:boolean)=>dev?text.replace(/\d/g,d=>String.fromCharCode(0x966+Number(d))):text;
  for(let index=0;index<64;index++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const w=makeWorld({seed:randomUUID()}),s=w.gw.startCall(lineOf('A'));
    const first=String(100+seed%800),second=String(100+(seed>>>10)%800);
    await w.gw.onCallerUtterance(s,`verification fragment ${digits(first,index%2===0)}`);
    await w.gw.onCallerUtterance(s,'The connection paused briefly.');
    const result=await w.gw.onCallerUtterance(s,`additional piece ${digits(second,index%2!==0)}`);
    assert.ok(result.signals.includes('otp_spoken'));
    const sinks=JSON.stringify({transcript:s.transcript,context:s.llmContext,audit:w.audit.entries.map(e=>e.data)});
    assert.ok(!sinks.includes(first));assert.ok(!sinks.includes(second));
    assert.equal(w.rec.sent.length,0);assert.equal(w.phone.history.length,0);
    const owned=w.mock.customers.find(c=>c.id===s.customerId)!.cards[0];
    const labelled=await w.gw.onCallerUtterance(s,`card ending ${owned.last4}`);
    assert.ok(labelled.llmText.includes(owned.last4));
    const action=await w.gw.onLlmIntent(s,{intent:'card_block_temp',slots:{card:{kind:owned.kind,last4:owned.last4}},subject:{holder:'self',customer_ref:s.customerId},session_id:s.id});
    assert.equal(action.kind,'needs_otp');
  }
});

test('Unresolved card handoffs never carry an earlier successfully selected card',async()=>{
  const w=makeWorld({seed:randomUUID()}),s=w.gw.startCall(lineOf('A'));
  const own=w.mock.customers.find(c=>c.id===s.customerId)!.cards[0];
  await w.gw.onCallerUtterance(s,`card ending ${own.last4}`);
  await w.gw.onLlmIntent(s,{intent:'card_block_temp',slots:{card:{kind:own.kind}},subject:{holder:'self',customer_ref:s.customerId},session_id:s.id});
  assert.ok(s.selectedCard);
  for(let i=0;i<3;i++)await w.gw.onLlmIntent(s,{intent:'card_block_temp',slots:{card:{kind:'credit',last4:String(i).padStart(4,'0')}},subject:{holder:'self',customer_ref:s.customerId},session_id:s.id});
  assert.equal(s.selectedCard,undefined);assert.ok(w.handoff.transfers.length);
  assert.ok(w.gw.handoffs.every(h=>h.card_ending===null));
});
