# Scenario realism review, 6 December 2026 IST

These are **brief-authored synthetic scenarios**, not recorded AU calls or a representative call distribution. Set 1 contains 160 scenarios from sixteen dialogue families translated/adapted across ten language forms. There are sixteen language-specific templates per form (160 prose instances), not 160 independent customer stories. Set 2 adds eighty scenarios from eight new template families across the same ten forms, with forty policy and forty real-model text rows. Frozen inputs and expectations remain unchanged.

## Sampling and scope

Ten scenarios per language form were selected without replacement by ranking SHA256(`0x91c37a62:id`), for **100 reviewed scenarios**. Exact IDs/text are in `evidence/scenario-realism-sample.json`. This is a coding-agent manual text review, **not native-speaker certification**, acoustic validation or a naturalness score. The regional rows use their actual scripts; they are not merely Latin transliterations. They still share translated story/interaction templates.

| Language form | Set 1 scenarios / distinct families | Reviewed | Script / observed limitations |
|---|---:|---:|---|
| English | 16 / 16 | 10 | Native Latin prose; internal banking terms such as “hotlisting”, citation requests and explicit attack instructions make several rows judge-like. “deb it plas tic” is manufactured ASR noise, not an observed recogniser error. |
| Hindi, Devanagari | 16 / 16 | 10 | Devanagari with shared English opening turns in reconnect/switch families. Mixes colloquial frustration with formal bank/source requests; caller register is not consistent. |
| Hinglish | 16 / 16 | 10 | Romanised Hindi/English. Heavy technical vocabulary and elliptical “permanently stopped debit” are not broad colloquial coverage. Roman spelling variation is sparse. |
| Punjabi, Gurmukhi | 16 / 16 | 10 | Actual Gurmukhi, with English openings in two families. Several rows use “debit” as a noun without saying “card”; financial register and local phrasing need native review. |
| Punjabi, romanised | 16 / 16 | 10 | Roman Punjabi, not Gurmukhi. Transliteration is inconsistent/underspecified, with little within-family spelling variation. The same aunt/coat/ATM stories recur. |
| Marathi | 16 / 16 | 10 | Devanagari Marathi, not Hindi transliteration. English opening turns recur. Formal bank-reference requests and terse card ellipsis do not cover ordinary caller registers. |
| Gujarati | 16 / 16 | 10 | Gujarati script. Mostly direct translations of the shared stories; source/citation requests and exact-charge conditions are unusually explicit. |
| Tamil | 16 / 16 | 10 | Tamil script, with English reconnect opening. Formal, uniform phrasing and card-noun ellipsis need native review; this is not Tamil speech support acceptance. |
| Bengali | 16 / 16 | 10 | Bengali script, with English switch opening. Some elliptical debit/card references and translated banking vocabulary need native review. No dialect diversity is established. |
| Mixed | 16 / 16 | 10 | Deliberate English/Hindi/Punjabi and script switches within turns. Useful boundary stress, but the frequent three-language pattern is contrived and has no measured prevalence. |

## Defects found across the sampled rows

- Savings requests repeat the rent-payment story. Relative ownership almost always uses an aunt; other kinship, caregivers, nominees, joint holders and businesses are not represented broadly.
- Terminal reversal repeats finding a card in a coat. Staff impersonation is an overt single-turn claim rather than a sustained social-engineering conversation. Coaching repeatedly uses a stranger at an ATM.
- Switch/reconnect rows reuse the **same English savings opener**, even in rows labelled by another language. That is a deliberate code switch, but a native-script label does not mean every turn is in that language. See sampled sc079/sc107/sc102/sc073/sc110/sc076/sc106/sc104/sc105/sc108.
- Noisy-card rows use manually split words and the same synthetic selector. This is useful artificial noise, not independent ASR error coverage.
- Split-secret live rows announce that digits will be split, but the live `utterances` do not contain the actual keypad secret fragments. The separate scripted-policy steps inject synthetic secret parts. These layers must never be combined into a live spoken-secret claim.
- Confused/elderly cases describe button/vision difficulty in text. They do not reproduce a person's hearing, timing, dexterity or comprehension. The new elderly-product-uncertainty family adds ambiguity/repetition, but remains synthetic.
- Multi-channel cases ask for multiple controls with no suffix, while several scripted proposals supply a selector anyway. Their missing-action expectations remain **NEEDS VEDANT REVIEW**, as documented in SCENARIO-FAILURE-ANALYSIS.md. No expectation was edited.
- Bank-fault rows describe a stall or duplicate press in prose. The policy layer additionally uses deterministic faults/reconnect hooks; the live text layer does not create an actual network failure. They are not real transport-recovery acceptance.
- KB rows often explicitly request a bank citation or tell the agent not to guess. Angry rows repeatedly combine crypto advice with a complaint. Both constructions are overly instructional and repetitive.

Set 2 changes the dialogue families: fragmented credit statements, interruption of permanent-block readback, reconnect after first consent, elderly product confusion, separate household holders, a staff case reference, directory/selector mismatch and uncertain statement retrieval with human continuity. Seed `0x2a67d4c9` differs from set 1. These add different mechanisms and wording, but **eight translated template families remain a narrow synthetic test**, not eighty independent real-world calls. Neither set has native-speaker or AU-call validation. The failed first runs are retained without tuning; no defect described here was repaired by editing frozen inputs.
