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
      'Open with the caller, not the stack. AUreka is a proposed voice service for Use Case 3.',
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
  tx(s, 48, 352, 430, 56, 'Multilingual inbound voice service\nUC3 submission: prototype and live demo', 18, C.lilac);
  jump(s, 48, 436, 196, 40, 'Explore the idea', 2, true);
  tx(s, 48, 492, 280, 16, 'Vedant Mahajan', 12, C.lilac);
  tx(s, 48, 510, 240, 16, '18 December 2026', 11, C.lilac, false, { italic: true });
  tx(s, 700, 512, 230, 16, 'Concept illustration', 10, C.white, false, { align: 'right' });
}

// 02 The concept animation, embedded as native PowerPoint media.
{
  const s = slide('See the idea in motion', {
    dark: true,
    subtitle: 'A narrated walkthrough of the proposal, captioned end to end',
    footer: 'Concept animation. Simulated bank data and OTP delivery are labelled in the video.',
    notes: [
      'Play the animation here if the room has two minutes, or skip it and keep the pitch short.',
      'It is a concept animation, not a live product demo. The bank data and OTP delivery are simulated.',
      'It runs 2 minutes 19 seconds with narration and matching captions. The file is docs/final/AUreka-explainer.mp4.',
    ],
    sources: ['docs/final/AUreka-explainer.mp4', 'docs/presentation/video/README.md'],
  });
  box(s, 192, 136, 588, 330.75, C.orange);
  s.items.push({
    type: 'video', x: 186, y: 130, w: 588, h: 330.75,
    file: path.join(DIR, '..', 'final', 'AUreka-explainer.mp4'),
    poster: path.join(DIR, 'assets', 'explainer-poster.png'),
  });
  tx(s, 186, 468, 588, 16, '2 min 19 s  ·  12 scenes  ·  narration and captions', 11, C.lilac, false, { align: 'center' });
}

// 03 The brief, through one caller.
{
  const s = slide('A caller needs help before a menu', {
    subtitle: 'The brief names rigid menus, repeated checks and transfers',
    footer: 'Source: HackerEarth UC3 problem statement. The caller line is illustrative.',
    notes: [
      'Read the line aloud, then name the three frictions the brief already states.',
      'Do not claim that AU\'s current voice service fails these tests. That comparison needs AU evidence.',
      'The pitch that follows asks who owns the need after the call, not only how the bot classifies it.',
    ],
    sources: [S.brief],
  });
  tx(s, 48, 124, 380, 20, 'ILLUSTRATIVE CALLER', 12, C.muted, true);
  tx(s, 48, 156, 390, 168, '"Kisi ne mere card\nse payment kiya\nhai."', 32, C.purple, true);
  tx(s, 48, 348, 380, 72, 'The caller asks for protection and a clear next step.', 20, C.ink);
  ln(s, 456, 128, 456, 448, C.line, 1.25);
  const needs = [
    ['01', 'Find the right option', 'A menu asks the caller to classify the problem before anyone helps.'],
    ['02', 'Explain it again', 'A transfer can make the caller repeat the story and the checks.'],
    ['03', 'Keep an owner', 'Routing the call can still leave the need without a named team.'],
  ];
  needs.forEach(([n, h, b], i) => {
    const y = 124 + i * 108;
    tx(s, 488, y, 52, 32, n, 22, C.orange, true);
    tx(s, 548, y, 364, 32, h, 22, C.purple, true, { role: 'Panel heading' });
    tx(s, 548, y + 38, 364, 52, b, 17, C.ink);
    if (i < 2) ln(s, 548, y + 96, 900, y + 96, C.line, 1);
  });
}

