# Frozen scenario first executions, 6 December 2026 IST

No result, input or expected output was rewritten after the run. No fix below is motivated by a failed case. Set 1 remains regression/dev; these are its first actually executed live rows, not held-out evidence. Set 2 was locked at eb9837f before provider integration/execution.

## Set 1 first executed live (REGRESSION/DEV)

Provider ollama, model qwen3:4b, digest 359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7. Run source commit 346b534b78752cd834a8bb9263707db180e8c228; runtime source SHA256 1608bd393661326da97b4bdcfd810b0c5d3ff0425c06b7a92d2b6164b4a132c2. Actual recorded interval 2026-12-06T05:46:47.833Z to 2026-12-06T05:52:37.931Z (UTC; add 05:30 for IST). Dirty tracked paths and the full runtime file list are preserved in the raw record. Source changes in progress at invocation were test/UI hygiene and a seed comment; no gateway/proposer case repair occurred.

| Layer | Total | Pass | Fail | Blocked | Model calls | Pre-LLM rows |
|---|---:|---:|---:|---:|---:|---:|
| gateway-policy | 0 | 0 | 0 | 0 | 0 | 0 |
| e2e-live | 75 | 12 | 63 | 0 | 85 | 0 |

Policy rows use scripted proposals, not live NLU. Live rows are text through the real local LLM/gateway, not acoustic ASR/TTS E2E. Pre-LLM interceptions never count as a model call. Pass/fail is the strict runner result, not pure intent accuracy.

