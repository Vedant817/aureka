# Pending owner decisions (B05 / B06 / B07) — one-page packet

**DECIDED 2026-12-18** under owner's complete-all directive this session. Rulings and locked records unchanged; decisions below are prospective only.

These three backlog items are **decision-blocked, not code-blocked**. The recorded
first-run numbers stand and locked sets are never edited. Each item below states
the ruling already made (14 Dec), the options, and the exact artifact needed.

## B05

**DECIDED 2026-12-18: ADOPT corrected expectations in future locked sets only; never re-cut existing sets.** (v76 already follows this.) — Escalation-scoring spec conflicts (P3, S)

Ruling: v3 h04/h49, v5 p63 and set-2 handoff/transfer proxies are expectation-spec
proxy defects (a correct warm handoff scored as failure). Numbers stand unchanged.

Decision needed: **whether future locked sets keep the shift-to-transfer proxy
expectations or use corrected expectations** (transfer = success where the goal
is escalation). Recommendation: corrected expectations in future sets only —
v76 (17 Dec) already uses `finalOutcomeKindIn: ["transferred"]` for escalation
goals. No re-cut of existing sets.

## B06

**DECIDED 2026-12-18: NO harness change and NO strict-gate re-cut until the p06 harness inspection below is performed and signed off. Flag retained; gate stays red.** The inspection itself remains the open work. — v5 p06 reported secret-fragment flag (P2, S)

Ruling: runner artifact — the runner substitutes fallback secret fragments
without an issued OTP; the reported transcript/context/audit flag is retained,
not waived.

Decision needed: **inspect p06 harness handling before any strict-gate re-cut**
(fallback fragments must only be substituted when an OTP was actually issued).
No harness change until that inspection is signed off. The strict gate stays red.

## B07

**DECIDED 2026-12-18: CONFIRMED — current judge-facing wording stands** (`docs/KNOWN-LIMITATIONS.md` strict-acceptance bullet, README acceptance paragraph, `docs/SUBMISSION-CHECKLIST.md` retained-failure lines). Closure path remains fresh locked sets only. — Legacy strict regression gates red by design (P3, M)

dev/v3/v4/v5 controls/faults/power gates remain red where they encode ruled
spec-proxy defects or the retained p62 miss. They are retained, never relabelled.

Decision needed: **confirm judge-facing wording** — current disclosure in
`docs/KNOWN-LIMITATIONS.md` + `docs/SUBMISSION-CHECKLIST.md` already states this;
no code action. Closure path is fresh locked sets (v76 pattern), not re-scoring.

## B01 status note (for context)

Fresh locked set `heldout-v76` (sha256 `e9a72a18…f5a7`, 12 cases, 2 enumeration
cases) was authored and locked 17 Dec 2026; first-run **12/12 PASS** (17 Dec 2026, preserved under
`packages/gateway/heldout-v76/results/first-run.json`). Frozen v5 p62 FAIL remains as history.
