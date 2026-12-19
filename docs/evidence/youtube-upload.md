# YouTube upload package (ready to paste)

Upload file: `docs/final/AUreka-demo-final.mp4` (188.6 s, 1080p)
Visibility: **Unlisted** — uploaded 19 Dec 2026: https://youtu.be/cI9y59bzTSo
Thumbnail suggestion: `docs/presentation/assets/film-frame-final.png` (secure keypad frame) or a frame at 0:48

## Title

AUreka: Multilingual Voice Banking Agent with a Deterministic Safety Gateway | AU Bank Hackathon UC3

## Description

What if you change your mind just before your bank blocks your card?

AUreka is a multilingual inbound voice banking agent built for the AU Small Finance Bank Hackathon (Use Case 3). One rule governs the whole system: the LLM proposes, a deterministic policy gateway decides, and the simulated bank confirms. Speech may only claim success after a committed bank result. No model output, however confident, can move money, block a card, or reveal a balance on its own.

THE DEMO
A caller reports a card payment she never made. AUreka previews a permanent block, she changes her mind mid-conversation, and the gateway cancels the pending permanent request, nothing has changed at the bank. A fresh scoped verification code then protects a temporary block instead. She confirms, the bank commits, and an independent re-read verifies the recorded status. The same film also shows a senior citizen FD rate question answered only from approved terms, a personalised deposit maturity read after verification, and a loan foreclosure question handed to a human with a masked packet because the approved data does not contain the fee. The fee stays honestly open.

HOW IT WORKS
- Voice model: understands the request and proposes one typed intent with slots. It has no bank credentials and no network path to the bank.
- Policy gateway: checks caller identity, resource ownership, purpose and confirmation in ordinary TypeScript code. It can refuse, clarify, stage a scoped OTP, execute, or transfer. The model cannot bypass it.
- Mock bank: returns verified results only. Timeouts and uncertainty are reconciled by status checks, never narrated as success.
- Audit: every interaction joins a hash-chained record with an external anchor, so a reviewer can trace each decision back to the request.

SECURITY, IN PLAIN WORDS
Verification codes are entered on the secure keypad only. They are never spoken, heard by the AI, shown on screen, or written to logs. If a caller speaks a code aloud, the system refuses it, scrubs it, cancels it, and asks for keypad entry. Each code is scoped to one purpose: a balance-read code cannot authorise a card block. Card numbers are masked everywhere, last-4 digits are only a selector, and a permanent block is terminal. Reversals start on voice and complete only in the app or at a branch, never by voice alone.

LANGUAGES
English, Hindi and Hinglish conversations, including mid-sentence corrections ("actually, the other account"), pronoun follow-ups that only resolve inside a verified scope, and clarification instead of guessing when the account or card is ambiguous. Indicative amounts use Indian number formatting. Simple-language mode shortens sentences and slows speech where the provider supports it, and a trusted-person handoff is available with consent.

EVIDENCE (as run, dated in the repo)
- Fresh hash-locked held-out set v76: 12 of 12 passed on first run (17 Dec 2026), including enumeration-transfer cases with handoff assertions
- 259-test workspace suite on master, plus provider contract tests against local mock servers
- Independent film review: 9.3/10, zero P1/P2 findings (Cycle 40)
- Live Sarvam journey completed 18 Dec 2026 on the application branch: Saaras v4 codemix STT, sarvam-105b proposal, gateway scoped OTP, Bulbul TTS replies (synthetic voice loopback, no accuracy claim)
- Strict legacy regression gates remain red by design and are disclosed, not hidden. No latency or speech-accuracy claim is made from this film.

TRY IT
Live demo: https://aureka-rouge.vercel.app
Code: https://github.com/Vedant817/aureka
Deck: https://github.com/Vedant817/aureka/blob/master/docs/final/AUreka-submission-deck.pptx

Chapters:
0:00 The correction that starts the film
0:18 Senior citizen FD rates, answered from approved terms
0:42 Her own deposit maturity (personalised, after verification)
1:06 Card misuse report and controlled block
1:30 The bank commits, the gateway verifies
1:56 Loan balance and remaining instalments
2:21 Masked handoff to the loans team
2:46 Synthetic speech trial results, honestly labelled
3:04 Closing: only the temporary block went through

HONESTY NOTES
Bank, customers, OTP SMS and department queues are SIMULATED/MOCK. Footage is the real prototype driven with typed input and Edge narration over earlier cloud captures. Human-speaker acceptance, real telephony, and live latency measurement are still pending and are labelled as such in the repository. Rates mentioned are from the supplied public slab and are illustrative, not a quote.

Built by Vedant Mahajan for the AU Bank Hackathon, Use Case 3: Multilingual Inbound Voice Agent.

#AUreka #AUBank #Hackathon #UC3 #VoiceAI #AISafety #Hindi #Hinglish #BankingAI

## Tags

AUreka, AU Small Finance Bank, Hackathon, UC3, voice agent, multilingual, Hindi, Hinglish, banking AI, AI safety, deterministic gateway

## Upload checklist (2 minutes, manual)

1. Upload `AUreka-demo-final.mp4`, paste title and description above.
2. Set audience to “No, not made for kids” if asked.
3. Visibility: **Unlisted** (not Public until you choose). Publish.
4. Copy the watch link and replace the placeholder links in the repo docs if you want the repo to point at the video.