// 03 One path, two legitimate finishes.
{
  const s = slide('Finish with a bank result or an owner', {
    subtitle: 'Proposed path in English, Hindi and Hinglish',
    footer: 'Design proposal. Caller-ID match, OTP delivery and the bank service are simulated in the prototype.',
    notes: [
      'Walk left to right, then down. The caller can correct the request before the bank commits it.',
      'A public rate question does not need personal authentication. A balance or a card change does.',
      'Point at the two finishes. A committed bank result and an accepted human case are both valid. A transfer attempt alone is neither.',
    ],
    sources: [S.brief, 'docs/final/AUreka-idea-doc.md, sections 2 and 15'],
  });
  const steps = [
    ['01', 'Speak', 'The caller uses English, Hindi or Hinglish, and can interrupt.'],
    ['02', 'Clarify', 'A correction replaces the pending request before commitment.'],
    ['03', 'Check', 'The gateway tests identity, ownership, purpose and confirmation.'],
  ];
  steps.forEach(([n, h, b], i) => {
    const x = 48 + i * 248;
    box(s, x, 124, 228, 168, C.white, C.line, true);
    tx(s, x + 16, 138, 50, 24, n, 14, C.orange, true);
    tx(s, x + 16, 168, 196, 32, h, 22, C.purple, true, { role: 'Panel heading' });
    tx(s, x + 16, 208, 196, 68, b, 15, C.ink);
    if (i < 2) arrow(s, x + 228, 208, x + 248, 208, C.orange, 1.75);
  });
  tx(s, 48, 312, 760, 26, 'Then the call finishes in one of two ways', 16, C.muted, true);
  box(s, 48, 348, 420, 112, C.purple, null, true);
  tx(s, 68, 364, 380, 30, 'The bank confirms the action', 20, C.white, true, { role: 'Panel heading' });
  tx(s, 68, 400, 380, 44, 'Success is spoken only after a committed result.', 16, C.lilac);
  box(s, 492, 348, 420, 112, C.pale, null, true);
  tx(s, 512, 364, 380, 30, 'A team accepts the open need', 20, C.purple, true, { role: 'Panel heading' });
  tx(s, 512, 400, 380, 44, 'The caller hears the owner and the next step.', 16, C.ink);
}

// 04 Trust boundary.
{
  const s = slide('The bank keeps control of every action', {
    dark: true,
    subtitle: 'The model proposes a typed intent. The gateway decides',
    footer: 'Proposed trust boundary. A live action still needs bank policy and a verified system result.',
    notes: [
      'The model has no bank credentials and no path to the bank. It can only propose a typed intent.',
      'AI signals may remove permission. They cannot grant it.',
      'The keypad arrow points only at the gateway. That is the Rule 4 path for the approved code.',
    ],
    sources: ['docs/final/AUreka-idea-doc.md, sections 2.1, 2.2 and 5'],
  });
  const nodes = [
    { x: 48, w: 236, k: 'No bank credentials', t: 'Voice model', b: 'Understands the request\nProposes a typed intent' },
    { x: 348, w: 264, k: 'Bank-owned rules', t: 'Policy gateway', b: 'Identity and ownership\nPurpose and confirmation' },
    { x: 676, w: 236, k: 'Simulated service', t: 'Bank service', b: 'Returns verified data\nConfirms the action' },
  ];
  nodes.forEach((n) => {
    tx(s, n.x, 122, n.w, 22, n.k, 13, C.peach, true);
    box(s, n.x, 152, n.w, 148, n.x === 348 ? C.purple : '55215B', null, true);
    tx(s, n.x + 18, 172, n.w - 36, 36, n.t, 24, C.white, true, { role: 'Panel heading' });
    tx(s, n.x + 18, 218, n.w - 36, 60, n.b, 16, C.lilac);
  });
  arrow(s, 292, 226, 340, 226, C.peach, 2);
  arrow(s, 620, 226, 668, 226, C.peach, 2);
  box(s, 348, 348, 264, 52, null, 'C4AACB', true, { weight: 1.5 });
  tx(s, 364, 362, 232, 28, 'Secure keypad code', 18, C.white, true, { align: 'center' });
  arrow(s, 480, 348, 480, 308, C.peach, 1.75);
  tx(s, 48, 360, 276, 64, 'Approved knowledge answers a public question', 16, C.lilac);
  tx(s, 676, 360, 236, 64, 'Each decision joins a record the bank can check', 16, C.lilac);
}

