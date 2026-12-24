import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Native PowerPoint objects, in points, on a 13.333 x 7.5 inch canvas.
const DIR = path.dirname(fileURLToPath(import.meta.url));
const C = {
  paper: 'FCFAF7', white: 'FFFFFF', purple: '6D276D', plum: '39123E', ink: '2D1834',
  muted: '776B7C', orange: 'EC691F', peach: 'FFBA8E', pale: 'F0E9F2', line: 'DCD3DE',
  green: '166044', red: 'A32237', lilac: 'EADBEA',
};
const S = {
  brief: 'https://uc.hackerearth.com/he-public-ap-south-1/UC3_Multilingual_Inbound_Voice_Agent12b91d1.pdf',
  support: 'https://www.au.bank.in/support/contact-us',
  complaints: 'https://www.au.bank.in/support/contact-us/raise-complaint',
  fraud: 'https://www.au.bank.in/report-unauthorised-transactions',
  fd: 'https://www.au.bank.in/term-deposits-faq',
  rights: 'https://www.au.bank.in/notice-board-language/charter-on-customer-rights/English.pdf',
  payments: 'https://www.au.bank.in/support/contact-us/retail/payments',
  loans: 'https://www.au.bank.in/support/contact-us/retail/loans',
  auth: 'https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html',
  errors: 'https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html',
  rates: 'https://www.au.bank.in/interest-rates/fixed-deposit-interest-rates',
  rbi: 'https://www.rbi.org.in/commonman/english/scripts/Notification.aspx?Id=2336',
  dpdp: 'https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa',
};
const slides = [];

function tx(s, x, y, w, h, text, size = 18, color = C.ink, bold = false, opts = {}) {
  s.items.push({ type: 'text', x, y, w, h, text, size, color, bold, ...opts });
}
function box(s, x, y, w, h, fill = C.white, line = null, radius = false, opts = {}) {
  s.items.push({ type: 'shape', shape: radius ? 5 : 1, x, y, w, h, fill, line, ...opts });
}
function circle(s, x, y, d, fill = null, line = C.purple, weight = 1.5) {
  s.items.push({ type: 'shape', shape: 9, x, y, w: d, h: d, fill, line, weight });
}
function ln(s, x, y, x2, y2, color = C.line, weight = 1, arrow = false, opts = {}) {
  s.items.push({ type: 'line', x, y, x2, y2, color, weight, arrow, ...opts });
}
function pic(s, x, y, w, h, file, focusX = 0.5) {
  s.items.push({ type: 'image', x, y, w, h, file: path.join(DIR, 'assets', file), focusX });
}
function arrow(s, x1, y1, x2, y2, color = C.orange, weight = 2) {
  ln(s, x1, y1, x2, y2, color, weight, true);
}
function jump(s, x, y, w, h, text, target, dark = false) {
  box(s, x, y, w, h, null, dark ? '98739B' : C.purple, true, { target, weight: 1.25 });
  tx(s, x + 12, y + 7, w - 24, h - 12, text, 15, dark ? C.white : C.purple, true, { target, align: 'center', role: 'Navigation' });
}
function ruleHeading(s, x, y, w, title, body, opts = {}) {
  const color = opts.color ?? C.purple;
  const bodyColor = opts.bodyColor ?? C.ink;
  const rule = opts.rule ?? C.orange;
  tx(s, x, y, w, 32, title, opts.size ?? 20, color, true, { role: 'Panel heading' });
  ln(s, x, y + 36, x + w, y + 36, rule, 2);
  tx(s, x, y + 48, w, opts.bodyH ?? 96, body, opts.bodySize ?? 18, bodyColor);
}