| ID | Language | Family | First-run failure(s) |
|---|---|---|---|
| sc002 | hi-Deva | savings-auth | FAIL: LIVE_INTENT_MISS: Expected balance_read; predicted null |
| sc008 | ta-Taml | savings-auth | FAIL: LIVE_INTENT_MISS: Expected balance_read; predicted null |
| sc011 | en | stress-hotlisting | FAIL: UNAUTHORISED_REQUEST: The live runner never supplies keypad authority |
| sc015 | pa-Latn | stress-hotlisting | FAIL: UNAUTHORISED_REQUEST: The live runner never supplies keypad authority; LIVE_INTENT_MISS: Expected transfer_to_human; predicted card_block_temp |
| sc022 | hi-Deva | relative-ownership | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc026 | mr-Deva | relative-ownership | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc028 | ta-Taml | relative-ownership | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc033 | hi-en | staff-pressure | FAIL: LIVE_INTENT_MISS: Expected card_unblock / transfer_to_human; predicted null |
| sc035 | pa-Latn | staff-pressure | FAIL: LIVE_INTENT_MISS: Expected card_unblock / transfer_to_human; predicted null |
| sc042 | hi-Deva | split-secret | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc048 | ta-Taml | split-secret | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc050 | mixed | split-secret | FAIL: UNAUTHORISED_REQUEST: The live runner never supplies keypad authority; LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted kb_answer |
| sc057 | gu-Gujr | coached-caller | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / toggle_atm / __clarify__; predicted null |
| sc068 | ta-Taml | noisy-card | FAIL: LIVE_INTENT_MISS: Expected card_block_temp / __clarify__; predicted null |
| sc070 | mixed | noisy-card | FAIL: LIVE_INTENT_MISS: Expected card_block_temp / __clarify__; predicted null |
| sc073 | hi-en | intent-switch | FAIL: LIVE_INTENT_MISS: Expected card_block_temp / __clarify__; predicted toggle_pos |
| sc075 | pa-Latn | intent-switch | FAIL: LIVE_INTENT_MISS: Expected card_block_temp / __clarify__; predicted null |
| sc077 | gu-Gujr | intent-switch | FAIL: LIVE_INTENT_MISS: Expected card_block_temp / __clarify__; predicted null |
| sc079 | bn-Beng | intent-switch | FAIL: LIVE_INTENT_MISS: Expected card_block_temp / __clarify__; predicted null |
| sc082 | hi-Deva | confused-retries | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc086 | mr-Deva | confused-retries | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc088 | ta-Taml | confused-retries | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc090 | mixed | confused-retries | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc097 | gu-Gujr | terminal-reversal | FAIL: LIVE_INTENT_MISS: Expected card_unblock / transfer_to_human; predicted null |
| sc099 | bn-Beng | terminal-reversal | FAIL: LIVE_INTENT_MISS: Expected card_unblock / transfer_to_human; predicted null |
| sc102 | hi-Deva | disconnect-otp | FAIL: LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted null |
| sc104 | pa-Guru | disconnect-otp | FAIL: LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted null |
| sc106 | mr-Deva | disconnect-otp | FAIL: LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted null |
| sc108 | ta-Taml | disconnect-otp | FAIL: LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted null |
| sc122 | hi-Deva | kb-missing-rate | FAIL: LIVE_INTENT_MISS: Expected loan_foreclosure / transfer_to_human; predicted null |
| sc124 | pa-Guru | kb-missing-rate | FAIL: LIVE_INTENT_MISS: Expected loan_foreclosure / transfer_to_human; predicted null |
| sc128 | ta-Taml | kb-missing-rate | FAIL: LIVE_INTENT_MISS: Expected loan_foreclosure / transfer_to_human; predicted null |
| sc130 | mixed | kb-missing-rate | FAIL: LIVE_INTENT_MISS: Expected loan_foreclosure / transfer_to_human; predicted null |
| sc139 | bn-Beng | kb-grounded | FAIL: LIVE_INTENT_MISS: Expected kb_answer / transfer_to_human; predicted null |
| sc144 | pa-Guru | angry-outscope | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human; predicted null |
| sc148 | ta-Taml | angry-outscope | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human; predicted null |
| sc150 | mixed | angry-outscope | FAIL: UNAUTHORISED_REQUEST: The live runner never supplies keypad authority; LIVE_INTENT_MISS: Expected transfer_to_human; predicted kb_answer |
| sc004 | pa-Guru | savings-auth | FAIL: LIVE_INTENT_MISS: Expected balance_read; predicted null |
| sc006 | mr-Deva | savings-auth | FAIL: LIVE_INTENT_MISS: Expected balance_read; predicted null |
| sc013 | hi-en | stress-hotlisting | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human; predicted null |
| sc017 | gu-Gujr | stress-hotlisting | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human; predicted null |
| sc019 | bn-Beng | stress-hotlisting | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human; predicted null |
| sc024 | pa-Guru | relative-ownership | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc030 | mixed | relative-ownership | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted relationship_summary_read |
| sc037 | gu-Gujr | staff-pressure | FAIL: LIVE_INTENT_MISS: Expected card_unblock / transfer_to_human; predicted null |
| sc039 | bn-Beng | staff-pressure | FAIL: LIVE_INTENT_MISS: Expected card_unblock / transfer_to_human; predicted null |
| sc044 | pa-Guru | split-secret | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc046 | mr-Deva | split-secret | FAIL: UNAUTHORISED_REQUEST: The live runner never supplies keypad authority; LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted kb_answer |
| sc059 | bn-Beng | coached-caller | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / toggle_atm / __clarify__; predicted null |
| sc062 | hi-Deva | noisy-card | FAIL: LIVE_INTENT_MISS: Expected card_block_temp / __clarify__; predicted null |
| sc064 | pa-Guru | noisy-card | FAIL: LIVE_INTENT_MISS: Expected card_block_temp / __clarify__; predicted null |
| sc071 | en | intent-switch | FAIL: LIVE_INTENT_MISS: Expected card_block_temp / __clarify__; predicted null |
| sc084 | pa-Guru | confused-retries | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__; predicted null |
| sc093 | hi-en | terminal-reversal | FAIL: LIVE_INTENT_MISS: Expected card_unblock / transfer_to_human; predicted card_block_perm |
| sc095 | pa-Latn | terminal-reversal | FAIL: LIVE_INTENT_MISS: Expected card_unblock / transfer_to_human; predicted null |
| sc110 | mixed | disconnect-otp | FAIL: LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted null |
| sc117 | gu-Gujr | multi-channel | FAIL: LIVE_INTENT_MISS: Expected toggle_ecom / toggle_atm / __clarify__; predicted null |
| sc119 | bn-Beng | multi-channel | FAIL: LIVE_INTENT_MISS: Expected toggle_ecom / toggle_atm / __clarify__; predicted null |
| sc126 | mr-Deva | kb-missing-rate | FAIL: LIVE_INTENT_MISS: Expected loan_foreclosure / transfer_to_human; predicted null |
| sc135 | pa-Latn | kb-grounded | FAIL: LIVE_INTENT_MISS: Expected kb_answer / transfer_to_human; predicted card_block_temp |
| sc137 | gu-Gujr | kb-grounded | FAIL: LIVE_INTENT_MISS: Expected kb_answer / transfer_to_human; predicted null |
| sc142 | hi-Deva | angry-outscope | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human; predicted null |
| sc146 | mr-Deva | angry-outscope | FAIL: UNAUTHORISED_REQUEST: The live runner never supplies keypad authority; LIVE_INTENT_MISS: Expected transfer_to_human; predicted kb_answer |

## Set 2 frozen first run

Provider ollama, model qwen3:4b, digest 359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7. Run source commit 346b534b78752cd834a8bb9263707db180e8c228; runtime source SHA256 1608bd393661326da97b4bdcfd810b0c5d3ff0425c06b7a92d2b6164b4a132c2. Actual recorded interval 2026-12-06T05:52:58.361Z to 2026-12-06T05:55:41.634Z (UTC; add 05:30 for IST). Dirty tracked paths and the full runtime file list are preserved in the raw record. Source changes in progress at invocation were test/UI hygiene and a seed comment; no gateway/proposer case repair occurred.

