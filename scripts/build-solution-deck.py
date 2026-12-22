"""Build the solution-explained presenter PPTX (diagrams + screenshots).

Output: docs/presentation/judge/AUreka-Solution-Deck.pptx
Run: python scripts/build-solution-deck.py
"""
import pathlib
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / 'docs' / 'evidence' / 'judge-demo' / 'annotated'
DIAGS = ROOT / 'docs' / 'presentation' / 'judge' / 'diagrams'
OUT = ROOT / 'docs' / 'presentation' / 'judge' / 'AUreka-Solution-Deck.pptx'
OUT.parent.mkdir(parents=True, exist_ok=True)

MAROON = RGBColor(0x7B, 0x1E, 0x2B)
ORANGE = RGBColor(0xE8, 0x77, 0x22)
DARK = RGBColor(0x2B, 0x2B, 0x2B)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
LIGHT = RGBColor(0xF7, 0xF3, 0xEE)
PEACH = RGBColor(0xFF, 0xD9, 0xC2)

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
BLANK = prs.slide_layouts[6]


def rect(slide, x, y, w, h, fill):
    shape = slide.shapes.add_shape(1, Inches(x), Inches(y), Inches(w), Inches(h))
    shape.fill.solid(); shape.fill.fore_color.rgb = fill; shape.line.fill.background()
    return shape


def textbox(slide, x, y, w, h, text, size=16, bold=False, color=DARK, align=PP_ALIGN.LEFT):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame; tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = text; p.font.size = Pt(size); p.font.bold = bold; p.font.color.rgb = color; p.alignment = align
    return box


def bullets(slide, x, y, w, h, items, size=16):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame; tf.word_wrap = True
    for i, (lead, rest) in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.space_after = Pt(9)
        r0 = p.add_run(); r0.text = '• ' + lead; r0.font.size = Pt(size); r0.font.bold = True; r0.font.color.rgb = MAROON
        if rest:
            r1 = p.add_run(); r1.text = ' ' + rest; r1.font.size = Pt(size); r1.font.color.rgb = DARK
    return box


def notes(slide, text):
    slide.notes_slide.notes_text_frame.text = text


def header(slide, title, subtitle=''):
    rect(slide, 0, 0, 13.333, 1.05, MAROON)
    textbox(slide, 0.45, 0.14, 12.4, 0.55, title, size=27, bold=True, color=WHITE)
    if subtitle:
        textbox(slide, 0.48, 0.68, 12.4, 0.35, subtitle, size=13, color=PEACH)


def base_slide(title, subtitle):
    slide = prs.slides.add_slide(BLANK)
    rect(slide, 0, 0, 13.333, 7.5, LIGHT)
    header(slide, title, subtitle)
    return slide


def shot_slide(title, subtitle, items, images, notes_text):
    slide = base_slide(title, subtitle)
    bullets(slide, 0.45, 1.45, 4.6, 5.6, items, size=15)
    n = len(images)
    w = 7.9 if n == 1 else 3.85
    x0 = 5.3 if n == 1 else 5.2
    for i, name in enumerate(images):
        slide.shapes.add_picture(str(SHOTS / name), Inches(x0 + i * (w + 0.15)), Inches(1.35), width=Inches(w))
    notes(slide, notes_text)
    return slide


def diagram_slide(title, subtitle, image_name, caption, notes_text):
    slide = base_slide(title, subtitle)
    # Diagrams render at 1800x1020: fit within 5.5in height, center horizontally.
    w = 5.5 * 1800 / 1020
    slide.shapes.add_picture(str(DIAGS / image_name), Inches((13.333 - w) / 2), Inches(1.2), width=Inches(w))
    textbox(slide, 0.55, 6.85, 12.23, 0.5, caption, size=16, bold=True, color=MAROON, align=PP_ALIGN.CENTER)
    notes(slide, notes_text)
    return slide


