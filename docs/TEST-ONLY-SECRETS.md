# Fixed test credentials and seed inventory

The following deliberately public local fixtures are TEST_ONLY, never runtime credentials. Values are not reproduced here. Exact file+SHA256 fingerprint exceptions are in scripts/test-only-secrets.json. They do not suppress provider-token/private-key detection. Constructor arguments with secret/token/seed markers and assigned secret values are covered. Minimal invalid-key fixtures in provider-contracts.test.ts (including the one-word invalid-key checks) are also TEST_ONLY negative tests, not API credentials. Seed values in evaluation world builders are deterministic test harness inputs, not production authentication secrets.

| Location at audit | Value fingerprint prefix | Label |
|---|---|---|
| apps/server/test/server.test.ts:20 | 0dc1138b61e8 | TEST_ONLY |
| apps/server/test/server.test.ts:21 | cebb249e3bb6 | TEST_ONLY |
| apps/server/test/server.test.ts:22 | d5523bba732a | TEST_ONLY |
| apps/server/test/server.test.ts:307 | 2f52e840d801 | TEST_ONLY |
| apps/server/test/server.test.ts:309 | 0241f537074e | TEST_ONLY |
| apps/server/test/server.test.ts:311 | 2dc02718973c | TEST_ONLY |
| apps/server/test/server.test.ts:350 | f94cbcec855b | TEST_ONLY |
| apps/server/test/server.test.ts:351 | 33d4322d58a5 | TEST_ONLY |
| apps/server/test/server.test.ts:352 | 4c86509b4dbe | TEST_ONLY |
| docs/eval/gateway/src/world.ts:18 | 562b999e4adb | TEST_ONLY |
| eval/benchmark/run-eval.ts:36 | 2ffdfe8c758c | TEST_ONLY |
| eval/benchmark/run-eval.ts:49 | a4a1a91cbecc | TEST_ONLY |
| eval/benchmark/run-latency.ts:46 | 8312beb949fb | TEST_ONLY |
| eval/benchmark/run-latency.ts:55 | d0310c7b8b3a | TEST_ONLY |
| packages/audit/test/audit.test.ts:18 | 1aa73c24cd66 | TEST_ONLY |
| packages/gateway/src/world.ts:38 | 562b999e4adb | TEST_ONLY |
| packages/gateway/src/world.ts:39 | 1676a4e659d1 | TEST_ONLY |
| packages/voice/test/provider-contracts.test.ts:150 | 39ab365e7783 | TEST_ONLY |
| packages/voice/test/provider-contracts.test.ts:230 | 156d49154edd | TEST_ONLY |
| packages/voice/test/provider-contracts.test.ts:288 | 2c4f996327ed | TEST_ONLY |
| packages/voice/test/provider-contracts.test.ts:362 | aa61d121f6ed | TEST_ONLY |
| packages/voice/test/provider-contracts.test.ts:420 | f46748877a4b | TEST_ONLY |
| packages/voice/test/provider-contracts.test.ts:426 | 2ad8f8c52d4d | TEST_ONLY |
| packages/voice/test/provider-contracts.test.ts:435 | 1bfe07ef2c46 | TEST_ONLY |
| packages/voice/test/voice.test.ts:27 | e256355c8e53 | TEST_ONLY |
| packages/voice/test/voice.test.ts:36 | 7a436b94b604 | TEST_ONLY |
| tests/e2e/stage.e2e.ts:73 | 7f32b8b6385f | TEST_ONLY |
| tests/e2e/stage.e2e.ts:78 | db4f16e4c5ee | TEST_ONLY |
| tests/e2e/stage.e2e.ts:80 | fbabd9bf5af9 | TEST_ONLY |

Public-artifact exceptions are separately labelled PUBLIC_ARTIFACT: captured public page trace/image identifiers, Mermaid parser messages and a bundled public constant. Every exception is file+fingerprint scoped. Checksum/hash evidence is permitted by the heuristic scanner. New credentials still require review; this is not a claim of entropy-complete secret detection.

The generated anchor filename .anchor-dev-secret is ignored at any depth and must be absent from git ls-files. Default runtime keys and operator token live under ignored data/. Never paste them into chat.