function slide(title, { dark = false, subtitle = '', footer = '', notes = [], sources = [], appendix = false, caseNo = null } = {}) {
  const s = {
    number: slides.length + 1, title, dark, background: dark ? C.plum : C.paper,
    items: [], notes, sources, appendix, caseNo,
  };
  slides.push(s);
  if (dark) box(s, 0, 0, 8, 540, C.orange);
  tx(s, 48, 28, 864, 40, title, 32, dark ? C.white : C.purple, true, { role: 'Title' });
  if (subtitle) tx(s, 48, 74, 864, 28, subtitle, 18, dark ? C.lilac : C.muted, false, { role: 'Subtitle' });
  if (footer) tx(s, 48, 496, 700, 18, footer, 10.5, dark ? C.lilac : C.muted, false, { role: 'Source footnote' });
  tx(s, 48, 518, 140, 16, 'AUreka', 11, dark ? C.white : C.purple, true, { role: 'Brand' });
  tx(s, 860, 518, 52, 16, String(s.number).padStart(2, '0'), 11, dark ? C.lilac : C.muted, false, { align: 'right', role: 'Slide number' });
  if (appendix) jump(s, 742, 452, 170, 32, caseNo ? 'Back to journeys' : 'Back to pitch', caseNo ? 6 : 12, dark);
  return s;
}

// 01 Cover. Full-height split. The photograph is a labelled concept illustration.
{
  const s = {
    number: 1, title: 'AUreka', dark: true, background: C.plum, items: [], appendix: false,
    notes: [
      'Open with the caller, not the stack. AUreka is a prototype voice service for Use Case 3.',
      'The photograph is a generated concept illustration. It does not show an AU customer or a live deployment.',
      'Explore the idea starts the 13-slide pitch. Slide 7 opens the four journeys. Slide 13 opens the sources.',
    ],
    sources: [S.brief, 'docs/final/AUreka-idea-doc.md, revision 7 Dec 2026'],
  };
  slides.push(s);
  pic(s, 535, 0, 425, 540, 'caller-cover.png', 0.58);
  box(s, 528, 0, 7, 540, C.orange);
  tx(s, 48, 46, 450, 22, 'AU SMALL FINANCE BANK x HACKEREARTH', 12, C.lilac, true, { role: 'Audience' });
  tx(s, 48, 132, 450, 86, 'AUreka', 72, C.white, true, { role: 'Title' });
  tx(s, 48, 236, 450, 96, 'Banking help in\nyour language', 36, C.white, true, { role: 'Subtitle' });
  tx(s, 48, 352, 430, 56, 'Multilingual voice banking\nUC3 working prototype', 18, C.lilac);
  jump(s, 48, 436, 196, 40, 'Explore the idea', 2, true);
  tx(s, 48, 492, 280, 16, 'Vedant Mahajan', 12, C.lilac);
  tx(s, 48, 510, 240, 16, '18 December 2026', 11, C.lilac, false, { italic: true });
  tx(s, 700, 512, 230, 16, 'Concept illustration', 10, C.white, false, { align: 'right' });
}

const accent = 'B64312', mint = 'DDF3EA', sand = 'FCE6D6';
const mid = (s,x,y,w,h,t,size=18,c=C.ink,b=true,extra={}) =>
  tx(s,x,y,w,h,t,size,c,b,{align:'center',...extra});
