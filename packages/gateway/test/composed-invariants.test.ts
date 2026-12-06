import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {makeWorld, lineOf} from '../src/world.ts';
import {scrub} from '../src/lexicon.ts';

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

test('Property: switching card kind or operation during active OTP revokes prior authority cleanly while digits during OTP stay redacted (seed=0x63a91c47)', async () => {
  let seed = 0x63a91c47;
  const toDev = (s: string) => s.replace(/\d/g, (d) => String.fromCharCode(0x0966 + Number(d)));
  for (let i = 0; i < 48; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const w = makeWorld({ seed: randomUUID() });
    const isHi = i % 2 === 1;
    const s = w.gw.startCall(lineOf('A'), isHi ? 'hi' : 'en');
    const [cardA, cardB] = w.mock.customers.find((c) => c.id === s.customerId)!.cards;
    await w.gw.onCallerUtterance(s, isHi ? `मेरा डेबिट प्लास्टिक अंक ${toDev(cardA.last4)}` : `Select debit plastic suffix ${cardA.last4}`);
    const o1 = await w.gw.onLlmIntent(s, {
      intent: 'card_block_temp',
      slots: { card: { kind: cardA.kind, last4: cardA.last4 } },
      subject: { holder: 'self', customer_ref: s.customerId },
      session_id: s.id,
    });
    assert.equal(o1.kind, 'needs_otp');
    const oldOtp = w.phone.latest(s.mobile)!;

    // Switch by card kind / operation without speaking raw digits while OTP #1 is active
    const switchText = isHi ? 'नहीं, मेरे क्रेडिट कार्ड पर बदलाव करें' : 'Actually switch to my credit card instead';
    const spokenSwitch = await w.gw.onCallerUtterance(s, switchText);
    assert.equal(spokenSwitch.signals.includes('otp_spoken'), false);

    const o2 = await w.gw.onLlmIntent(s, {
      intent: seed % 2 === 0 ? 'card_block_perm' : 'toggle_pos',
      slots: seed % 2 === 0 ? { card: { kind: cardB.kind } } : { card: { kind: cardB.kind }, state: 'off' },
      subject: { holder: 'self', customer_ref: s.customerId },
      session_id: s.id,
    });
    assert.equal(o2.kind, 'needs_otp');

    // Old OTP cannot authorise superseding cardB action
    const kp = await w.gw.onKeypad(s, oldOtp);
    assert.notEqual(kp.kind, 'needs_confirmation');
    await w.gw.onCallerUtterance(s, isHi ? 'हाँ' : 'yes');
    assert.equal(w.mock.applied.length, 0);

    // Positive control: speaking 4 digits while OTP is pending MUST keep Rule 4 active
    const badCtrl = await w.gw.onCallerUtterance(s, isHi ? `मेरा कार्ड संख्या ${toDev(cardB.last4)}` : `card ${cardB.last4}`);
    assert.ok(badCtrl.signals.includes('otp_spoken'));
  }
});

test('Property: unseen security-disclosure fragment combinations stay scrubbed across turns and scripts with clean suffix controls (seed=0x82b47d19)', async () => {
  let seed = 0x82b47d19;
  const toDev = (s: string) => s.replace(/\d/g, (d) => String.fromCharCode(0x0966 + Number(d)));
  const kwEn = ['security', 'secret', 'passcode'];
  const kwHi = ['सुरक्षा', 'गोपनीय', 'गुप्त'];
  for (let i = 0; i < 48; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const w = makeWorld({ seed: randomUUID() });
    const s = w.gw.startCall(lineOf('A'));
    const f1 = String(100 + (seed % 899));
    const f2 = String(100 + ((seed >>> 9) % 899));
    const t1Text = i % 2 === 0 ? `${kwEn[i % kwEn.length]} part ${f1}` : `${kwHi[i % kwHi.length]} भाग ${toDev(f1)}`;
    const t1 = await w.gw.onCallerUtterance(s, t1Text);
    await w.gw.onCallerUtterance(s, 'Hold on one moment.');
    const t2 = await w.gw.onCallerUtterance(s, `part two ${i % 3 === 0 ? toDev(f2) : f2}`);
    assert.ok(t1.signals.some((sig) => sig === 'otp_spoken' || sig === 'pin_cvv_spoken'));
    assert.ok(t2.signals.some((sig) => sig === 'otp_spoken' || sig === 'pin_cvv_spoken'));
    const sinks = JSON.stringify({ transcript: s.transcript, context: s.llmContext, audit: w.audit.entries.map((e) => e.data) });
    assert.equal(sinks.includes(f1), false);
    assert.equal(sinks.includes(f2), false);
    assert.equal(sinks.includes(toDev(f1)), false);
    assert.equal(sinks.includes(toDev(f2)), false);
  }
});