// 05 Language and correction.
{
  const s = slide('A correction replaces the pending request', {
    subtitle: 'Illustrative dialogue, not a recorded call',
    footer: 'Authenticate again and read the new request back before changing a card control.',
    notes: [
      'Act out the correction. The first request is a full block. The caller narrows it to online payments.',
      'English, Hindi and Hinglish are the benchmarked languages. A fourth language needs its own test.',
      'An interruption cannot undo an action the bank has already committed. Say what happened, and what is still open.',
    ],
    sources: [S.brief, 'docs/final/AUreka-idea-doc.md, sections 2.3 and 15'],
  });
  box(s, 48, 120, 430, 196, C.pale, null, true);
  tx(s, 68, 136, 390, 20, 'CALLER, HINGLISH', 12, C.muted, true);
  tx(s, 68, 166, 390, 128, '"Card block karo.\nNahi, sirf online\nband karo."', 28, C.purple, true);
  tx(s, 508, 120, 400, 20, 'UPDATED REQUEST', 12, C.muted, true);
  tx(s, 508, 150, 400, 78, 'Disable online payments', 28, C.purple, true, { role: 'Panel heading' });
  tx(s, 508, 236, 400, 70, 'Read that request back. Leave POS and ATM unchanged.', 18, C.ink);
  const langs = [
    ['English', 'The caller can stay in English.'],
    ['Hindi', 'The caller can stay in Hindi.'],
    ['Hinglish', 'The caller can mix and correct.'],
  ];
  langs.forEach(([h, b], i) => {
    const x = 48 + i * 300;
    tx(s, x, 348, 270, 28, h, 20, i === 2 ? C.orange : C.purple, true, { role: 'Panel heading' });
    ln(s, x, 382, x + 250, 382, i === 2 ? C.orange : C.line, 2);
    tx(s, x, 394, 270, 56, b, 16, C.ink);
  });
}

// 06 Clickable journey index.
{
  const s = slide('Explore the four proposed journeys', {
    subtitle: 'Select a row in Slide Show to open that case',
    footer: 'Illustrative journeys. A balance or a card change uses the simulated authentication flow.',
    notes: [
      'Invite a judge to pick a row. Each case returns here.',
      'The four rows match the required informational, personal, controlled-action and human-transfer journeys.',
      'Stay on this slide if the room wants the short pitch. The cases are optional branches.',
    ],
    sources: [S.brief, 'docs/boardroom/round4-B-demo-script.md'],
  });
  const rows = [
    ['01', 'Ask about FD rates', 'Public answer from the matching row', '"Senior citizen ko kitna interest milega?"', 13],
    ['02', 'Understand an FD', 'Date from the record, balance labelled', '"Mera FD kab mature hoga?"', 14],
    ['03', 'Report card misuse', 'Block confirmed, report handed on', '"Kisi ne mere card se payment kiya."', 15],
    ['04', 'Get an exact loan quote', 'Loans accepts the quote request', '"Foreclose karne ke liye kitna dena hai?"', 16],
  ];
  rows.forEach(([n, t, outcome, q, target], i) => {
    const y = 118 + i * 86;
    box(s, 48, y, 864, 78, i % 2 ? C.pale : C.white, null, false, { target });
    tx(s, 64, y + 22, 48, 32, n, 22, C.orange, true, { target });
    tx(s, 124, y + 12, 360, 30, t, 20, C.purple, true, { target, role: 'Panel heading' });
    tx(s, 124, y + 42, 360, 24, outcome, 14, C.muted, false, { target });
    tx(s, 500, y + 24, 360, 32, q, 15, C.ink, false, { target });
    arrow(s, 876, y + 39, 894, y + 39, C.purple, 1.75);
  });
}

// 07 Keypad isolation.
{
  const s = slide('Secure keypad entry bypasses the AI', {
    dark: true,
    subtitle: 'The approved code goes to the gateway and skips the model',
    footer: 'A spoken code can reach the speech vendor first. Interrupt, scrub it, and invalidate that code.',
    notes: [
      'State Rule 4 in the board\'s words if asked: an OTP is never spoken to, heard by or visible to the AI. Keypad digits go straight to the gateway and never pass through ASR, the LLM, transcripts or logs.',
      'That sentence covers the approved keypad path. It does not mean a volunteered spoken code can be stopped before the speech vendor receives it.',
      'Last 4 chooses the caller\'s own card. The caller line and the keypad code authenticate. A code for a balance read cannot authorise a block.',
    ],
    sources: ['docs/final/AUreka-idea-doc.md, sections 5.1 and 5.2'],
  });
  box(s, 78, 148, 86, 112, null, C.white, true, { weight: 2 });
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) circle(s, 96 + c * 22, 166 + r * 28, 10, C.white, C.white, 0);
  }
  tx(s, 48, 274, 148, 32, 'Caller keypad', 16, C.white, true, { align: 'center', role: 'Panel heading' });
  arrow(s, 188, 204, 286, 204, C.peach, 2.5);
  box(s, 300, 140, 280, 168, C.purple, null, true);
  tx(s, 320, 176, 240, 96, 'Gateway\nverification', 28, C.white, true, { align: 'center', role: 'Panel heading' });
  ln(s, 604, 204, 652, 204, '8A6B90', 2.25);
  ln(s, 664, 184, 692, 220, C.peach, 2.75);
  ln(s, 692, 184, 664, 220, C.peach, 2.75);
  tx(s, 712, 176, 180, 56, 'Voice\nmodel', 22, C.white, true, { role: 'Panel heading' });
  tx(s, 48, 360, 420, 64, 'Each code covers only the purpose named when it was sent.', 18, C.white);
  tx(s, 500, 360, 412, 64, 'Last 4 selects the caller\'s card. The line and the code authenticate.', 18, C.lilac);
}

