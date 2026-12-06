# Responsive UI verification

Before screenshots/axe are frozen in [ui-before](evidence/ui-before/axe.json), committed before redesign. After artifacts: [ui-after](evidence/ui-after/axe.json). Real local Edge, built React UI, OFFLINE_DEV proposer, simulated bank; no cloud voice acceptance is implied.

| Width | Before serious/critical | After serious/critical | Before document width | After document width |
|---:|---:|---:|---:|---:|
| 360 | 1 / 0 | 0 / 0 | 394 | 360 |
| 768 | 0 / 0 | 0 / 0 | 768 | 768 |
| 1280 | 0 / 0 | 0 / 0 | 1280 | 1280 |
| 1920 | 0 / 0 | 0 / 0 | 1920 | 1920 |

The stage checks include the closing proposal/verdict flow, not just an empty page. Additional 360 px axe checks cover verified keypad, audit, friction and KB views. Extended testing initially found three active-tab hover contrast violations and one unnamed erasure select; corrected and rerun with the assertions retained. The original serious mobile transcript focus defect and overflow are corrected. All final checked states have zero axe violations. Axe is automated evidence, not a full WCAG certification or manual screen-reader acceptance.

Keyboard-only walkthrough uses Tab and Enter to start a call, select the existing FD demo, enter/clear a keypad character, deliver the simulated OTP and inspect/refresh audit verification. Every activated control has a visible solid focus outline. The report saves actual tab count/actions. No mouse operation is used for that walkthrough. Existing Edge E2E Calls 1–4, scoped read reuse, irreversible-action confirmations, dropped model draft, kill switch, reset, tamper check, friction and KB assertions remain unchanged and pass.

The E2E harness reads the simulated code **server-side** and asserts its absence from the entire serialized page, including attributes. Entered keypad characters stay in a ref; only a count/bullets render. SMS digits, button labels and DOM attributes never contain the delivered OTP. Static digit-button labels are the keypad, not an entered secret. The synthetic spoken-OTP probe is explicitly a text scrubber test, not live audio. Pending OTP microphone isolation is tested separately in the voice/browser privacy fixtures.

Provider badges consume the health API's guarded runtime states (free entitlement, cap and quota), with the ElevenLabs conservative budget. A separate HTTP fixture deliberately reorders health responses; the newer budget must survive the older response. It is not actual usage evidence. Legacy configuration-only component snapshots preserve their compatibility labels with an explicit CONFIGURED_ONLY warning; they do not establish runtime LIVE. The main UI always requests the guarded summary, and an unavailable read clears the summary/budget and offers a status-only refresh.

Displayed script tags are heuristic text tags; Devanagari is not enough to distinguish Hindi from Marathi, nor Latin text to distinguish all regional languages. No regional ASR accuracy claim is made. Audit digests are labelled chain hashes; separate HMAC checkpoints and clone-based tamper detection remain in the audit viewer. The mock core, transfer and app queue stay explicitly SIMULATED.

Final mobile follow-up (6 Dec): the brand/status row now occupies full width before the operator input below 680 px; visual inspection no longer shows squeezed badges. The budget's internal reservation-unit scope is visible. All existing assertions remain unchanged. Fresh Edge E2E and four-width axe pass with zero serious/critical issues; 32 generated widths, seed 0x682ac415, have zero horizontal overflow and full-width mobile status content (ui-after/header-generated-layout.json). This is local offline/synthetic UI evidence, not cloud or live speech.