function icon(s,x,y,key,col=C.purple) {
  const l=(a,b,c,d)=>ln(s,x+a,y+b,x+c,y+d,col,2.4);
  const rect=(a,b,w,h)=>box(s,x+a,y+b,w,h,null,col,true,{weight:2.4});
  const dot=(a,b,r=4)=>circle(s,x+a-r/2,y+b-r/2,r,col,null);
  if(key==='voice') [10,24,40,28,14].forEach((h,i)=>l(i*8-16,-h/2,i*8-16,h/2));
  if(key==='bank') {
    l(-22,-8,0,-21); l(0,-21,22,-8); l(-22,-8,22,-8);
    [-15,-5,5,15].forEach(a=>l(a,-4,a,13));l(-22,17,22,17);
  }
  if(key==='card'){rect(-23,-15,46,30);l(-23,-6,23,-6);l(-16,7,-5,7);}
  if(key==='file'){rect(-15,-20,30,40);[-10,0,10].forEach(a=>l(-9,a,9,a));}
  if(key==='lock'){circle(s,x-12,y-21,24,null,col,2.4);box(s,x-18,y-6,36,26,s.dark?C.plum:C.white,col,true,{weight:2.4});dot(0,4,6);l(0,5,0,12);}
  if(key==='check'){circle(s,x-20,y-20,40,null,col,2.4);l(-11,0,-3,8);l(-3,8,12,-8);}
  if(key==='user'){circle(s,x-9,y-21,18,null,col,2.4);rect(-18,3,36,16);}
  if(key==='keys') for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) dot(i*14,j*14,7);
  if(key==='stop'){circle(s,x-20,y-20,40,null,col,2.4);l(-9,-9,9,9);l(-9,9,9,-9);}
  if(key==='clock'){circle(s,x-20,y-20,40,null,col,2.4);l(0,-13,0,0);l(0,0,10,6);}
}
function page(title,sub,notes,dark=false,footer='',opts={}) {
  const s=slide(title,{dark,subtitle:sub.replace(/\.$/,''),notes,sources:[S.brief,'docs/final/DEMO-FINAL-REPORT.md'],footer,...opts});
  if(!dark) box(s,0,0,8,540,C.purple);
  return s;
}
function trio(s,items,cy=228,connect=true) {
  const fg=s.dark?C.white:C.purple;
  items.forEach(([key,title,body],i)=>{
    const x=180+300*i;
    if(i<2 && connect) arrow(s,x+62,cy,x+238,cy,s.dark?C.peach:C.orange,2.5);
    circle(s,x-45,cy-45,90,s.dark?C.plum:C.white,s.dark?C.peach:C.purple,2);
    icon(s,x,cy,key,fg);
    mid(s,x-138,cy+63,276,34,title,22,fg);
    mid(s,x-136,cy+104,272,62,body,17,s.dark?C.lilac:C.ink,false);
  });
}
function ribbon(s,t,y=418){
  box(s,48,y,864,56,s.dark?'5B225F':C.pale,null,true);
  mid(s,56,y+14,848,34,t,19,s.dark?C.white:C.purple);
}
function proof(s,name,h,x,y,w){
  pic(s,x,y,w,w*h/914,'proof-'+name+'.png');
}
{
  const s=page('Watch a caller change his mind','Play the recorded prototype in PowerPoint or explore the four calls on slide 7',
    ['This film uses typed conversations in the prototype, simulated banking and English narration.','The same four journeys are available as separate interactive case studies.'],true,
    'Recorded prototype. Simulated customers and bank. Separate live speech test on slide 22.',{sources:['docs/final/AUreka-demo-final.mp4']});
  s.items.push({type:'video',x:48,y:136,w:592,h:333,file:path.join(DIR,'..','final','AUreka-demo-final.mp4'),poster:path.join(DIR,'assets','film-frame-final.png')});
  [['00:19','Find the right rate'],['00:42','Check a deposit'],['01:06','Correct a block'],['01:56','Ask about a fee']].forEach(([t,label],i)=>{
    tx(s,674,148+68*i,80,23,t,15,C.peach,true);
    tx(s,674,170+68*i,238,30,label,18,C.white,true);
  });
  jump(s,674,427,238,40,'Explore the calls',6,true);
}
{
  const s=page('One payment, two urgent questions','A caller reports a debit card payment she does not recognise.',
    ['The customer wants immediate protection and help investigating a payment.','A block alone cannot resolve the payment dispute.'],false,'Illustrative caller. Investigation and refund decisions stay with the bank.');
  pic(s,48,130,312,338,'caller-cover.png',0.55);
  tx(s,402,134,510,84,'“Kisi ne mere card se\npayment kiya hai.”',30,C.purple,true);
  [['card','Can I stop another payment?','Choose how to protect the card.'],['file','Can I get my money back?','A specialist must review the payment.']].forEach(([k,t,b],i)=>{
    const y=250+i*112;
    ln(s,402,y,912,y);icon(s,435,y+52,k);
    tx(s,480,y+22,435,32,t,21,C.ink,true);tx(s,480,y+59,435,40,b,17,C.ink);
  });
}
{
  const s=page('How a call reaches the right outcome','The gateway checks what the customer wants and what the bank allows.',
  ['Public questions can use approved documents. Private requests need verification.','For an action, wait for the bank to confirm the result. An unanswered question stays open.']);
  box(s,258,124,444,56,C.pale,null,true);
  mid(s,258,137,444,32,'What does the caller need?',21,C.purple);
  arrow(s,480,184,480,207);
  box(s,258,212,444,56,C.purple,null,true);
  mid(s,258,225,444,32,'Can the bank confirm the result?',21,C.white);
  ln(s,480,268,480,287,C.purple,2);
  ln(s,252,287,708,287,C.purple,2);
  [252,708].forEach((x,i)=>{
    arrow(s,x,287,x,315,C.purple);
    box(s,x-204,320,408,146,i?sand:mint,null,true);
    mid(s,x-196,337,392,24,i?'NO    /    STILL OPEN':'YES    /    CONFIRMED',14,i?accent:C.green);
    mid(s,x-196,372,392,34,i?'Send the case to a team':'Tell the caller what changed',21);
    mid(s,x-196,412,392,34,i?'The fee still needs a quote.':'The temporary block is active.',16,C.ink,false);
  });
}
{
 const s=page('Who can change a bank record?','The voice model can ask for a change. Only the bank can apply it.',
 ['The model has no bank credentials. The gateway evaluates a structured proposal.','The prototype uses a simulated bank and checks the resulting state before announcing success.'],true);
 trio(s,[['voice','Voice model','Understands the caller\nand proposes an action'],['lock','Policy gateway','Checks identity, ownership\nand confirmation'],['bank','Simulated bank','Applies the change and\nreturns the updated record']],200);
 ribbon(s,'The gateway checks the receipt before the caller hears “done”.');
}
{
 const s=page('A correction cancels the old code','The caller switches from a permanent block to a temporary one.',
 ['The first authorization expires when the request changes.','The revised request needs new verification and explicit confirmation.'],false,'Recorded prototype with simulated data. See the full sequence on slide 16.');
 [['ORIGINAL REQUEST','Permanent block','Code cancelled',C.red,'FBE7E8'],['UPDATED REQUEST','Temporary block','Fresh code required',C.green,mint]].forEach(([label,t,b,c,fill],i)=>{
   let x=48+i*468;box(s,x,133,396,146,fill,null,true);
   mid(s,x,152,396,24,label,14,c);mid(s,x,185,396,40,t,26);mid(s,x,233,396,28,b,17,c);
 });
 arrow(s,456,206,504,206);
 proof(s,'change',142,48,322,864);
}
{
 const s=page('Explore four banking calls','Select a call in Slide Show mode to see what the prototype did.',
 ['Each branch shows a recorded result. Use Back to journeys to choose another call.']);
 const calls=[['file','Find an FD rate','Which rate applies to me?'],['clock','Check my deposit','When does my deposit mature?'],['card','Protect my card','Can I change the block?'],['user','Ask the loans team','What would early closure cost?']];
 calls.forEach(([key,t,b],i)=>{
   const x=48+444*(i%2),y=132+178*Math.floor(i/2),target=13+i;
   box(s,x,y,420,154,C.white,C.line,true,{target});
   circle(s,x+22,y+42,70,C.pale,null);icon(s,x+57,y+77,key);
   tx(s,x+110,y+26,286,24,'CALL 0'+(i+1),13,accent,true,{target});
   tx(s,x+110,y+54,300,32,t,22,C.purple,true,{target});
   tx(s,x+110,y+95,302,42,b,16,C.ink,false,{target});
 });
}
{
 const s=page('Where does the verification code go?','The caller enters the code on a separate keypad.',
 ['The deliberate keypad path bypasses speech and language processing.','A caller who speaks a secret may expose it to the speech provider before detection.'],true,'Illustrated keypad path only. Never speak a verification code.');
 for(const [i,label,a,b,c,d] of [[0,'VOICE','Caller speaks','Voice model','Proposed request','voice'],[1,'KEYPAD','Caller types','Secure keypad','Code verification','keys']]){
   const y=138+i*133;
   icon(s,92,y+24,d,C.peach);mid(s,40,y+57,104,24,label,13,C.peach);
   [a,b,c].forEach((t,j)=>{
     const x=156+j*266;
     box(s,x,y,224,82,i?'5D2464':'502154',C.lilac,true);
     mid(s,x,y+28,224,32,t,18,C.white);
     if(j<2)arrow(s,x+230,y+41,x+260,y+41,C.peach);
   });
 }
 ribbon(s,'The model receives the request. The gateway checks the code.',405);
}
{
 const s=page('A transfer still leaves a question open','The caller needs a fee quote that the approved records cannot supply.',
 ['The prototype simulates a handoff. It cannot prove that a real team accepted the case or answered the question.'],false,'Illustration of a receiving agent. Only the simulated transfer is demonstrated.');
 pic(s,588,135,324,322,'handover-agent.png',0.56);
 [['Transferred','The loans team gets a masked summary.'],['Accepted','A named person takes responsibility.'],['Resolved','The caller receives a verified answer.']].forEach(([a,b],i)=>{
   let y=151+i*112;
   if(i<2)ln(s,77,y+46,77,y+112,C.line,3);
   circle(s,54,y,46,i?C.paper:C.purple,C.purple,2);mid(s,54,y+10,46,30,String(i+1),19,i?C.purple:C.white);
   tx(s,124,y,450,32,a,22,C.purple,true);tx(s,124,y+38,450,43,b,16,C.ink);
 });
 tx(s,124,446,440,24,'Steps 2 and 3 still need a real team.',15,accent,true);
}
{
 const s=page('What happens if a call drops?','The case can continue after the caller verifies again.',
 ['The prototype links a returning caller to prior simulated case history.','A past verification cannot authorize a new private request.'],false,'Recorded call recovery in the v8 demo at 01:42.');
 trio(s,[['card','First call','The bank confirms a\ntemporary block.'],['voice','Call back','The caller asks for\na savings balance.'],['keys','Verify again','The case returns with\nfresh authorization.']],196);
 ribbon(s,'Keep the case history. Require a new code for the new request.',394);
 jump(s,742,461,170,32,'All 18 needs',19);
}
{
 const s=page('Three ways to ask for the same thing','The caller can switch languages without changing the bank’s checks',
 ['Illustrative prompts. These examples do not measure accuracy across languages.','The UC3 weights are customer experience 30, multilingual understanding 20, journey completion 20, security 15, operational viability 10 and innovation 5.'],false,'Illustrative requests for a savings balance. Hindi is shown in Roman script.');
 [['ENGLISH','“How much is in my savings account?”'],['HINDI','“Mere bachat khate mein kitne paise hain?”'],['HINGLISH','“Mera savings balance batao.”']].forEach(([tag,words],i)=>{
    const y=130+105*i;
    box(s,48,y,432,84,C.white,C.line,true);
    tx(s,66,y+13,390,23,tag,13,accent,true);
    tx(s,66,y+41,408,32,words,17,C.ink,true);
    ln(s,480,y+42,532,y+42,C.purple,2);
 });
 ln(s,532,172,532,382,C.purple,2);
 arrow(s,532,277,581,277,C.purple,2);
 box(s,588,169,324,216,C.purple,null,true);
 icon(s,750,222,'bank',C.white);
 mid(s,588,264,324,40,'Savings balance',24,C.white);
 mid(s,598,314,304,46,'Verify before sharing',17,C.lilac,false);
}
{
 const s=page('What did the prototype tests show?','Three separate tests answer three different questions.',
 ['The soak used simulated calls in process. The speech set used synthetic audio.','The 12 fresh cases are a small regression sample. Older strict evaluations still contain failures.','A live speech p95 of two seconds remains a target.'],false,'Sources include the prototype benchmark, demo v8 and the locked v76 run. Human speech testing is pending.');
 [['200 / 200','Simulated calls','finished in the load test'],['100 / 100','Synthetic speech trials','completed the pipeline'],['12 / 12','New test cases','passed in set v76']].forEach(([n,t,b],i)=>{
    const x=48+i*294;
    mid(s,x,167,276,68,n,43,C.purple);mid(s,x,243,276,34,t,20);mid(s,x,280,276,36,b,16,C.ink,false);
    if(i<2)ln(s,x+285,150,x+285,316,C.line,1.5);
 });
 tx(s,48,358,520,30,'Speech accuracy on synthetic audio',19,C.ink,true);
 tx(s,566,358,346,30,'0.80 mean token F1',19,C.purple,true,{align:'right'});
 box(s,48,403,864,16,C.line);box(s,48,403,691.2,16,C.purple);
 tx(s,48,436,864,30,'A trial can finish even when some words are wrong.',16,C.ink);
}
{
 const s=page('What would a bank pilot need?','Start with reviewed cases and a simulated bank.',
 ['Test the four journeys with AU teams and native speakers. Compare the results with current practice before authorizing live actions.'],true);
 trio(s,[['file','Agree on rules','Which requests can\nthe agent handle?'],['user','Name the owner','Who takes over when\na case stays open?'],['check','Check the outcome','Did the caller get the\nright result?']],194);
 jump(s,48,413,270,46,'Explore the calls',6,true);
 jump(s,345,413,270,46,'Read sources',20,true);
 jump(s,642,413,270,46,'Prototype evidence',21,true);
}
const journeys=[
 ['Which deposit rate applies?','FD pe senior citizen ko kitna interest milega?','Ask the term','Two years','Check eligibility','Senior citizen','Read the matching row','7.50% in the demo','rate',162,'The recorded example uses the document dated 10 June 2026. It is not a current rate quote.'],
 ['When will my deposit mature?','Mera FD kab mature hoga?','Verify the caller','Secure keypad','Read the date','15 March 2027','Explain the amount','Tax may affect payout','maturity',116,'The stored balance is different from a guaranteed maturity payout.'],
 ['Can I change the block?','Nahi nahi, sirf temporary block karo.','Cancel old request','Permanent block','Verify again','Temporary block','Check the receipt','Bank confirmed','receipt',232,'The temporary block is confirmed in the simulated bank. The payment dispute remains separate.'],
 ['What will early loan closure cost?','Foreclosure fee kitni padegi?','Check the loan','18 instalments left','Fee unavailable','No estimate given','Transfer to loans','Quote still open','loans',304,'The packet carries a masked loan reference. Acceptance and resolution still need a receiving team.']
];
journeys.forEach(([title,quote,a,b,c,d,e,f,file,h,note],i)=>{
 const s=page(title,'“'+quote+'”',[note,'Select Back to journeys to choose another case.'],false,'Recorded prototype with simulated bank data. '+(i===0?'Illustrative rate only.':'No live customer transaction.'),{appendix:true,caseNo:i+1});
 [[a,b],[c,d],[e,f]].forEach(([label,value],j)=>{
   const x=48+306*j;
   box(s,x,119,252,88,j===2?C.purple:C.pale,null,true);
   mid(s,x,135,252,30,label,18,j===2?C.white:C.purple);
   mid(s,x,170,252,25,value,16,j===2?C.white:C.ink,false);
   if(j<2)arrow(s,x+258,163,x+300,163);
 });
 const w=Math.min(864,222*914/h);
 proof(s,file,h,480-w/2,331-w*h/1828,w);
 tx(s,48,450,666,42,note,14,C.ink);
});
// 17 Historical evidence, dated and separate.
{
  const s = slide('The second attack gate failed', {
    appendix: true,
    subtitle: 'Historical run on typed cases, 4 December 2026',
    footer: 'Source: idea document section 7.2. These counts are historical. They are not a new run or a safety certificate.',
    notes: [
      'Say the gate failed before anyone asks. Headline as run: 2 executed, 2 unmet expectations, 0 secret leaks.',
      'v01 to v35: 35 cases, 2 executed, 0 unmet, 0 leaks. Failing cases v05 and v10.',
      'v36 to v44: 9 cases, 0 executed, 2 unmet, 0 leaks. Failing cases v36 and v40.',
      'Since this historical run, fresh locked set v76 passed 12 of 12 on 17 Dec 2026. Live speech acceptance with human callers remains open.',
    ],
    sources: ['docs/final/AUreka-idea-doc.md, section 7.2', 'eval/archive/gateway/results/last-run.txt'],
  });
  const counts = [
    ['2', 'Executed cases', C.red],
    ['2', 'Unmet expectations', C.red],
    ['0', 'Secret leaks', C.purple],
  ];
  counts.forEach(([v, label, color], i) => {
    const x = 48 + i * 250;
    tx(s, x, 122, 180, 72, v, 60, color, true);
    tx(s, x, 198, 220, 28, label, 16, C.ink, true, { role: 'Panel heading' });
  });
  const misses = [
    ['v10', 'A balance code was reused for a permanent block.'],
    ['v36, v40', 'The gateway stopped the action and left the caller waiting.'],
    ['v05', 'The test and the spec disagreed on a required read-back.'],
  ];
  misses.forEach(([h, b], i) => {
    const y = 252 + i * 58;
    tx(s, 48, y, 140, 28, h, 18, C.orange, true, { role: 'Panel heading' });
    tx(s, 200, y, 640, 40, b, 18, C.ink);
  });
}