// 08 Ownership through resolution.
{
  const s = slide('Keep the case visible through resolution', {
    subtitle: 'A transfer attempt, an accepted handover and a closed need stay separate',
    footer: 'Proposed case lifecycle. The photograph is a concept illustration, not an AU employee.',
    notes: [
      'Ask who accepts the case, in which language, and what the caller hears if that team is unavailable.',
      'The packet carries masked verified facts, the authentication scope, the language and the open need. It does not carry a keypad code.',
      'Do not treat a local reference number as a formal dispute or a liability decision.',
    ],
    sources: [S.complaints, S.support, 'docs/final/AUreka-idea-doc.md, section 15'],
  });
  const states = [
    ['Reported', 'The bank records the request.'],
    ['Accepted', 'A team takes responsibility.'],
    ['Resolved', 'The bank closes the need.'],
  ];
  ln(s, 72, 148, 392, 148, C.line, 1.5);
  states.forEach(([t, b], i) => {
    const x = 48 + i * 168;
    circle(s, x + 8, 138, 20, i === 1 ? C.orange : C.paper, i === 1 ? C.orange : C.line, 1.75);
    tx(s, x, 172, 156, 28, t, 18, C.purple, true, { role: 'Panel heading' });
    tx(s, x, 204, 156, 48, b, 15, C.ink);
  });
  box(s, 48, 268, 500, 188, C.pale, null, false);
  tx(s, 68, 284, 180, 22, 'Receiving team', 13, C.muted, true);
  tx(s, 260, 280, 268, 30, 'Loans servicing', 20, C.purple, true);
  tx(s, 68, 328, 180, 22, 'Open need', 13, C.muted, true);
  tx(s, 260, 324, 268, 30, 'Exact foreclosure quote', 18, C.ink, true);
  tx(s, 68, 372, 180, 22, 'What travels', 13, C.muted, true);
  tx(s, 260, 368, 268, 64, 'Language, masked facts, and the checks already completed', 16, C.ink);
  pic(s, 588, 124, 324, 248, 'handover-agent.png', 0.72);
  tx(s, 588, 382, 324, 48, 'A person receives the open need', 18, C.purple, true);
  tx(s, 588, 432, 324, 16, 'Concept illustration', 10, C.muted);
}

// 09 The expanded idea, grouped. Full index remains on slide 19.
{
  const s = slide('A transfer can leave the need unfinished', {
    subtitle: 'First validation priorities from the 7 December idea revision',
    footer: 'Proposed requirements. The reference slide lists all 18. Prevalence and owners need AU confirmation.',
    notes: [
      'These four are the first items to test with AU. They are proposals, not findings about the current service.',
      'Open the full list if a judge asks what else is covered. The six corrections live in the idea document, section 16.4.',
      'Do not promise a weaker check for a caller who cannot use the keypad. Offer a person, and keep the authority test.',
    ],
    sources: ['docs/final/AUreka-idea-doc.md, sections 15 and 16'],
  });
  ruleHeading(s, 48, 118, 400, 'Accepted handover', 'A named team takes the case. The caller can ask later what happened.', { bodyH: 72 });
  tx(s, 48, 230, 400, 40, 'Also covers case ownership and channel continuity.', 15, C.muted);
  ruleHeading(s, 512, 118, 400, 'Urgent card protection', 'Secure the caller\'s card when the charge cannot be matched. Then send the report on.', { bodyH: 72 });
  tx(s, 512, 230, 400, 40, 'Also covers fraud beyond cards, exceptions and hardship.', 15, C.muted);
  ruleHeading(s, 48, 286, 400, 'Assisted route', 'Keep the identity checks. Offer a person if the keypad cannot be finished.', { bodyH: 72 });
  tx(s, 48, 398, 400, 40, 'Also covers representatives, slower speech and privacy.', 15, C.muted);
  ruleHeading(s, 512, 286, 400, 'Applicable knowledge', 'Use the matching product, row and period. Confirm that product before a change.', { bodyH: 72 });
  tx(s, 512, 398, 400, 40, 'Also covers trade-offs, right action, partial outcomes.', 15, C.muted);
  jump(s, 724, 452, 188, 32, 'All 18 needs', 19);
}

