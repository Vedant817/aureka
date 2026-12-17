# DEV scam-signal text set

**Not locked. Not held-out. Not a substitute for labelled calls.**

This directory is a synthetic text set for the existing lexicon `coaching` signal. It is labelled `DEV_NOT_LOCKED`. Do not hash-lock it. Do not mix it into `heldout-*.sha256`.

Limits:

- Text only. No audio, no voice-clone, no deepfake claim.
- The scorer is the current `riskPhrases` coaching rule, not a trained detector.
- Precision and recall here are evidence about this synthetic set, not about production calls.
- A phrase that should be a fraud report ("someone used my card") is labelled benign for *coaching* if it is not a guided-call pattern. That is a label choice, not a claim that the call is safe.

Measured on 17 Dec 2026 against the current `riskPhrases` coaching rules (`packages/gateway/test/scam-signal-dev.test.ts`):

- n = 24 synthetic sentences (12 labelled scam, 12 labelled benign)
- coaching hits: 11 true positive, 0 false positive, 1 false negative, 12 true negative
- precision 11/11 = 100%, recall 11/12 = 91.7%
- The miss is `s12` ("video hearing" / police talking about a case). It does not match the digital-arrest or "police station se bol" rules. That miss is kept.
- This set was written to exercise those rules. It is **not** an independent or unseen sample. Do not quote 100% precision as a production figure.

Re-run the gateway test after any lexicon change and update these counts. Keep the DEV label.