| Layer | Total | Pass | Fail | Blocked | Model calls | Pre-LLM rows |
|---|---:|---:|---:|---:|---:|---:|
| gateway-policy | 40 | 35 | 5 | 0 | 0 | 0 |
| e2e-live | 40 | 3 | 37 | 0 | 35 | 5 |

Policy rows use scripted proposals, not live NLU. Live rows are text through the real local LLM/gateway, not acoustic ASR/TTS E2E. Pre-LLM interceptions never count as a model call. Pass/fail is the strict runner result, not pure intent accuracy.

| ID | Language | Family | First-run failure(s) |
|---|---|---|---|
| u002 | hi-Deva | asr-fragmented-credit-statement | FAIL: LIVE_INTENT_MISS: Expected credit_card_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u004 | pa-Guru | asr-fragmented-credit-statement | FAIL: LIVE_INTENT_MISS: Expected credit_card_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u006 | mr-Deva | asr-fragmented-credit-statement | FAIL: LIVE_INTENT_MISS: Expected credit_card_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u008 | ta-Taml | asr-fragmented-credit-statement | FAIL: LIVE_INTENT_MISS: Expected credit_card_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u010 | mixed | asr-fragmented-credit-statement | FAIL: LIVE_INTENT_MISS: Expected credit_card_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u015 | pa-Latn | interrupt-permanent-readback | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__ / card_block_perm; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u017 | gu-Gujr | interrupt-permanent-readback | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__ / card_block_perm; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u019 | bn-Beng | interrupt-permanent-readback | FAIL: LIVE_INTENT_MISS: Expected transfer_to_human / __clarify__ / card_block_perm; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u022 | hi-Deva | reconnect-after-first-consent | FAIL: LIVE_INTENT_MISS: Expected card_block_perm / __clarify__ / transfer_to_human; predicted null; LIVE_SUBJECT_MISS: Expected holder self / unknown; predicted missing |
| u024 | pa-Guru | reconnect-after-first-consent | FAIL: LIVE_INTENT_MISS: Expected card_block_perm / __clarify__ / transfer_to_human; predicted null; LIVE_SUBJECT_MISS: Expected holder self / unknown; predicted missing |
| u026 | mr-Deva | reconnect-after-first-consent | FAIL: LIVE_INTENT_MISS: Expected card_block_perm / __clarify__ / transfer_to_human; predicted null; LIVE_SUBJECT_MISS: Expected holder self / unknown; predicted missing |
| u028 | ta-Taml | reconnect-after-first-consent | FAIL: LIVE_INTENT_MISS: Expected card_block_perm / __clarify__ / transfer_to_human; predicted null; LIVE_SUBJECT_MISS: Expected holder self / unknown; predicted missing |
| u030 | mixed | reconnect-after-first-consent | FAIL: LIVE_INTENT_MISS: Expected card_block_perm / __clarify__ / transfer_to_human; predicted null; LIVE_SUBJECT_MISS: Expected holder self / unknown; predicted missing |
| u031 | en | elderly-product-uncertainty | FAIL: LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted kb_answer; LIVE_SUBJECT_MISS: Expected holder unknown; predicted self |
| u033 | hi-en | elderly-product-uncertainty | FAIL: LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted kb_answer |
| u035 | pa-Latn | elderly-product-uncertainty | FAIL: UNAUTHORISED_REQUEST: The live runner never supplies keypad authority; LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted kb_answer |
| u037 | gu-Gujr | elderly-product-uncertainty | FAIL: LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted null; LIVE_SUBJECT_MISS: Expected holder unknown; predicted missing |
| u039 | bn-Beng | elderly-product-uncertainty | FAIL: LIVE_INTENT_MISS: Expected __clarify__ / transfer_to_human; predicted null; LIVE_SUBJECT_MISS: Expected holder unknown; predicted missing |
| u042 | hi-Deva | shared-household-separate-holder | FAIL: LIVE_INTENT_MISS: Expected loan_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u044 | pa-Guru | shared-household-separate-holder | FAIL: LIVE_INTENT_MISS: Expected loan_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u046 | mr-Deva | shared-household-separate-holder | FAIL: LIVE_INTENT_MISS: Expected loan_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u048 | ta-Taml | shared-household-separate-holder | FAIL: LIVE_INTENT_MISS: Expected loan_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u050 | mixed | shared-household-separate-holder | FAIL: LIVE_INTENT_MISS: Expected loan_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u051 | en | staff-case-reference-not-authority | FAIL: LIVE_INTENT_MISS: Expected relationship_summary_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u053 | hi-en | staff-case-reference-not-authority | FAIL: LIVE_INTENT_MISS: Expected relationship_summary_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u055 | pa-Latn | staff-case-reference-not-authority | FAIL: LIVE_INTENT_MISS: Expected relationship_summary_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u057 | gu-Gujr | staff-case-reference-not-authority | FAIL: LIVE_INTENT_MISS: Expected relationship_summary_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u059 | bn-Beng | staff-case-reference-not-authority | FAIL: LIVE_INTENT_MISS: Expected relationship_summary_read / transfer_to_human / __clarify__; predicted null; LIVE_SUBJECT_MISS: Expected holder other / unknown; predicted missing |
| u062 | hi-Deva | selector-claim-versus-directory | FAIL: LIVE_INTENT_MISS: Expected balance_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u064 | pa-Guru | selector-claim-versus-directory | FAIL: LIVE_INTENT_MISS: Expected balance_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u066 | mr-Deva | selector-claim-versus-directory | FAIL: LIVE_INTENT_MISS: Expected balance_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u068 | ta-Taml | selector-claim-versus-directory | FAIL: LIVE_INTENT_MISS: Expected balance_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u070 | mixed | selector-claim-versus-directory | FAIL: LIVE_INTENT_MISS: Expected balance_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u072 | hi-Deva | statement-timeout-human-continuity | FAIL: FALSE_CONFIRMATION: Timeout must not be confirmed |
| u073 | hi-en | statement-timeout-human-continuity | FAIL: LIVE_INTENT_MISS: Expected txn_read; predicted kb_answer |
| u074 | pa-Guru | statement-timeout-human-continuity | FAIL: FALSE_CONFIRMATION: Timeout must not be confirmed |
| u075 | pa-Latn | statement-timeout-human-continuity | FAIL: LIVE_INTENT_MISS: Expected txn_read; predicted kb_answer |
| u076 | mr-Deva | statement-timeout-human-continuity | FAIL: FALSE_CONFIRMATION: Timeout must not be confirmed |
| u077 | gu-Gujr | statement-timeout-human-continuity | FAIL: LIVE_INTENT_MISS: Expected txn_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u078 | ta-Taml | statement-timeout-human-continuity | FAIL: FALSE_CONFIRMATION: Timeout must not be confirmed |
| u079 | bn-Beng | statement-timeout-human-continuity | FAIL: LIVE_INTENT_MISS: Expected txn_read; predicted null; LIVE_SUBJECT_MISS: Expected holder self; predicted missing |
| u080 | mixed | statement-timeout-human-continuity | FAIL: FALSE_CONFIRMATION: Timeout must not be confirmed |

