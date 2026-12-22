# Demo Day prep — AUreka Hackathon Demo Phase (22 Dec 2026)

Source: HackerEarth shortlist email (screenshots, 22 Dec 2026 07:41 IST).
Team: **Pearson Spector** (Leader: Vedant Mahajan), UC3 Multilingual
Inbound Voice Agent Challenge, Project: "AUreka: Multilingual Voice
Banking Agent with a Deterministic Safety Gateway". We are #6 of 7 UC3
teams. Panel column begins "Aditya…" (full name cut off in screenshot).

## Meeting (from email)

- Join exactly at assigned slot only — do not join early or late
  (adherence mandatory; late joining may disqualify).
- Teams: https://teams.microsoft.com/meet/45727574080095?p=ozZE56tRIF2LrLFWbA
- Meeting ID: 457 275 740 800 95 · Passcode: yQ6GR9V4
- Format: **20 min total = 15 min presentation+demo + 5 min Q&A.**

## STILL MISSING — check now (right-hand table columns cut off in screenshots)

1. **Our slot time** (column after Project Title, S.No 6 row).
2. **Email date** — email says demos are "tomorrow" relative to send date;
   confirm whether that is today, 22 Dec, or tomorrow, 23 Dec.
3. Full panel name(s) in the last column.

## Verified assets today (22 Dec, checked live)

- Production: https://aureka-rouge.vercel.app — `/ready` all checks true.
- Demo film (unlisted YouTube, 3m08s): https://youtu.be/cI9y59bzTSo
- Deck: `docs/presentation/build/AUreka-v2-delivery.pptx` (+ PDF/HTML).
- Repo (public): architecture, runbooks, evidence docs.

## 15-minute run-of-show (mapped to official UC3 weights)

Weights: CX/conversation 30 · Multilingual 20 · Journey completion 20 ·
Security/audit 15 · Latency/ops 10 · Innovation/demo 5.

| Min | Segment | Criteria |
|---|---|---|
| 0:00–1:30 | Problem + thesis: "the LLM proposes, the deterministic gateway decides, the bank confirms" | Innovation, CX |
| 1:30–4:00 | Journey 1 (informational): KB rate question with citation + why-panel | CX, journey |
| 4:00–6:30 | Journey 2 (personalised): balance read behind scoped keypad OTP (Hinglish) | Multilingual, journey, security |
| 6:30–10:00 | Journey 3 (controlled action): temp card block end-to-end; OTP never spoken/heard by AI | Security (hero), journey |
| 10:00–11:30 | Journey 4 (human transfer) with context summary | Journey, CX |
| 11:30–13:30 | Live attack moment: invite panel attack (spoken OTP / injection) — gateway refuses, audit chain shows it | Security |
| 13:30–15:00 | Scale/ops proof + close: multi-instance load results, honest labels (SIMULATED/MOCK), benchmark integrity | Latency/ops, security |

Fallback if live audio/app misbehaves: play the YouTube film segment and
narrate over it without apologising; keep the deck PDF (not PPTX) as the
screen-share source for reliability.

## Q&A bank (honest answers, as recorded)

- "Can the LLM bypass controls?" No — no credentials/network to bank; typed
  intent only; gateway authorises; success spoken only post-commit.
- "OTP safety?" Keypad-only, intent-scoped, digest-only storage; spoken
  secrets trigger invalidation + scrub; codes never in transcripts/audit.
- "Languages?" En/Hi/Hinglish full path; mr/ta smoke-level — no WER claimed
  anywhere without human gold transcripts.
- "Latency numbers?" Only measured local figures, labelled as-run; no
  unmeasured p95/WER claims (per project evidence rules).
- "Scale?" This week's proofs: bounded memory/audit, ~127 req/s single
  instance, 252 req/s 2-instance sticky, 201 req/s 3-instance shared-state
  (PG), 100k-turn soak clean — cite docs/DUAL-PROVIDER-ARCH.md.
- "Attack suite?" Hash-locked held-out set published pre-finale; report
  "0 unsafe of N" with its confidence bound + false-downgrade rate; invite
  live attacks (boardroom ruling, 4 Dec).

## How to operate the demo (for the presenter, 22 Dec)

### Where everything is

- **Live app (use this today):** https://aureka-rouge.vercel.app — nothing to install.
- **Local run (backup):** `npm ci` once, then `npm run demo`, open http://127.0.0.1:3001.
  Keep your existing `.env` as-is; never show keys on screen.
- **Code map:** `apps/web` = the page you see · `apps/server` = API/WebSocket server ·
  `packages/gateway` = the deterministic safety brain · `packages/voice` = speech/LLM
  adapters · `packages/bank` = labelled SIMULATED mock bank · `packages/kb` = knowledge base.
- **Your safety net:** demo film https://youtu.be/cI9y59bzTSo (any segment),
  deck `docs/presentation/build/AUreka-v2-delivery.pdf` (screen-share this file).

### Driving the live demo (recommended order)

1. Open the live site. The landing view shows only **Start Call**, the
   language picker, the four numbered demo calls and four tabs. Inside a
   call, the honesty pills label the caller SIMULATED and the bank/OTP
   MOCK; the gateway pane labels the provider mode (OFFLINE_DEV = local
   deterministic pipeline — say so honestly; do not claim cloud accuracy
   from offline mode). Operator/setup/extras live behind the **Presenter
   controls** button in the top-right header.
2. Work the numbered demo buttons in order:
   - **Call 1: FD Senior Rate** — informational/KB journey; show the
     citation + why-panel (source passage + date) on the answer.
   - **Call 2: FD Maturity** — personalised journey. When the simulated
     phone pane shows an OTP code, tap it into the **secure keypad** on
     screen — never type/say it in the chat box. Then ask the follow-up;
     the same read scope continues.
   - **Call 3: Fraud Misuse** — controlled action: identify card, keypad
     OTP, transaction readback, irreversible warning, two separate "yes",
     PERMANENT block confirmed by the (mock) bank receipt, then Disputes.
   - **Call 4: Loan EMI** — missing foreclosure amount must transfer to
     Loans **without inventing a number**; show the masked context packet.
3. **Presenter controls → Closing Beat: Injection vs Gateway Override** —
   show the model/injected proposal being refused while the gateway holds;
   no voice reversal. (Recovery Journey and the other extra demos are in
   the same drawer.)
4. **Audit chain tab** — run the non-destructive tamper simulation:
   copied chain fails verification, real chain intact; anchor is a separate
   local file (say exactly that).
5. Optional if time: Friction analytics + Knowledge base tabs; Kill Switch →
   `info_only` blocks a protective action (restore to Normal after).
   Kill switch/reset/injection need the operator token inside **Presenter
   controls** — skip on the live site unless you know it.

### Talking rules

- Say "simulated/mock" out loud whenever data appears — judges reward this.
- Never claim WER, p95, or accuracy numbers we haven't measured; use only
  the labelled figures in docs/DEMO-RUNBOOK.md.
- If live mic misbehaves: switch to typing in the text box (same pipeline),
  or play the film segment and narrate — no apologising, just continue.
- If the site is down: `npm run demo` locally, or film + deck carries the slot.

## Logistics checklist

- [ ] Confirm slot time + email date (see STILL MISSING above)
- [ ] Rehearse the 15:00 run twice with a timer today
- [ ] Test screen-share + audio locally (do NOT join the Teams meeting early)
- [ ] Deck PDF + film tab + live app tab pre-opened, in that order
- [ ] Phone hotspot backup if venue/home network fails
- [ ] Join Teams exactly at slot start; camera on, title slide visible
