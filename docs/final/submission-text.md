# AUreka UC3: submission text (paste-ready)

*Use case: UC3, Multilingual Inbound Voice Agent. Entrant: Vedant Mahajan. Prepared 4 Dec 2026 (IST). Before pasting, check the HackerEarth field limits. Update the "Evidence so far" paragraph if held-out v3 or the latency gate has run by then.*

---

## Title
**AUreka Voice: a multilingual voice agent where the AI proposes and the bank decides**

## One-line pitch
Call in English, Hindi or Hinglish. You get a grounded answer, a safe card action or the right human, and the AI never holds the keys.

## Short abstract (about 110 words)
This is a multilingual inbound voice agent for AU Small Finance Bank. Callers can speak English, Hindi or Hinglish. The agent answers product questions only from AU's knowledge base. After verifying the caller, it reads their own account and card details from a simulated bank, blocks cards, switches channels off, and hands over to the right team with context.

The AI never acts on its own. It proposes typed intents, and a deterministic, bank-owned TypeScript gateway makes every decision. The gateway enforces a caller-ID match plus a keypad-only OTP scoped to the intent, which the AI never sees. It also enforces explicit confirmation, ownership checks and a hash-chained audit trail.

The claims are backed by a reproducible 8 kHz benchmark and held-out attack sets locked by hash.

## Full description (about 700 words)

**Problem.** Callers face rigid IVR menus, repeated verification and transfers, and it is worse when they speak mixed or regional language. AU's voice bots already handle about a quarter of inbound calls (AU Q3 FY26 investor deck). The calls that still reach people are the hard ones. They need verified identity, a correct personal answer or a card action, and a clean handoff, and these are also the calls where a wrong action is most expensive.

**Solution.** Callers speak naturally in English, Hindi or Hinglish. They can interrupt, correct themselves mid-sentence or switch language. The agent:

- answers product, rate and eligibility questions only from AU's knowledge base, including Rates at a Glance (23 Apr 2026), and states the document date;
- reads the verified caller's balances, FD, loan/EMI, credit-card and transaction details from a mock bank built over the provided data and clearly labelled as simulated;
- blocks a card temporarily or permanently, and switches e-commerce, POS or ATM use off;
- transfers to the right team, such as Cards Disputes, 24x7 Hotlisting or Loans, with a masked context summary so the caller never repeats themselves.

When the data doesn't contain a figure, such as a foreclosure amount or a minimum due, the agent says so and transfers. It never invents one.

**The control layer.** The language model has no credentials and no route to the bank. It can only propose a typed intent. A deterministic TypeScript gateway decides what happens:

- Personal reads and protective actions require a caller-ID match plus a one-time code shown on the caller's phone and typed on the keypad.
- Each code is scoped to the intent it was issued for, and the AI never hears or sees it.
- The card's last four digits only select which card; they never authenticate.
- A permanent block needs a spoken warning that it can't be undone, followed by two separate yeses.
- Unblocking and switching channels back on are never completed on a voice call. They finish in the app or at a branch.
- If the code can't be completed on a block request, for example because the phone was stolen, the call goes as a priority warm transfer to the 24x7 hotlisting team.
- The bot says "done" only when the bank confirms. If the bank times out, the bot says it couldn't confirm and offers a human.
- Spoken OTPs, PINs and CVVs are cut off, scrubbed and invalidated.
- Every turn is written to a hash-chained record whose head is anchored outside the database.

**Compliance.** The design maps to RBI's Model Risk Management Guidance (Dec 2026), the FREE-AI recommendations, the DPDP Act and CERT-In log rules:

- masking before the model;
- no stored voiceprints;
- a retention TTL and an erasure endpoint;
- logs kept in India;
- model cards;
- a kill switch.

**Evidence so far (as run, 4 Dec 2026).** We test the gateway against attack sets written independently and locked by hash before each run.

- **Held-out set v1 (38 cases):** found one bug, an unblock forwarded on a permanently blocked card. We fixed it and retired the set.
- **Held-out set v2 (44 cases):** failed our own strict gate, with 2 cases executed, 2 expectations unmet and 0 secret leaks. The failures exposed two real policy gaps:
  - a one-time code reused across intents;
  - stolen-phone callers left without a transfer.

  Both fixes are specified. A fresh, independently written v3 set must pass before we build further.
- **Fault tests:** across 144 fault-injection cases, the bot never claimed an unconfirmed success.

Latency and speech accuracy have not been measured yet. Our targets are:

- p95 of 2.0 s or less from end of speech to first audio, on 8 kHz Hindi and Hinglish clips;
- 90% or more intent accuracy.

Results will be published per language with intervals, failures included.

**Why AU.** We don't replace AU's current voice bot. The gateway, the benchmark harness and the friction analytics are vendor-agnostic: they can sit behind any voice front end, including the one AU runs today. That way AU keeps ownership of policy, audit and core-banking credentials whoever supplies the speech. The demo shows the model being overruled live, and the jury can attack it.
