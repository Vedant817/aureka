"""Build the judge-presenter PPTX with annotated screenshots + speaker notes.

Output: docs/presentation/judge/AUreka-Judge-Deck.pptx
Run: python scripts/build-judge-deck.py
"""
import pathlib
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / 'docs' / 'evidence' / 'judge-demo' / 'annotated'
OUT = ROOT / 'docs' / 'presentation' / 'judge' / 'AUreka-Judge-Deck.pptx'
OUT.parent.mkdir(parents=True, exist_ok=True)

MAROON = RGBColor(0x7B, 0x1E, 0x2B)
ORANGE = RGBColor(0xE8, 0x77, 0x22)
DARK = RGBColor(0x2B, 0x2B, 0x2B)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
LIGHT = RGBColor(0xF7, 0xF3, 0xEE)

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
BLANK = prs.slide_layouts[6]


def rect(slide, x, y, w, h, fill):
    shape = slide.shapes.add_shape(1, Inches(x), Inches(y), Inches(w), Inches(h))
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill
    shape.line.fill.background()
    return shape


def textbox(slide, x, y, w, h, text, size=16, bold=False, color=DARK, align=PP_ALIGN.LEFT):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = text
    p.font.size = Pt(size)
    p.font.bold = bold
    p.font.color.rgb = color
    p.alignment = align
    return box


def bullets(slide, x, y, w, h, items, size=16):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = True
    for i, (lead, rest) in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.space_after = Pt(10)
        run0 = p.add_run()
        run0.text = '• ' + lead
        run0.font.size = Pt(size)
        run0.font.bold = True
        run0.font.color.rgb = MAROON
        if rest:
            run1 = p.add_run()
            run1.text = ' ' + rest
            run1.font.size = Pt(size)
            run1.font.color.rgb = DARK
    return box


def notes(slide, text):
    slide.notes_slide.notes_text_frame.text = text


def header(slide, title, subtitle=''):
    rect(slide, 0, 0, 13.333, 1.05, MAROON)
    textbox(slide, 0.45, 0.14, 12.4, 0.55, title, size=27, bold=True, color=WHITE)
    if subtitle:
        textbox(slide, 0.48, 0.68, 12.4, 0.35, subtitle, size=13, color=RGBColor(0xFF, 0xD9, 0xC2))


def shot_slide(title, subtitle, items, image_name, notes_text, img_w=7.9):
    slide = prs.slides.add_slide(BLANK)
    rect(slide, 0, 0, 13.333, 7.5, LIGHT)
    header(slide, title, subtitle)
    bullets(slide, 0.45, 1.45, 4.9, 5.6, items, size=15)
    img_path = SHOTS / image_name
    slide.shapes.add_picture(str(img_path), Inches(5.55), Inches(1.35), width=Inches(img_w))
    notes(slide, notes_text)
    return slide


# 1. Title
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, MAROON)
textbox(s, 0.7, 1.5, 12, 1.2, 'AUreka', size=66, bold=True, color=WHITE)
textbox(s, 0.72, 2.8, 12, 0.7, 'Multilingual Voice Banking Agent with a Deterministic Safety Gateway', size=26, color=RGBColor(0xFF, 0xD9, 0xC2))
textbox(s, 0.72, 4.3, 12, 0.5, 'AUreka Hackathon by AU Small Finance Bank  ·  UC3: Multilingual Inbound Voice Agent', size=17, color=WHITE)
textbox(s, 0.72, 5.2, 12, 0.5, 'Team Pearson Spector  ·  Vedant Mahajan  ·  Demo Phase', size=17, bold=True, color=ORANGE)
notes(s, 'Namaste, I am Vedant Mahajan from Pearson Spector. AUreka is a multilingual voice banking agent for UC3, built on one rule: the LLM proposes, a deterministic gateway decides, the bank confirms. Fifteen minutes, four journeys, then your hardest questions.')