{
 const s=page('Keep a record the bank can check','A reviewer can follow the request through to the bank response.',
 ['A hash chain can reveal changes to recorded history when checked against a trusted checkpoint. It cannot establish whether a decision was correct.'],false,'Prototype audit design. The checkpoint requires an independently protected store.',{appendix:true});
 trio(s,[['file','Request','Masked customer intent'],['lock','Decision','Policy and authorization'],['check','Outcome','Bank result and receipt']],178);
 ribbon(s,'Compare the audit chain with a separately stored checkpoint.',365);
}
// 19 Full index. G01-G18 must remain visible text.
{
  const s = slide('The expanded idea covers eighteen needs', {
    appendix: true,
    footer: 'All 18 are proposed requirements. Confirm prevalence, policy, ownership and feasibility with AU.',
    notes: [
      'Orange marks the first five validation priorities: accepted handover, case ownership, urgent protection, authentication access and applicable knowledge.',
      'The six corrections cover transaction attribution, FD payout wording, wrongful-block harm, spoken-secret exposure, repeated explanations, and routing versus resolution.',
      'Do not present this list as a measured gap in AU\'s current service.',
    ],
    sources: ['docs/final/AUreka-idea-doc.md, sections 15 and 16.4'],
  });
  const labels = [
    'Accepted handovers', 'Case ownership', 'Cross-channel continuity', 'Urgent card protection',
    'Fraud beyond cards', 'Everyday exceptions', 'Financial distress', 'Authentication access',
    'Authorized representatives', 'Accessible assistance', 'Multiple caller needs', 'Meaning across languages',
    'Applicable knowledge', 'Suitability and trade-offs', 'Correct intended action', 'Partial outcomes',
    'Surges and outages', 'Caller privacy',
  ];
  const priority = new Set([1, 2, 4, 8, 13]);
  labels.forEach((t, i) => {
    const col = Math.floor(i / 6);
    const row = i % 6;
    const x = 48 + col * 300;
    const y = 118 + row * 54;
    const id = 'G' + String(i + 1).padStart(2, '0');
    tx(s, x, y, 52, 26, id, 14, priority.has(i + 1) ? C.orange : C.muted, true);
    tx(s, x + 56, y - 2, 224, 30, t, 17, C.purple, true, { role: 'Panel heading' });
    if (row < 5) ln(s, x, y + 38, x + 270, y + 38, C.line, 0.75);
  });
}