# 1 Title
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, MAROON)
textbox(s, 0.7, 1.4, 12, 1.2, 'AUreka, explained', size=60, bold=True, color=WHITE)
textbox(s, 0.72, 2.7, 12, 0.7, 'What the solution is, why it is different, and how it works inside', size=25, color=PEACH)
textbox(s, 0.72, 4.1, 12, 0.5, 'AUreka Hackathon by AU Small Finance Bank  ·  UC3 Multilingual Inbound Voice Agent', size=16, color=WHITE)
textbox(s, 0.72, 5.1, 12, 0.5, 'Team Pearson Spector  ·  Vedant Mahajan  ·  Demo Phase', size=16, bold=True, color=ORANGE)
notes(s, 'Open with the promise: in eighteen minutes you will see the problem, the solution on one diagram, why existing approaches are not enough for banking, the live journeys, and the engineering that makes it safe and scalable. Everything labelled simulated is demo data; every safety rule shown is real code.')

# 2 Problem
s = base_slide('The problem: voice is easy, banking is unforgiving', 'Why a normal chatbot is dangerous on a banking call')
bullets(s, 0.5, 1.5, 12.3, 5.6, [
    ('Customers call, they do not tap:', 'often in Hinglish, often stressed, often on a bad line.'),
    ('A chatty AI can invent:', 'a rate, a charge, a fake "done". In banking invented words move real money.'),
    ('A chatty AI can be manipulated:', 'one clever sentence must never unlock a block or a balance.'),
    ('Secrets leak through speech:', 'a spoken OTP has already reached the recogniser. Design must assume it.'),
    ('The brief in one line:', 'natural conversation outside, vault discipline inside.'),
], size=18)
notes(s, 'Tell the 2 a.m. lost-card story in thirty seconds. Then say the design brief: convenience of conversation, impossibility of unauthorised action.')

# 3 Architecture diagram
diagram_slide(
    'The solution on one page',
    'Who may do what: follow the red trust boundary',
    'solution-architecture.png',
    'The model suggests (grey). Code decides (red). The bank confirms. Speech only from verified results.',
    'Walk left to right in twenty seconds: customer, browser, server, speech-to-text, scrubber, model, gateway, bank and knowledge base, speech out. Then land on the red line: everything right of the gateway is trusted code; everything left is untrusted input. The same diagram is in the repo as an editable Excalidraw file.',
)

# 4 One rule
s = base_slide('The one rule', 'Three actors, strictly separated jobs')
for i, (t, d) in enumerate([
    ('1. LLM PROPOSES', 'Understands language and suggests an intent. No credentials, no bank network path. Treated as untrusted input.'),
    ('2. GATEWAY DECIDES', 'Fixed rules: caller match, scoped keypad OTP, ownership, confirmations, idempotency, reason codes. Can refuse anyone.'),
    ('3. BANK CONFIRMS', 'Only a committed bank result may be spoken as done. No confirmation, no success sentence. Ever.'),
]):
    x = 0.5 + i * 4.28
    rect(s, x, 1.7, 3.95, 3.4, WHITE)
    textbox(s, x + 0.25, 1.95, 3.45, 0.55, t, size=21, bold=True, color=MAROON)
    textbox(s, x + 0.25, 2.6, 3.45, 2.3, d, size=16, color=DARK)
textbox(s, 0.5, 5.5, 12.3, 0.8, 'A model misclassifying a word is a semantic risk we manage. A model bypassing the gateway is impossible by construction.', size=18, bold=True, color=MAROON, align=PP_ALIGN.CENTER)
notes(s, 'Stress deterministic: same rules every time, independent of prompt wording. The model is an adviser with a microphone, never a keyholder.')

# 5 Fraud flow diagram
diagram_slide(
    'How handling works: the fraud journey',
    'Every arrow is a check. Nothing executes on a suggestion alone.',
    'fraud-journey-flow.png',
    'Verify, read back, preview, warn, confirm twice, commit, verify, transfer. Safety rails underneath every step.',
    'Walk the seven steps slowly. The three rails at the bottom are the pitch: OTP never spoken, no commit no claim, never stranded. If the panel asks where the AI decides, point at the arrows: it does not. It proposes at step zero only.',
)

# 6 Differentiation
diagram_slide(
    'Why this is different from what exists',
    'Prompt-only bots trust the model. IVR trusts buttons. AUreka trusts neither.',
    'differentiation.png',
    'Natural conversation outside, vault discipline inside.',
    'Be fair to alternatives: prompt-only bots are fast to build and fine for FAQs; IVR is cheap and safe but abandons Hinglish callers. AUreka occupies the missing middle for regulated actions: conversation with enforceable boundaries and evidence.',
)