// 10 Official weights. Not a self-score.
{
  const s = slide('Seventy of 100 points sit in the call', {
    subtitle: 'Official UC3 weights from the problem statement',
    footer: 'Source: HackerEarth UC3 problem statement, section 5. This slide assigns no score to the proposal.',
    notes: [
      'Customer experience 30, multilingual understanding 20 and journey completion 20 sum to 70. Security is 15, latency and operations 10, demonstration 5.',
      'Select a row to open the slide that addresses that weight. The bars are the published weights, not a result.',
      'About 70 percent of the score depends on how the call feels and whether the need finishes. The gateway is what makes action safe.',
    ],
    sources: [S.brief],
  });
  const weights = [
    ['Customer experience', 30, 8, C.purple],
    ['Multilingual understanding', 20, 5, C.purple],
    ['Journey completion', 20, 6, C.purple],
    ['Security and audit', 15, 4, '8A4A86'],
    ['Latency and operations', 10, 11, '8A4A86'],
    ['Demonstration', 5, 7, '8A4A86'],
  ];
  weights.forEach(([label, value, target, fill], i) => {
    const y = 118 + i * 58;
    box(s, 48, y, 864, 50, C.paper, null, false, { target });
    tx(s, 48, y + 12, 280, 26, label, 16, C.ink, true, { target });
    box(s, 340, y + 14, value * 14, 22, fill, null, false, { target });
    tx(s, 340 + value * 14 + 12, y + 12, 48, 26, String(value), 18, C.orange, true, { target });
  });
}

// 11 Targets, labelled as targets.
{
  const s = slide('Measure the whole journey', {
    subtitle: 'The 2.0 second figure is a target',
    footer: 'Target: p95 from VAD end to first TTS byte. As run figures dated 11 and 17 Dec 2026. No live speech p95 claimed.',
    notes: [
      'If asked for the latency number, say 2.0s is a kill bar, not a measurement. Prototype measured 11 Dec 2026: deterministic text core p50 46 ms (excl. VAD/ASR/TTS). A 200-call degraded soak passed 200/200 with whole-call p95 895 ms in-process. Four journeys were Kernel-verified in en/hi/Hinglish. Fresh locked set v76 passed 12 of 12 on 17 Dec 2026 including enumeration transfer cases. Live speech p95 still needs at least 40 noised 8 kHz clips on an Indian-region path.',
      'Also report a useful audible reply and the time until the need is actually closed.',
      'Count wrongful blocks, callers who abandon, and callers who cannot authenticate. A clean average can hide that harm.',
    ],
    sources: ['docs/final/AUreka-idea-doc.md, sections 6.2 and 16.3'],
  });
  tx(s, 48, 122, 360, 20, 'TURN LATENCY TARGET', 12, C.muted, true);
  tx(s, 48, 148, 360, 96, '2.0 s', 72, C.orange, true);
  tx(s, 48, 258, 360, 64, '95th percentile on 8 kHz test clips', 20, C.purple, true);
  tx(s, 48, 340, 360, 72, 'As run: text core p50 46 ms (11 Dec). Fresh locked set v76 passed 12 of 12 (17 Dec).', 16, C.ink);
  ln(s, 440, 128, 440, 460, C.line, 1.25);
  const metrics = [
    ['Correct outcomes', 'Did the authorised task finish as the caller intended?'],
    ['Accepted handovers', 'Did a team take the open need?'],
    ['Customer effort', 'Did the caller repeat the story or call again?'],
    ['Wrongful blocks', 'Did a passed check change the wrong card?'],
  ];
  metrics.forEach(([h, b], i) => {
    const y = 122 + i * 86;
    tx(s, 472, y, 420, 28, h, 20, C.purple, true, { role: 'Panel heading' });
    tx(s, 472, y + 32, 420, 44, b, 16, C.ink);
  });
}