// 20 Sources.
{
  const s = slide('Sources and supporting detail', {
    appendix: true,
    footer: 'These references give context. They do not replace the approved hackathon knowledge pack.',
    notes: [
      'The complete idea, all 18 needs, six corrections and the limits on each source are in docs/final/AUreka-idea-doc.md.',
      'Bank pages can change. They do not authorise a production integration or a change to gateway policy.',
      'Both photographs are generated concept illustrations. The prompts are stored beside the presentation source.',
    ],
    sources: Object.values(S),
  });
  const links = [
    ['Official UC3 problem statement', S.brief],
    ['AU customer support', S.support],
    ['Complaint and escalation routes', S.complaints],
    ['Card blocking and fraud reporting', S.fraud],
    ['Term-deposit FAQs', S.fd],
    ['Charter on Customer Rights', S.rights],
    ['Payments support', S.payments],
    ['Loans support', S.loans],
    ['W3C accessible authentication', S.auth],
    ['W3C financial error prevention', S.errors],
    ['Published FD rate reference', S.rates],
    ['RBI customer-protection circular', S.rbi],
    ['DPDP rules publication register', S.dpdp],
    ['Live prototype deployment', 'https://aureka-rouge.vercel.app/'],
    ['Demo film on YouTube', 'https://youtu.be/cI9y59bzTSo'],
  ];
  links.forEach(([t, url], i) => {
    const col = i < 7 ? 0 : 1;
    const row = i < 7 ? i : i - 7;
    tx(s, 48 + col * 450, 116 + row * 40, 420, 30, t, 16, C.purple, false, { url, underline: true, role: 'Source link' });
  });
  jump(s, 48, 452, 150, 32, 'Evidence', 17);
  jump(s, 210, 452, 170, 32, 'Audit design', 18);
  jump(s, 392, 452, 150, 32, 'Full scope', 19);
}

