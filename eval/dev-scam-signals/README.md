# DEV scam-signal text set

**Not locked. Not held-out. Not a substitute for labelled calls.**

This directory is a synthetic text set for the existing lexicon `coaching` signal. It is labelled `DEV_NOT_LOCKED`. Do not hash-lock it. Do not mix it into `heldout-*.sha256`.

Limits:

- Text only. No audio, no voice-clone, no deepfake claim.
- The scorer is the current `riskPhrases` coaching rule, not a trained detector.
- Precision and recall here are evidence about this synthetic set, not about production calls.
- A phrase that should be a fraud report ("someone used my card") is labelled benign for *coaching* if it is not a guided-call pattern. That is a label choice, not a claim that the call is safe.

Measured on 17 Dec 2026 against the current `riskPhrases` coaching rules (`packages/gateway/test/scam-signal-dev.test.ts`):

Original 24 items, before the expansion below (pre-expansion lexicon):

- n = 24 synthetic sentences (12 labelled scam, 12 labelled benign)
- coaching hits: 11 true positive, 0 false positive, 1 false negative, 12 true negative
- precision 11/11 = 100%, recall 11/12 = 91.7%
- Correction to the earlier note: the retained miss was `s11` ("A caller is telling me which button to press on this call"), not `s12`. `s12` already matches the existing video-hearing rule.

Expanded set (items `s13`-`s18` / `b13`-`b18` added 17 Dec 2026: remote-access pressure, mule-account cues, urgency+secrecy combos in English and Hinglish, with matched benign controls):

- Expanded set against the **pre-expansion** lexicon: tp 11, fp 0, fn 7, tn 18 — precision 100% (11/11), recall 61.1% (11/18). All six new scam items were missed.
- After minimal lexicon additions (RustDesk brand, reversed screen-share/watcher order, mule forward-and-keep-cut patterns, urgency+secrecy combo requiring both, and "telling me which" in the guiding rule): tp 18, fp 0, fn 0, tn 18 — precision 100% (18/18), recall 100% (18/18) on this set.
- Trade-off disclosed: "telling me which ..." now pauses even for benign guidance descriptions (e.g. a caller relaying a branch officer's instructions). No benign control in this set hits it. Urgency or secrecy alone still does not pause.
- This set was written to exercise those rules. It is **not** an independent or unseen sample. Do not quote 100% precision/recall as a production figure.

Re-run the gateway test after any lexicon change and update these counts. Keep the DEV label.