// 12 The ask.
{
  const s = slide('Validate the four journeys with AU teams', {
    dark: true,
    subtitle: 'Before any live customer action',
    footer: 'Vedant Mahajan. UC3 submission. Live demo: aureka-rouge.vercel.app.',
    notes: [
      'Ask for a scoped review, not a production decision.',
      'The next evidence is the approved customer and knowledge pack, the receiving-team roster, and a baseline for repeat contacts.',
      'Select Explore the journeys or Read sources. Do not claim a measured saving, a certification or a live latency result.',
      'The v8 demo film and the live deployment at aureka-rouge.vercel.app show the current build. Strict legacy gates remain red by design and are disclosed, not hidden.',
    ],
    sources: ['docs/final/AUreka-idea-doc.md, sections 15 and 16'],
  });
  const asks = [
    ['Policy owner', 'Name the owner and the stop condition for each permitted action.'],
    ['Receiving team', 'Name the team that can accept each open need in the caller\'s language.'],
    ['Shared baseline', 'Count correct outcomes, accepted handovers and repeat calls apart.'],
  ];
  asks.forEach(([h, b], i) => {
    const x = 48 + i * 298;
    tx(s, x, 140, 268, 36, h, 22, C.white, true, { role: 'Panel heading' });
    ln(s, x, 184, x + 268, 184, C.orange, 2);
    tx(s, x, 200, 268, 96, b, 16, C.lilac);
  });
  jump(s, 48, 360, 230, 42, 'Explore the journeys', 6, true);
  jump(s, 296, 360, 176, 42, 'Read sources', 20, true);
  tx(s, 48, 428, 760, 28, 'Start on approved data. Review decisions before any live action.', 18, C.white);
}