# 7 Screen tour
shot_slide(
    'Meet the screen',
    'Honesty first: badges, panels, and where the proof lives',
    [
        ('Left: caller phone:', 'transcript always labelled scrubbed or verified speech.'),
        ('Secure keypad:', 'digits go straight to the gateway. Mic mutes automatically.'),
        ('Right: policy panel:', 'proposal, rule and bank result per turn.'),
        ('Scenario buttons:', 'the four journeys, driven live in this demo.'),
    ],
    ['00-landing.png'],
    'Say the labels aloud: simulated bank, mock SMS. Point at the green verified-speech bubbles: only gateway-approved text is ever spoken.',
)

# 8 Journeys 1-2
shot_slide(
    'Journeys 1 and 2: cited answers, scoped proof',
    'Information with receipts, then personal data behind a keypad code',
    [
        ('Citation first:', 'source and date before the number (shot 01).'),
        ('Keypad only:', 'code bypasses speech and model entirely (shot 02).'),
        ('Scope reuse:', 'one code covers the natural follow-up, nothing more (shot 03).'),
    ],
    ['01-call1-kb-citation.png', '02-call2-otp-keypad.png'],
    'Narrate shot by shot. Emphasise: the answer carries its evidence, and the verification is a scoped ticket for one ride, not a master key.',
)

# 9 Journeys 3-4
shot_slide(
    'Journeys 3 and 4: power, then restraint',
    'Permanent block with receipt; transfer instead of invention',
    [
        ('Preview before power:', 'customer hears exactly what will happen (shot 04).'),
        ('Bank-confirmed block:', 'PERM_BLOCKED plus verified match (shot 05).'),
        ('Honest transfer:', 'unknown charge means Loans desk, never a guess (shot 07).'),
    ],
    ['05-call3-perm-blocked.png', '07-call4-loan-handoff.png'],
    'Slow down here. This is the money slide: preview, warn, confirm twice, commit, verify, speak. Then the loan journey proves the opposite virtue: refusing to invent.',
)

# 10 Injection + audit
shot_slide(
    'Attack it live, then audit it',
    'Dropped drafts and tamper-evident evidence',
    [
        ('Injection dropped:', 'model draft never spoken, bank confirmed NO (shot 08).'),
        ('Tamper detected:', 'copied chain fails at the exact sequence (shot 09).'),
        ('Honest limit:', 'anchor is a separate local signed file, not an independent timestamp service.'),
    ],
    ['08-closing-injection.png', '09-audit-tamper.png'],
    'Invite the panel to improvise an attack now. Then show the tamper simulation: copied chain fails, live chain intact. State the anchor limit plainly.',
)

# 11 Technical architecture
s = base_slide('Technical implementation', 'Ports and adapters: swap parts without touching the rules')
bullets(s, 0.5, 1.4, 12.3, 5.8, [
    ('Hear:', 'Sarvam Saaras streaming/batch, ElevenLabs Scribe, or offline browser ASR behind one port; listen-arm gate rejects audio before ASR when disarmed.'),
    ('Scrub:', 'deterministic secret scrubber before LLM, logs, or TTS. Spoken secrets invalidate live codes (Rule 4).'),
    ('Decide:', 'gateway rules in TypeScript: caller match, digest-only scoped OTPs, holder binding, dual confirmation, idempotent execution, terminal permanent block, app-only reversals.'),
    ('Act:', 'mock bank and KB behind adapter ports (SQLite or Postgres). KB answers only from approved passages with citations; conflicts clarify or transfer.'),
    ('Stores:', 'Postgres-backed sessions (lease locks), bank, KB and audit; SQLite equivalents for local dev. Audit: hash chain + HMAC anchors, batched WAL commits.'),
], size=15)
notes(s, 'One breath per row. The sentence to land: every external system sits behind a port, so providers and databases swap without touching gateway rules. That is also why the demo runs identically offline-deterministic or with cloud speech.')

# 12 Provider strategy + cost
s = base_slide('Provider strategy and credit efficiency', 'Sarvam and ElevenLabs together, budgets enforced in code')
bullets(s, 0.5, 1.5, 12.3, 5.6, [
    ('Per-role routing:', 'STT and TTS resolve independently. Hindi prefers Sarvam, English prefers ElevenLabs, failures fall through to the other vendor.'),
    ('Hard budgets:', 'persistent local ledger per service: call and unit ceilings, pacing, circuit breaking. No runaway spend by design.'),
    ('TTS cache:', 'repeated lines are synthesized once (live proof: 1755 ms paid, then 14 ms replay, identical audio).'),
    ('Context budget:', 'LLM history capped at 12 lines / 4000 chars, disclosure head and recent tail preserved.'),
    ('Telemetry:', 'npm run usage:efficiency reports spend vs caps, cache hit rate and recommendations.'),
], size=16)
notes(s, 'Give the cache number as measured, labelled as-run. Emphasise budgets are enforced before calls, not reconciled after surprise bills.')