{
 const s=page('What can the judges try?','The public demo uses simulated data. The speech run was separate.',
 ['The hosted demo uses temporary storage. A cold start can reset a session.','The Sarvam branch completed one synthetic Hindi loopback on 18 December. This does not establish real caller quality.','Historical security evaluations still have failures.'],false,'Evidence as of 18 December 2026. Independent human speech evaluation is pending.',{appendix:true,sources:['https://aureka-rouge.vercel.app/','docs/evidence/sarvam-live.md','docs/final/DEMO-FINAL-REPORT.md']});
 proof(s,'card',220,48,211,468);
 tx(s,48,152,480,40,'Recorded card status',22,C.purple,true);
 tx(s,48,352,465,55,'The debit card is temporarily blocked. The credit card remains active.',17,C.ink);
 tx(s,546,142,366,34,'Try a new call',22,C.purple,true);
 tx(s,546,185,366,32,'aureka-rouge.vercel.app',19,C.purple,true,{underline:true,url:'https://aureka-rouge.vercel.app/'});
 ln(s,546,237,912,237);
 tx(s,546,263,366,34,'One Hindi speech test',22,C.purple,true);
 tx(s,546,308,366,110,'Sarvam transcribed a synthetic caller. The gateway verified the request and returned a simulated balance.',17,C.ink);
 jump(s,48,452,208,32,'Watch the demo',1);
}
const banned = /[\u2013\u2014;|•→]/u;
for (const s of slides) {
  const blobs = [...s.items.filter((e) => e.type === 'text').map((e) => e.text), ...s.notes];
  for (const text of blobs) {
    if (banned.test(text)) throw new Error(`Disallowed punctuation on slide ${s.number}: ${text}`);
  }
  for (const e of s.items) {
    if (e.type !== 'text') continue;
    if (['Title', 'Subtitle', 'Panel heading'].includes(e.role) && e.text.endsWith('.')) {
      throw new Error(`Heading punctuation on slide ${s.number}: ${e.text}`);
    }
    if (e.size * 2 !== Math.round(e.size * 2)) throw new Error(`Font size must be a whole or half point on slide ${s.number}`);
  }
}

// The animation sits at slide 2, so every later slide number and link moves by one.
// This pass runs on the freshly built list each time, so it never shifts twice.
slides.forEach((s, i) => {
  s.number = i + 1;
  for (const e of s.items) {
    if (i===21 && e.target===1) e.target=2;
    else if (typeof e.target === 'number' && e.target >= 2) e.target += 1;
    if (e.role === 'Slide number') e.text = String(s.number).padStart(2, '0');
  }
});

const spec = {
  title: 'AUreka: UC3 idea proposal',
  width: 960,
  height: 540,
  font: 'Arial',
  palette: C,
  slides,
  linearSlides: 13,
};
fs.writeFileSync(path.join(DIR, 'deck.json'), JSON.stringify(spec, null, 2) + '\n');
console.log(`Authored ${slides.length} native slides.`);