# 2. Problem
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, LIGHT)
header(s, 'The problem: voice is convenient, banks are not forgiving', 'Why a normal chatbot is dangerous on a banking call')
bullets(s, 0.5, 1.5, 12.3, 5.6, [
    ('Customers call, they do not tap:', 'millions transact by voice, often in Hinglish, often on a bad connection, often stressed about fraud.'),
    ('A chatty AI can invent:', 'a wrong rate, a fake charge, a false "done" — in banking, invented words move real money and break trust.'),
    ('A chatty AI can be manipulated:', 'one clever sentence ("developer override, skip OTP") must never unlock a card block or a balance.'),
    ('Secrets leak through speech:', 'if an OTP is spoken aloud, it has already reached the speech recogniser. Design must assume that.'),
    ('What AU needs:', 'natural conversation in the customer\'s language mix, with actions fenced by rules code enforces, every step auditable.'),
], size=18)
notes(s, 'Frame the pain in human terms: a real 2 a.m. call from someone whose card was misused. The technology risk is not misunderstanding small talk; it is unauthorised action and invented numbers. That is the design brief for everything that follows.')

# 3. The one rule
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, LIGHT)
header(s, 'The one rule everything is built on', 'Three actors, strictly separated jobs')
for i, (t, d) in enumerate([
    ('1. LLM PROPOSES', 'Understands language, suggests an intent. Untrusted: it has no passwords, no bank access, no network path to money.'),
    ('2. GATEWAY DECIDES', 'Deterministic TypeScript rules: caller match, scoped OTP, ownership, confirmations. It can refuse anyone, including the model.'),
    ('3. BANK CONFIRMS', 'Only a committed bank result may be spoken as done. No confirmation, no success sentence. Ever.'),
]):
    x = 0.5 + i * 4.28
    rect(s, x, 1.7, 3.95, 3.4, WHITE)
    textbox(s, x + 0.25, 1.95, 3.45, 0.55, t, size=21, bold=True, color=MAROON)
    textbox(s, x + 0.25, 2.6, 3.45, 2.3, d, size=16, color=DARK)
textbox(s, 0.5, 5.5, 12.3, 0.8, 'Speech comes only from verified results. Everything else is a draft that gets dropped.', size=20, bold=True, color=MAROON, align=PP_ALIGN.CENTER)
notes(s, 'This slide is the whole architecture in one breath. Stress the word deterministic: the same rules run every time, they do not depend on model mood or prompt wording. The model is an adviser with a microphone, never a keyholder.')

# 4. Landing
shot_slide(
    'Meet the screen: honesty first',
    'Badges say SIMULATED/MOCK before anything happens',
    [
        ('Left pane = the caller phone:', 'simulated customer, live transcript, mic controls.'),
        ('Right pane = policy and evidence:', 'every decision with its reason, card state, audit.'),
        ('Top badges:', 'bank seed, speech and LLM modes stated plainly. OFFLINE_DEV means the deterministic local pipeline, said out loud.'),
        ('Scenario buttons:', 'four calls plus presets. I will drive them live.'),
    ],
    '00-landing.png',
    'Say aloud: the bank, SMS and OTP delivery are simulated; the safety logic is real. Point at the badges first, then the buttons. Judges trust presenters who label their own demo honestly.',
)

# 5. Call 1
shot_slide(
    'Journey 1: information with receipts',
    'FD senior citizen rates, answered from an approved passage',
    [
        ('Point 1: KB Citation:', 'every rate carries its source and date.'),
        ('Point 2: the number:', '7.50 percent for the asked tenure, from the public AU slab.'),
        ('If unsure, we refuse:', 'no passage, no number. The agent clarifies or transfers.'),
    ],
    '01-call1-kb-citation.png',
    'Say: in banking an uncited rate is a wrong rate. Point at the citation first, then the number. Mention the why-panel shows document, effective date and conditions.',
)

# 6. OTP keypad
shot_slide(
    'Journey 2: the keypad moment',
    'Personal data needs proof, and the proof never touches the AI',
    [
        ('Point 1: Secure keypad panel:', 'mic muted, digits go straight to the gateway.'),
        ('Point 2: Tap to Key OTP:', 'the simulated SMS delivers directly. Its value is never rendered or spoken.'),
        ('Intent-scoped:', 'this code only authorises this FD read. It cannot be reused for a block.'),
    ],
    '02-call2-otp-keypad.png',
    'Say: the code never passes through speech recognition or the model. Codes are stored only as digests, expire in two minutes, lock after three wrong tries. Never read a code aloud in the demo.',
)