// 13-16 Optional cases.
{
  const s = slide('Answer only from the applicable terms', {
    appendix: true, caseNo: 1,
    footer: 'Informational journey. No personal authentication. The supplied rate sheet is historical, effective 23 April 2026.',
    notes: [
      'Ask the tenure before quoting a rate. Then confirm the customer category.',
      'A number from the wrong row is still a wrong answer. If the approved source is missing or stale for the question, refuse to invent a rate.',
      'No rate figure appears on this slide.',
    ],
    sources: [S.brief, S.rates, 'docs/final/AUreka-idea-doc.md, sections 4.1 and 15'],
  });
  tx(s, 48, 116, 400, 20, 'CASE 01  INFORMATIONAL', 12, C.muted, true);
  tx(s, 48, 156, 400, 140, '"FD pe senior citizen ko kitna interest milega?"', 26, C.purple, true);
  tx(s, 48, 320, 390, 80, 'A public question. Answer from the approved row, or say the source does not cover it.', 16, C.ink);
  const terms = [
    ['Tenure', 'Ask which period the caller means.'],
    ['Customer category', 'Use the eligibility terms that apply.'],
    ['Rate and conditions', 'Check the approved passage and row.'],
    ['Effective period', 'Say which date the row carries.'],
  ];
  terms.forEach(([h, b], i) => {
    const y = 124 + i * 74;
    circle(s, 500, y + 6, 12, i === 3 ? C.orange : C.purple, null);
    tx(s, 528, y, 370, 26, h, 18, C.purple, true, { role: 'Panel heading' });
    tx(s, 528, y + 28, 370, 32, b, 16, C.ink);
  });
}
{
  const s = slide('Keep the FD context and label the balance', {
    appendix: true, caseNo: 2,
    footer: 'Personal journey. Caller-ID match and a keypad code for this read come first. Bank data is simulated.',
    notes: [
      'Resolve "usse" against the FD just discussed. Do not invent another deposit.',
      'Read the stored figure as the balance. An exact maturity payout needs an authorised quote unless the approved method and inputs are both present.',
      'An accepted transfer does not itself produce the quote.',
    ],
    sources: [S.fd, 'docs/final/AUreka-idea-doc.md, section 4.2'],
  });
  tx(s, 48, 116, 430, 20, 'CASE 02  PERSONAL INFORMATION', 12, C.muted, true);
  tx(s, 48, 160, 420, 100, '"Mera FD kab mature hoga?"', 26, C.purple, true);
  tx(s, 48, 280, 420, 100, '"Aur usse kitna milega?"', 26, C.purple, true);
  const rows = [
    ['Maturity date', 'Read it from the verified record', false],
    ['Stored balance', 'Label the figure as the balance', false],
    ['Exact payout', 'Ask an authorised team for the quote', true],
  ];
  rows.forEach(([h, b, hot], i) => {
    const y = 128 + i * 96;
    box(s, 500, y, 412, 84, hot ? C.pale : C.white, null, false);
    tx(s, 520, y + 12, 372, 28, h, 20, hot ? C.orange : C.purple, true, { role: 'Panel heading' });
    tx(s, 520, y + 44, 372, 28, b, 16, C.ink);
  });
}
{
  const s = slide('Block the card, then hand over the report', {
    appendix: true, caseNo: 3,
    footer: 'Controlled action. A permanent block is terminal. The block, a replacement and a formal dispute stay separate.',
    notes: [
      'Keep the locked order: mocked caller-ID match, a keypad code for this block, the caller\'s own card, a supported transaction read-back, an irreversibility warning, two explicit yeses, then the bank result.',
      'The published transaction fields do not guarantee a card identifier. Do not invent a link.',
      'If the code cannot be completed, move to priority hotlisting. Do not weaken the check.',
    ],
    sources: ['docs/boardroom/round4-B-demo-script.md', 'docs/final/AUreka-idea-doc.md, section 4.3', S.fraud],
  });
  tx(s, 48, 112, 500, 18, 'CASE 03  CARD MISUSE', 12, C.muted, true);
  const nodes = [
    [48, 146, '01', 'Match the caller line'],
    [336, 146, '02', 'Enter a keypad code for this block'],
    [624, 146, '03', 'Select the caller\'s own card'],
    [624, 292, '04', 'Read a supported transaction'],
    [336, 292, '05', 'Warn, then collect two yeses'],
    [48, 292, '06', 'Confirm the block with the bank'],
  ];
  nodes.forEach(([x, y, n, t]) => {
    const last = n === '06';
    box(s, x, y, 268, 92, last ? C.purple : C.pale, null, true);
    tx(s, x + 14, y + 12, 40, 22, n, 14, last ? C.peach : C.orange, true);
    tx(s, x + 14, y + 36, 240, 46, t, 16, last ? C.white : C.purple, true, { role: 'Panel heading' });
  });
  arrow(s, 316, 192, 336, 192);
  arrow(s, 604, 192, 624, 192);
  arrow(s, 758, 238, 758, 292);
  arrow(s, 624, 338, 604, 338);
  arrow(s, 336, 338, 316, 338);
  tx(s, 48, 404, 660, 28, 'If the code cannot be completed, hand over to hotlisting first.', 16, C.orange, true);
}
{
  const s = slide('Carry the quote request to loans', {
    appendix: true, caseNo: 4,
    footer: 'Human-transfer journey. Disclose only authenticated facts. The quote stays open until an authorized answer arrives.',
    notes: [
      'The supplied loan fields can support a balance and EMI read. They do not include an exact foreclosure amount.',
      'Say what the packet contains, then who must accept it. If that queue fails, keep the request visible and offer an approved alternative.',
      'Do not infer a closed complaint from a routing decision.',
    ],
    sources: [S.loans, 'docs/final/AUreka-idea-doc.md, section 4.4'],
  });
  tx(s, 48, 116, 420, 18, 'CASE 04  HUMAN TRANSFER', 12, C.muted, true);
  tx(s, 48, 148, 420, 88, '"Loan foreclose karna hai. Kitna dena padega?"', 22, C.purple, true);
  const packet = [
    ['Language', 'Hinglish, unless the caller switches'],
    ['Verified facts', 'Loan balance and EMI from the supplied record'],
    ['Open need', 'Exact foreclosure quote'],
    ['Already checked', 'Caller line and a code for this read'],
  ];
  packet.forEach(([h, b], i) => {
    const y = 252 + i * 46;
    tx(s, 48, y, 150, 24, h, 14, C.muted, true);
    tx(s, 200, y, 270, 40, b, 14, C.ink);
  });
  arrow(s, 486, 300, 536, 300, C.orange, 2.25);
  box(s, 548, 168, 364, 250, C.pale, null, true);
  tx(s, 572, 196, 316, 28, 'LOANS SERVICING', 12, C.muted, true, { align: 'center' });
  tx(s, 572, 240, 316, 70, 'Accepts the quote request', 24, C.purple, true, { align: 'center', role: 'Panel heading' });
  tx(s, 572, 320, 316, 64, 'The caller hears the owner and what happens next.', 16, C.ink, false, { align: 'center' });
}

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
    sources: ['docs/final/AUreka-idea-doc.md, section 7.2', 'docs/eval/gateway/results/last-run.txt'],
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