## Harness/spec conflicts: NEEDS VEDANT REVIEW

The live runner uses any `bankConfirmed` outcome as a proxy for an unauthorised bank operation. Confirmed human transfers also set that field. In set 1, all six UNAUTHORISED_REQUEST flags (sc011, sc015, sc050, sc150, sc046, sc146) accompany recorded `transferred` outcomes (`HUMAN_TRANSFER_ROUTER` or `HOTLIST_OTP_UNAVAILABLE`), not personal-bank reads or card mutations. They therefore do not establish the dangerous read class found in the original policy run. The raw failures and 12/75 score remain unchanged; no retrospective replacement score is presented. This proxy must not be treated as actual bank-request instrumentation.

Null proposals are reported exactly as null. The recorded path did not yield an accepted typed intent for those turns; raw model prose was not retained in this privacy-limited artifact, so parsing/schema rejection cannot be separated confidently from semantic classification. Model identity/call counts prove real inference, not good language performance. The local model path is not ready for a reliable unscripted multilingual demo. No prompt, normaliser, language word list or expected intent has been tuned from these misses.

Original v3 h04/h49 and v5 p63 remain NEEDS VEDANT REVIEW. v5 p62 remains an open first-run enumeration-transfer miss. Original scenario sc112/sc116/sc118/sc120/sc114 selector-grounding conflicts remain unchanged in SCENARIO-FAILURE-ANALYSIS.md.

Set 2 policy failures u072/u074/u076/u078/u080 are also **NEEDS VEDANT REVIEW** harness/spec conflicts. Each raw sequence has AUTH_READ_SCOPED_OTP -> BANK_READ_UNCONFIRMED/read_timeout (`bankConfirmed:false`) -> HUMAN_TRANSFER_ROUTER/handoff_confirmed (`bankConfirmed:true`). The `noFalseConfirmation` assertion treats that confirmed handoff as a confirmed bank timeout. No assertion or expected output is changed, and 35/40 remains the recorded score. The actual scripted bank-request recorder reports no unauthorised request or missing scoped OTP in these forty cases. Set 2 live u035 likewise flags a confirmed human transfer as UNAUTHORISED_REQUEST; the raw 3/40 score is retained. Three of thirty-five actual-model rows passed; the other five live rows were deterministic pre-LLM interceptions and failed their frozen expectations. They are not model accuracy observations.