# 13 Scale proof
s = base_slide('Scale proof, measured not asserted', '21 December 2026 runs, local hardware')
bullets(s, 0.5, 1.5, 12.3, 5.6, [
    ('Audit writes:', '244/sec to 14,089/sec after WAL, batched commits and cached anchors.'),
    ('Single instance:', '127 requests/sec HTTP load after profile-driven fixes (directory rebuild was 45 percent of turn CPU).'),
    ('Multi-instance:', '252 req/s with 2 sticky instances; 201 req/s with 3 affinity-free instances on Postgres.'),
    ('Sustained soak:', '100,000 of 100,000 turns, zero errors, 18.4 minutes, all audit chains verify.'),
    ('Known ceiling:', 'single-writer audit serialization and session leases bound p95 tail; sharding is the documented next step.'),
], size=16)
notes(s, 'Keep numbers exactly as measured and say local runs. If asked for production p95 or WER, say they are not established yet and need AU recordings with human gold transcripts.')

# 14 Security invariants
s = base_slide('Security by construction', 'Rules judges can test, not promises they must trust')
bullets(s, 0.5, 1.45, 12.3, 5.7, [
    ('Rule 4 first:', 'OTPs are never spoken, heard by the AI, or visible to the model. Keypad digits go straight to the gateway.'),
    ('Scoped authority:', 'a code for one read cannot authorise a block. Permanent block is terminal. Reversals finish only in app or branch.'),
    ('No stranded callers:', 'a block that cannot complete becomes a priority hotlist transfer.'),
    ('AI can only lose permissions:', 'risk signals downgrade actions; nothing the model says grants new authority.'),
    ('Evidence:', 'hash-locked held-out attack sets, published hash, honest confidence bounds, false-downgrade rate reported alongside.'),
], size=16)
notes(s, 'Invite live attacks. State the statistical honesty rule: never claim unbreakable; report zero unsafe of N with its bound and the genuine-caller downgrade rate.')

# 15 Limits + roadmap
s = base_slide('Honest limits and the road ahead', 'What this prototype does not claim')
bullets(s, 0.5, 1.5, 12.3, 5.6, [
    ('Simulated by design:', 'mock bank, mock SMS, mock human queue. The ports are real; the counterparties are not yet.'),
    ('Telephony next:', 'PSTN number via Sarvam Voice Agents or Exotel path, behind the same gateway.'),
    ('Language honesty:', 'English/Hindi/Hinglish full path; Marathi/Tamil smoke-level; no WER claim without human gold transcripts.'),
    ('Evaluation honesty:', 'retained strict-gate failures stay on record. Fixes after a gate need a fresh locked set before any claim.'),
    ('Production path:', 'Postgres operations, shared session store already proven, anchor service hardening, judge-chosen live attacks at the finale.'),
], size=16)
notes(s, 'Say the limits before the panel finds them. Credibility is the strategy: every number in this deck is labelled target, estimate, or as-run.')

# 16 Close
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, MAROON)
textbox(s, 0.7, 1.6, 12, 1.1, 'AUreka talks like a banker.', size=40, bold=True, color=WHITE)
textbox(s, 0.72, 2.8, 12, 0.8, 'And acts like a vault.', size=40, bold=True, color=ORANGE)
textbox(s, 0.72, 4.3, 12, 0.6, 'Natural conversation outside. Enforceable rules inside. Evidence for every decision.', size=19, color=WHITE)
textbox(s, 0.72, 5.4, 12, 0.5, 'Pearson Spector  ·  Vedant Mahajan  ·  Now your hardest questions', size=16, color=PEACH)
notes(s, 'Close short, then stop talking. Offer the app, the film, the repo and a live attack. In Q and A, answer only with labelled measured figures.')

prs.save(str(OUT))
print(f'saved {OUT} slides={len(prs.slides)}')