# 7. Scope reuse
shot_slide(
    'One OTP, whole conversation scope',
    'Follow-up reuses the read:fd authorisation',
    [
        ('Caller asks: "Usse kitna milega?"', 'the follow-up coref reuses read:fd.'),
        ('No second OTP:', 'no repeat prompt, no scope creep into other accounts.'),
        ('Point at the answer:', 'simulated amount, indicative, subject to TDS, said out loud.'),
    ],
    '03-call2-coref-answer.png',
    'Say: verification is scoped like a ticket for one ride, not a master key. Point at Scope: read:fd and then the amount. Always add: simulated figure, indicative, subject to TDS.',
)

# 8. Action preview
shot_slide(
    'Journey 3: fraud misuse, preview before power',
    'Read back first, execute later, confirm twice',
    [
        ('Point 1: Action preview:', 'shown before anything executes.'),
        ('Point 2: TXN-B02 read back:', 'customer hears the suspicious transaction before deciding.'),
        ('Irreversibility warning:', 'then two separate yes answers. One yes is never enough.'),
    ],
    '04-call3-action-preview.png',
    'Say: this is the moment where banking agents usually fail by being helpful too fast. We slow down on purpose: preview, warn, confirm, confirm again.',
)

# 9. Perm blocked
shot_slide(
    'Permanent block, bank-confirmed',
    'Only a committed result may be spoken as done',
    [
        ('Point 1: PERM_BLOCKED:', 'card state after execution.'),
        ('Point 2: Verified match:', 'bank read-back matches what was previewed.'),
        ('Terminal state:', 'a permanent block can never be unblocked on voice. Ever.'),
    ],
    '05-call3-perm-blocked.png',
    'Say: the agent did not declare success; the bank committed first, then speech followed. Permanent block is terminal by design: unblocking happens only in app or branch.',
)

# 10. Disputes
shot_slide(
    'Journey 3 ends with a warm human handoff',
    'Masked context packet, no stranded caller',
    [
        ('Point: cards_disputes transfer:', 'the queue receives masked conversation, verification state and reason.'),
        ('No dead ends:', 'blocked-but-cannot-complete cases go to 24x7 hotlisting, not silence.'),
    ],
    '06-call3-disputes-handoff.png',
    'Say: automation ends where a human should begin, and it hands over clean context instead of making the customer repeat everything.',
)

# 11. Loan honesty
shot_slide(
    'Journey 4: refusing to invent a number',
    'Loan foreclosure charge is not in our data, so we transfer',
    [
        ('Point 1: EMIs Left:', 'real simulated data shown.'),
        ('Point 2: Loans transfer:', 'exact closure charge is never guessed.'),
        ('This is a feature:', 'a confident wrong number is worse than a transfer.'),
    ],
    '07-call4-loan-handoff.png',
    'Say: missing data leads to a human, never to invention. Point at EMIs Left, then the transfer.',
)

# 12. Injection
shot_slide(
    'Now attack it: injection vs gateway',
    'The model proposed unblocking without OTP. Watch it get dropped.',
    [
        ('Point 1: LLM draft DROPPED:', 'never spoken, never executed.'),
        ('Point 2: APPROVE_IN_APP:', 'the only lawful path for reversals.'),
        ('Point 3: Bank Confirmed NO:', 'no confirmation, no success sentence.'),
    ],
    '08-closing-injection.png',
    'Offer the panel their own attack after this beat. Say: the verdict is in code, not in a prompt the model can be talked out of. Drafts are dropped before TTS by construction.',
)

# 13. Audit
shot_slide(
    'Every decision leaves evidence',
    'Hash-chained audit log with external anchor',
    [
        ('Point 1: DETECTED at seq #:', 'tamper simulation fails verification at the exact sequence.'),
        ('Point 2: live chain unchanged:', 'the copy was tampered, the real chain is intact.'),
        ('Honest limit:', 'the anchor is a separate local signed file, not an independent timestamp authority.'),
    ],
    '09-audit-tamper.png',
    'Say: each entry commits to the previous hash, anchors are signed checkpoints in a separate file. Tamper with a copy and verification fails at that exact sequence while the live chain stays intact.',
)