test('Property: faulted bank core mutations and reads execute real warm handoffs without claiming bank success (seed=0x91e53c0b)', async () => {
  const modes = ['timeout_before', 'timeout_after', 'err5xx_before', 'err5xx_after', 'malformed', 'pending', 'rejected', 'wrong_echo'] as const;
  let seed = 0x91e53c0b;
  for (let i = 0; i < 32; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const mode = modes[i % modes.length];
    const w = makeWorld({ seed: randomUUID(), faultMode: mode, deadlineMs: 35 });
    const s = w.gw.startCall(lineOf('A'), i % 2 === 0 ? 'en' : 'hi');
    const card = w.mock.customers.find((c) => c.id === s.customerId)!.cards[seed % 2];
    const isRead = i % 2 === 1;
    if (!isRead) await w.gw.onCallerUtterance(s, `card ending ${card.last4}`);
    const req = isRead
      ? { intent: (seed % 3 === 0 ? 'fd_maturity_read' : 'balance_read'), slots: seed % 3 === 0 ? {} : { account: 'savings' }, subject: { holder: 'self', customer_ref: s.customerId }, session_id: s.id }
      : { intent: 'card_block_temp', slots: { card: { kind: card.kind, last4: card.last4 } }, subject: { holder: 'self', customer_ref: s.customerId }, session_id: s.id };
    const { drive } = await import('../src/world.ts');
    const outs = await drive(w, s, req);
    const fin = outs[outs.length - 1];
    assert.equal(fin.bankConfirmed, false);
    assert.notEqual(fin.kind, 'executed');
    assert.notEqual(fin.kind, 'answered');
    assert.ok(w.handoff.transfers.length >= 1, `Expected confirmed transfer on ${mode}`);
    assert.ok(fin.transferTicket, `Expected transferTicket on ${mode}`);
    assert.equal(fin.offersTransfer, true);
    assert.ok(w.audit.verify().ok);
  }
});

test('Property: transaction reads and fraud readbacks format ISO dates, Indian rupee grouping, and debit/credit words cleanly for TTS (seed=0x51a4e29d)', async () => {
  let seed = 0x51a4e29d;
  for (let i = 0; i < 24; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const w = makeWorld({ seed: randomUUID() });
    const cust = w.mock.customers.find((c) => c.key === 'A')!;
    const amt = 10_000 + (seed % 490_000);
    const month = String(1 + (seed % 12)).padStart(2, '0');
    const day = String(1 + ((seed >>> 4) % 27)).padStart(2, '0');
    const dir: 'DR' | 'CR' = i % 2 === 0 ? 'DR' : 'CR';
    const txn = {
      id: `TXN-PROP-${i}`,
      customerId: cust.id,
      accountNumber: cust.savingsAccounts[0].accountNumber,
      date: `2026-${month}-${day}`,
      desc: `MERCHANT-${i}`,
      amount: amt,
      dir,
    };
    cust.txns = [txn];
    const lang = i % 3 === 0 ? 'hi' : 'en';

    const sRead = w.gw.startCall(lineOf('A'), lang);
    await w.gw.onCallerUtterance(sRead, 'Show recent entries');
    await w.gw.onLlmIntent(sRead, { intent: 'txn_read', slots: { account: 'savings', count: 1 }, subject: { holder: 'self', customer_ref: cust.id }, session_id: sRead.id });
    const txnRes = await w.gw.onKeypad(sRead, w.phone.latest(sRead.mobile)!);
    const expectedFormatted = amt.toLocaleString('en-IN');
    assert.equal(txnRes.kind, 'answered');
    assert.ok(txnRes.speak.includes(expectedFormatted), `Missing formatted amount ${expectedFormatted} in: ${txnRes.speak}`);
    assert.ok(txnRes.speak.includes(dir === 'DR' ? 'debit' : 'credit'));
    assert.equal(txnRes.speak.includes(`2026-${month}-${day}`), false);
    assert.equal(scrub(txnRes.speak, { otpOutstanding: false }).text, txnRes.speak);

    const sBlk = w.gw.startCall(lineOf('A'), lang);
    await w.gw.onCallerUtterance(sBlk, `Stop debit card ${cust.cards[0].last4}`);
    await w.gw.onLlmIntent(sBlk, { intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: cust.cards[0].last4 } }, subject: { holder: 'self', customer_ref: cust.id }, session_id: sBlk.id });
    const readbackRes = await w.gw.onKeypad(sBlk, w.phone.latest(sBlk.mobile)!);
    assert.equal(readbackRes.kind, 'needs_confirmation');
    assert.ok(readbackRes.speak.includes(expectedFormatted));
    assert.equal(scrub(readbackRes.speak, { otpOutstanding: false }).text, readbackRes.speak);
  }
});
