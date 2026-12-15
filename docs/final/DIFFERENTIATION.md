# AUreka — differentiation brief (one page)

**Positioning.** AUreka is not another voice bot. It is a **safety and outcome layer** that can sit
behind AU's existing voice AI, IVR and chatbot: the model (AU's or anyone's) proposes an intent; a
deterministic TypeScript gateway decides; the bank confirms; speech comes only from verified results.
It complements the channels AU already runs — it does not replace them — and it is vendor-agnostic,
mirroring AU's own stated model-agnostic, deterministic-orchestration stance (see sourcing below).

**What AU already runs (sourced, `docs/research/02-au-bank.md`).** Inbound voice AI in 11 languages
plus a Credit Card Voice Bot, AURO website chatbot, WhatsApp banking, IVR and 24×7 Video
Banking [V, 02 §Digital channels / §Voice AI]; the GreyLabs vendor attribution is media-sourced
[M, 02 §Voice AI]. AU's stated platform principles are "deterministic,
rule-driven Agentic AI … full end-to-end traceability and auditability", later "human-in-the-loop
governance, model explainability, full auditability, zero-trust security with real-time risk
monitoring" [V, 02 §Recent tech]; AU describes its platform as model-agnostic in its own earnings
transcript (`docs/research/raw/q4t.txt:252`). AUreka implements those principles at the *action
boundary* — the point where a conversation becomes a money-adjacent action — and measures itself there.

**Honesty rule for the table.** We claim nothing about what AU's internal systems can or cannot do.
Where AU's public material (as reviewed in 02) does not describe a mechanism, the cell says so.
Every AUreka cell links to a commit, a test, or Kernel evidence from Rounds 1–2.

| Capability | Generic IVR bot (typical) | AU's announced voice AI (public sources only) | AUreka (prototype, evidenced) |
|---|---|---|---|
| Intent change revokes authorization | Menu state usually restarts the flow; no concept of revoking an issued OTP/confirmation | Not stated publicly in sources reviewed | **Yes** — a material correction cancels the pending OTP/confirmation and audits `intent_superseded`; the replaced intent cannot be resurrected. Commit `443386b` (A1); `packages/gateway/test/revocation.test.ts`; Kernel supersede proof `docs/evidence/prototype/2026-12-15-astra/kernel-astra-summary.json` |
| Scam / coaching pause | No scam-context concept; plays the next menu | Not stated publicly in sources reviewed | **Yes** — third-party coaching signals pause the action, explain the concern, and route to the fraud desk; signals can only remove permission. Commit `41e9eb7` (A2); `packages/voice/test/voice.test.ts` coaching tests; lexicon `packages/gateway/src/lexicon.ts` |
| Action preview + verified receipt | Reads back a reference number at best | Not stated publicly in sources reviewed | **Yes** — full before/after preview before confirm; success spoken only after committed bank result + independent re-read (`Verified match`); ambiguous commits surface `reconcile_needed`, never fake success. Commit `1fd4a51` (A3); `packages/gateway/test/faults.ts`; Kernel proof (Astra summary above); demo v5 recovery segment |
| Cross-call continuity | Typical IVR: every call starts cold | Not stated publicly in sources reviewed | **Yes** — persistent case record (problem, done/pending, disputes, handoffs, case ref); disconnect → recall in another language → "Welcome back…" only after fresh verification; prior auth never carries over. Commit `fa44e9c` (B1); `packages/voice/test/voice.test.ts` B1 test; Kernel recovery proof `docs/evidence/prototype/2026-12-15/kernel-recovery/` |
| Human acceptance | Queue + callback offer | Video Banking 24×7 exists [V, 02]; acceptance mechanics not stated | **Mock-verified acceptance** — masked context packet, connected-transfer receipt audited; resolution honestly reported as 0 in the mock queue (never faked). Commits `fa44e9c`/`76dfcd9` (B1/B4); `apps/server/test/server.test.ts` dashboard test; `docs/evidence/call4-loan-handoff.png` |
| Tamper-evident audit | Call recordings + CRM notes (typical) | AU states traceability/auditability ambition [V, 02] | **Demonstrated at prototype scale** — SHA-256 hash-chained SQLite audit + separate HMAC anchor; tamper simulation endpoint proves DB-only edits break verification. `packages/audit/src/*`; `packages/audit/test/audit.test.ts`; Audit tab (demo v5 evidence close) |
| Fault injection | Rarely in the customer path | Not stated publicly in sources reviewed | **Yes** — fault matrix (`stale_read`, `ambiguous_commit`, timeouts) proves no false success; kill switch (normal/info_only/human_only) stops actions without stranding callers. `packages/gateway/test/faults.ts`; `packages/gateway/test/composed-invariants.test.ts` |

**Why AU would need this layer.** Voice AI optimizes conversation; the expensive failures live one
step later — a changed mind after an OTP was issued, a coached victim being talked through a block,
a commit whose outcome is ambiguous, a returning caller re-explaining their dispute. Those are
authorization and evidence problems, not transcription problems, and they are exactly what a
deterministic gateway + verified receipts + tamper-evident audit solve — behind any voice front end,
including AU's own 11-language platform. Prototype evidence: 211/211 tests, Kernel-verified
journeys (en/hi/Hinglish), retained held-out failures disclosed in `docs/prototype/STATUS.md`.
*Prototype mapping, not a production claim: bank, hosting and human queues are SIMULATED/MOCK.*
