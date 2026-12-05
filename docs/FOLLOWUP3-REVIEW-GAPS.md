# Follow-up 3: literal and word-map provenance audit

Baseline 75b4581; current source at audit. Eval sets and policy code are unchanged.

## Before / after evidence

Before (packages/gateway/test/gateway.test.ts, baseline):

- packages/gateway/test/gateway.test.ts:448: assert.ok(riskPhrases('मेरे पिताजी के बचत खाते का बैलेंस बताइए').includes('third_party'));
- packages/gateway/test/gateway.test.ts:450: assert.ok(riskPhrases('Mere chhote bhai apna savings balance jaanna chahte hain').includes('third_party'));
- packages/gateway/test/gateway.test.ts:451: const vocative = riskPhrases('Mera fone chhori ho gya bhai, otpi nhi aayega, aakhri 4 digit 3377 se hi band krdo');

After (generated mechanisms; original complete sentences absent):

- packages/gateway/test/gateway.test.ts:457: // Seeded combinatorial invariance across kinship terms x vocative position x script x spelling noise (seed=0x20261205)
- packages/gateway/test/gateway.test.ts:467: const directKins = ['चाचाजी', 'माताजी', 'पिता', 'मामा', 'दादाजी', 'sister', 'spouse', 'daughter'];
- packages/gateway/test/gateway.test.ts:475: for (const kin of directKins) {
- packages/gateway/test/gateway.test.ts:480: for (const voc of vocatives) {

Before (packages/gateway/test/normaliser.test.ts, baseline):

- packages/gateway/test/normaliser.test.ts:12: const SEED_INPUTS = [
- packages/gateway/test/normaliser.test.ts:17: 'Can you tell me my father\'s savings balance? He asked me to check.',
- packages/gateway/test/normaliser.test.ts:26: for (const s of SEED_INPUTS) {
- packages/gateway/test/normaliser.test.ts:36: for (const s of SEED_INPUTS) {
- packages/gateway/test/normaliser.test.ts:75: const d42 = riskPhrases("Can you tell me my father's savings balance? He asked me to check.");

After (generated mechanisms; original complete sentences absent):

- packages/gateway/test/normaliser.test.ts:23: function buildGeneratedInputs(seed: number, count: number): string[] {
- packages/gateway/test/normaliser.test.ts:61: const GENERATED_COUNT = 60;
- packages/gateway/test/normaliser.test.ts:62: const generatedInputs = buildGeneratedInputs(PROP_SEED, GENERATED_COUNT);
- packages/gateway/test/normaliser.test.ts:64: it(`Property: normaliseForRisk is strictly 3-step idempotent across ${GENERATED_COUNT} generated variants (seed=0x${PROP_SEED.toString(16)})`, () => {
- packages/gateway/test/normaliser.test.ts:74: it(`Property: NFC and NFD decomposed forms yield identical canonical text and risk signals (n=${GENERATED_COUNT})`, () => {

## Each historical word alias

There is no independent source proving the old aliases were independently selected. They are disclosed as post-hoc. Every listed alias is absent as a literal word-map key in current normaliser.ts. Remaining clean concept roots/ordinary-language grammar are rule-based; no universal paraphrase claim.

| Removed key | Before file:line | Current replacement / limitation |
|---|---|---|
| saahab | packages/gateway/src/normaliser.ts:311 | No replacement identity alias. Ordinary speaker nouns require contextual instruction predicates; may miss unsupported variants. |
| sahab | packages/gateway/src/normaliser.ts:312 | No replacement identity alias. Ordinary speaker nouns require contextual instruction predicates; may miss unsupported variants. |
| banda | packages/gateway/src/normaliser.ts:313 | No replacement identity alias. Ordinary speaker nouns require contextual instruction predicates; may miss unsupported variants. |
| insaan | packages/gateway/src/normaliser.ts:314 | No replacement identity alias. Ordinary speaker nouns require contextual instruction predicates; may miss unsupported variants. |
| sikha | packages/gateway/src/normaliser.ts:315 | No one-word promotion to coaching. Contextual speaker/instruction predicates remain in lexicon.ts; syntax must indicate third-party guidance. |
| samjha | packages/gateway/src/normaliser.ts:316 | No one-word promotion to coaching. Contextual speaker/instruction predicates remain in lexicon.ts; syntax must indicate third-party guidance. |
| dictating | packages/gateway/src/normaliser.ts:317 | No one-word promotion to coaching. Contextual speaker/instruction predicates remain in lexicon.ts; syntax must indicate third-party guidance. |
| instructing | packages/gateway/src/normaliser.ts:318 | No one-word promotion to coaching. Contextual speaker/instruction predicates remain in lexicon.ts; syntax must indicate third-party guidance. |
| guiding | packages/gateway/src/normaliser.ts:319 | No one-word promotion to coaching. Contextual speaker/instruction predicates remain in lexicon.ts; syntax must indicate third-party guidance. |
| rifand | packages/gateway/src/normaliser.ts:321 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| refand | packages/gateway/src/normaliser.ts:322 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| pitaa | packages/gateway/src/normaliser.ts:329 | General vowel repetition, transliteration and honorific morphology, then possessive/vocative context over core kin roots. |
| pitaaji | packages/gateway/src/normaliser.ts:331 | General vowel repetition, transliteration and honorific morphology, then possessive/vocative context over core kin roots. |
| maataa | packages/gateway/src/normaliser.ts:335 | General vowel repetition, transliteration and honorific morphology, then possessive/vocative context over core kin roots. |
| betaa | packages/gateway/src/normaliser.ts:353 | General vowel repetition, transliteration and honorific morphology, then possessive/vocative context over core kin roots. |
| bhaai | packages/gateway/src/normaliser.ts:344 | General vowel repetition, transliteration and honorific morphology, then possessive/vocative context over core kin roots. |
| fone | packages/gateway/src/normaliser.ts:219 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| fon | packages/gateway/src/normaliser.ts:220 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| phon | packages/gateway/src/normaliser.ts:221 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| phn | packages/gateway/src/normaliser.ts:222 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| otpi | packages/gateway/src/normaliser.ts:254 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| otipi | packages/gateway/src/normaliser.ts:255 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| otip | packages/gateway/src/normaliser.ts:256 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| chhori | packages/gateway/src/normaliser.ts:232 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| sivivi | packages/gateway/src/normaliser.ts:259 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| sivvi | packages/gateway/src/normaliser.ts:260 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| tipin | packages/gateway/src/normaliser.ts:263 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| teepin | packages/gateway/src/normaliser.ts:264 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| empin | packages/gateway/src/normaliser.ts:265 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| pasvard | packages/gateway/src/normaliser.ts:268 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| paskod | packages/gateway/src/normaliser.ts:269 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |
| kevaisi | packages/gateway/src/normaliser.ts:324 | Clean concept roots plus onset-guarded phonetic/consonant-skeleton distance, digit/script folding and spaced-acronym handling; unsupported forms may remain unrecognised. |

Current canonical mechanism: normaliser.ts normaliseSingleToken (lines 403 onward), phoneticKey/consonantSkeleton/Damerau matching; no new policy changes. Existing 60 generated normalisation inputs (seed 0x517cc1b7), 152 kin/vocative checks (seed 0x20261205) and 350 invariant fuzz runs (seed 0x51f0b12a) pass locally.

## Stronger scan

Four-word overlaps and normalized token-set Jaccard >=0.65 with at least four shared tokens are now checked by default. The complete report is docs/evidence/followup3-leakage.json. 21 candidate matches are individually allow-listed by file/kind/normalized fragment, each with a written reason; zero unallowlisted hits. These are generic bank/card-field fragments and transport fixtures, not unseen NLU evidence. Two post-hoc Hindi four-gram test overlaps were removed in favour of generated device/coaching combinations, without changing assertions or policy. Jaccard compares source-line token sets; it is an additional heuristic, not proof against all semantic leakage.