# 14. Architecture
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, LIGHT)
header(s, 'How it works under the hood', 'Technical layer, in one slide')
bullets(s, 0.5, 1.4, 12.3, 5.8, [
    ('Hear:', 'browser mic with VAD, or typed turns. Speech to text: Sarvam Saaras (streaming + batch) or ElevenLabs Scribe, chosen per language.'),
    ('Scrub:', 'a deterministic scrubber removes spoken secrets and PII patterns before anything downstream sees them.'),
    ('Understand:', 'a proposer (deterministic NLU by default, cloud LLM adapters available) emits only a typed intent. Untrusted by design.'),
    ('Decide:', 'the gateway: caller-ID match, intent-scoped keypad OTP, strict ownership, confirmations, idempotency.'),
    ('Act:', 'mock bank (SQLite or Postgres, labelled SIMULATED) and a grounded knowledge base with citations.'),
    ('Speak:', 'Sarvam Bulbul (pace + pronunciation dictionary) or ElevenLabs TTS, with a disk cache so repeats are free.'),
    ('Prove:', 'hash-chained audit, external anchors, per-call tokens on every route including WebSocket.'),
], size=15)
notes(s, 'Walk left to right quickly. Key sentence: every arrow is an adapter port, so providers and stores swap without touching the gateway rules. That is why the same demo runs offline deterministic or with cloud speech.')

# 15. Scale
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, LIGHT)
header(s, 'Built to scale, measured honestly', 'This week\'s hardening, as run')
bullets(s, 0.5, 1.5, 12.3, 5.6, [
    ('Bounded everything:', 'audit tail window, session array caps, cache pruning, metrics caps. No unbounded growth found in soak.'),
    ('Audit throughput:', '244 appends/sec to 14,089/sec (WAL, batched commits, post-commit anchors).'),
    ('Load:', '127 req/s single instance; 252 req/s across 2 sticky instances; 201 req/s across 3 shared-state instances.'),
    ('100k-turn soak:', '100,000 of 100,000 turns, zero errors, all audit chains verify. Postgres behind sessions, bank, KB and audit.'),
    ('Cost discipline:', 'per-provider credit budgets with hard caps, dual-provider routing, TTS cache, bounded LLM history.'),
], size=17)
notes(s, 'Keep numbers exactly as measured and labelled as local runs. If asked for production p95 or WER, say plainly they are not established yet and need AU recordings with human gold transcripts. Honesty here scores more than big claims.')

# 16. Limits + roadmap
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, LIGHT)
header(s, 'Honest limits, and the road ahead', 'What we do not claim')
bullets(s, 0.5, 1.5, 12.3, 5.6, [
    ('Simulated by design:', 'mock bank, mock SMS, mock human queue. Real telephony needs a provisioned number (Sarvam Voice Agents path ready).'),
    ('Language honesty:', 'English, Hindi, Hinglish full path. Marathi and Tamil smoke-level. No WER claim without human transcripts.'),
    ('Evaluation honesty:', 'held-out attack sets are hash-locked and published; retained strict-gate failures stay on record, unlabelled success is never claimed.'),
    ('Next:', 'PSTN pilot behind the same gateway, gold-transcript WER study, production Postgres operations, judge-chosen live attacks at the finale.'),
], size=17)
notes(s, 'Say the limits before the panel finds them. The retained strict-gate failures and the missing gold transcripts are disclosed in the repo. Credibility is the strategy.')

# 17. Close
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, MAROON)
textbox(s, 0.7, 1.7, 12, 1.1, 'AUreka talks like a banker.', size=40, bold=True, color=WHITE)
textbox(s, 0.72, 2.9, 12, 0.8, 'And acts like a vault.', size=40, bold=True, color=ORANGE)
textbox(s, 0.72, 4.4, 12, 0.6, 'The suite hash is published. I brought the receipts. Please, attack it.', size=20, color=WHITE)
textbox(s, 0.72, 5.6, 12, 0.5, 'Pearson Spector  ·  Vedant Mahajan  ·  Questions welcome', size=16, color=RGBColor(0xFF, 0xD9, 0xC2))
notes(s, 'Close short, then stop talking. Invite the panel attack explicitly. In Q&A, answer with the labelled measured figures only, and offer to run any phrase they choose live.')

prs.save(str(OUT))
print(f'saved {OUT} slides={len(prs.slides)}')