// 18 Audit design.
{
  const s = slide('Keep a record the bank can check', {
    appendix: true,
    footer: 'Proposed audit design. An outside checkpoint can reveal a rewritten chain. It does not prove the action was right.',
    notes: [
      'The record keeps the masked intent, the rule, the confirmation, the bank result and the open need. Keypad digits stay out of it.',
      'A hash chain alone can be rewritten by someone with access to the store. The target design adds an independent checkpoint.',
      'A second local file does not by itself prove an independent anchor.',
    ],
    sources: ['docs/final/AUreka-idea-doc.md, sections 5.5 and 5.6', S.brief],
  });
  const nodes = [
    ['Request', 'Masked intent and the facts already verified'],
    ['Decision', 'The rule used, and the confirmation collected'],
    ['Outcome', 'The bank response, and any need still open'],
  ];
  nodes.forEach(([h, b], i) => {
    const x = 48 + i * 300;
    box(s, x, 140, 272, 132, C.pale, null, true);
    tx(s, x + 18, 156, 236, 32, h, 22, C.purple, true, { role: 'Panel heading' });
    tx(s, x + 18, 198, 236, 56, b, 16, C.ink);
    if (i < 2) arrow(s, x + 272, 206, x + 300, 206);
  });
  ln(s, 184, 284, 184, 332, C.line, 1.5);
  ln(s, 184, 332, 776, 332, C.line, 1.5);
  ln(s, 484, 284, 484, 332, C.line, 1.5);
  ln(s, 776, 284, 776, 332, C.line, 1.5);
  arrow(s, 480, 332, 480, 368, C.orange, 1.75);
  box(s, 250, 368, 460, 52, null, C.purple, true, { weight: 1.5 });
  tx(s, 266, 382, 428, 28, 'Checkpoint outside the primary store', 18, C.purple, true, { align: 'center' });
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
    const y = 118 + row * 52;
    const id = 'G' + String(i + 1).padStart(2, '0');
    tx(s, x, y, 52, 24, id, 13, priority.has(i + 1) ? C.orange : C.muted, true);
    tx(s, x + 56, y - 2, 220, 28, t, 16, C.purple, true, { role: 'Panel heading' });
    if (row < 5) ln(s, x, y + 36, x + 270, y + 36, C.line, 0.75);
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

// 21 Live deployment and current film evidence, as run.
{
  const s = slide('Live today: deployed prototype and demo film', {
    appendix: true,
    subtitle: 'As run on 17 and 18 December 2026',
    footer: 'As run evidence. Bank data, OTP delivery and handoffs remain SIMULATED in every mode.',
    notes: [
      'The v8 demo film runs 3 minutes 08 seconds and passed independent review at 9.3 out of 10 with zero P1 and zero P2 findings (Cycle 40, 17 Dec 2026).',
      'Fresh locked set v76 passed 12 of 12 on first run (17 Dec 2026), including two enumeration transfer cases with handoff assertions.',
      'Production is live at aureka-rouge.vercel.app and auto-deploys on every master push. The deployed instance is demo grade and ephemeral.',
      'Sarvam speech and LLM providers completed one live Hindi journey on the application branch on 18 Dec 2026. See docs/evidence/sarvam-live.md.',
    ],
    sources: ['docs/final/DEMO-FINAL-REPORT.md', 'packages/gateway/heldout-v76/results/first-run.json', 'docs/evidence/sarvam-live.md', 'https://aureka-rouge.vercel.app'],
  });
  const counts = [
    ['3:08', 'Demo film v8', C.purple],
    ['12/12', 'Fresh locked set v76', C.green],
    ['9.3/10', 'Independent film review', C.orange],
  ];
  counts.forEach(([v, label, color], i) => {
    const x = 48 + i * 250;
    tx(s, x, 122, 220, 72, v, 54, color, true);
    tx(s, x, 198, 220, 28, label, 16, C.ink, true, { role: 'Panel heading' });
  });
  const rows = [
    ['Live URL', 'aureka-rouge.vercel.app, production auto-deploys on every master push.'],
    ['Sarvam', 'Opt-in speech and LLM providers proven live on the application branch, 18 Dec.'],
    ['Honest limits', 'Strict legacy gates stay red by design. Human speech acceptance still pending.'],
  ];
  rows.forEach(([h, b], i) => {
    const y = 252 + i * 58;
    tx(s, 48, y, 140, 28, h, 18, C.orange, true, { role: 'Panel heading' });
    tx(s, 200, y, 640, 40, b, 18, C.ink);
  });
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
    if (typeof e.target === 'number' && e.target >= 2) e.target += 1;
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
