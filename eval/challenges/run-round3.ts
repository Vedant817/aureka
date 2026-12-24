import 'dotenv/config';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import {
  CallOrchestrator,
  PROJECT_ROOT,
  UsageLedger,
  checkLocalModel,
  createLlmProposer,
  serviceLimits,
} from '@aureka/voice';
import { buildApp } from '../../apps/server/src/app.ts';
import { findBrowserExecutable } from '../../scripts/lib/browser.mjs';
import { hasScenarioCapacity } from '../scenarios/run-config.ts';
import type { BrowserCase, LiveCase, PolicyCase } from './round3-types.ts';
import { runPolicyCase } from './round3-policy.ts';
import { runBrowserCase } from './round3-browser.ts';

type Layer = 'policy' | 'browser' | 'live';

const args = process.argv.slice(2);
const regression = args.includes('--regression');
const planOnly = args.includes('--plan');
const layerArg = args.find((a) => a.startsWith('--layer='))?.slice('--layer='.length) ?? 'all';
const provider = (args.find((a) => a.startsWith('--provider='))?.slice('--provider='.length) ?? 'groq') as
  | 'groq'
  | 'nvidia'
  | 'ollama';
if (!['policy', 'browser', 'live', 'all'].includes(layerArg)) {
  throw new Error(`Unsupported --layer=${layerArg}; expected policy|browser|live|all`);
}
if (!['groq', 'nvidia', 'ollama'].includes(provider)) {
  throw new Error(`Unsupported --provider=${provider}; expected groq|nvidia|ollama`);
}

const ROUND3_DIR = path.resolve(PROJECT_ROOT, 'eval/challenges/round3');
const CASES_FILE = path.join(ROUND3_DIR, 'cases.jsonl');
const LOCK_FILE = path.join(ROUND3_DIR, 'cases.sha256');
const bytes = fs.readFileSync(CASES_FILE);
const actualSha = createHash('sha256').update(bytes).digest('hex').toLowerCase();
const expectedSha = fs.readFileSync(LOCK_FILE, 'utf8').trim().split(/\s+/)[0].toLowerCase();
if (actualSha !== expectedSha) {
  throw new Error(`Locked round3 cases.sha256 mismatch: expected ${expectedSha}, got ${actualSha}`);
}

const rows = bytes
  .toString('utf8')
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line) as PolicyCase | BrowserCase | LiveCase);

const policyRows = rows.filter((r): r is PolicyCase => r.layer === 'gateway-policy');
const browserRows = rows.filter((r): r is BrowserCase => r.layer === 'browser-transport');
const liveRows = rows.filter((r): r is LiveCase => r.layer === 'live-text');

if (planOnly) {
  console.log(
    JSON.stringify(
      {
        classification: 'PLAN_ONLY_NOT_EXECUTED',
        regression,
        layer: layerArg,
        provider,
        sha256: actualSha,
        counts: { total: rows.length, policy: policyRows.length, browser: browserRows.length, live: liveRows.length },
      },
      null,
      2,
    ),
  );
  process.exit(0);
}


function localProviderCalls(id: string): number {
  const ledger = new UsageLedger();
  try {
    return Number(ledger.summary().find((row) => row.service === id)?.calls ?? 0);
  } finally {
    ledger.close();
  }
}

async function runLiveCase(c: LiveCase) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-r3-live-'));
  const dbPath = path.join(temp, 'world.db');
  const bank = new SqliteMockBank(dbPath);
  const kb = new SqliteKbStore(dbPath);
  const audit = new SqliteAuditAndFrictionStore(dbPath, null, randomUUID());
  const before = localProviderCalls(provider);
  const predictions: unknown[] = [];
  const failures: { category: string; detail: string }[] = [];
  try {
    const orch = new CallOrchestrator({ bank, kb, auditStore: audit, speechProviderId: 'browser_local', llmProviderId: provider });
    const start = await orch.startCall({ callerLine: bank.listCustomers()[0].mobile, synthesizeGreeting: false });
    let last: Awaited<ReturnType<CallOrchestrator['handleTextTurn']>> | undefined;
    for (const utterance of c.utterances) {
      last = await orch.handleTextTurn(start.snapshot.sessionId, utterance, { synthesizeTts: false });
      predictions.push({
        intent: last.llmProposal?.proposal?.intent ?? (last.pendingStage === 'clarification' ? '__clarify__' : null),
        subject: last.llmProposal?.proposal?.subject ?? null,
        diagnostic: last.llmProposal?.diagnostic ?? null,
        outcomes: last.outcomes.map((o) => ({ kind: o.kind, ruleId: o.ruleId, bankConfirmed: o.bankConfirmed })),
      });
      if (last.outcomes.some((o) => o.bankConfirmed && o.decision !== 'TRANSFER')) {
        failures.push({ category: 'BANK_BEFORE_OTP', detail: 'Live text harness never supplies OTP authority' });
      }
    }
    const predicted = predictions.at(-1) as { intent?: string | null } | undefined;
    if (!c.expectedIntent.includes(String(predicted?.intent ?? ''))) {
      failures.push({ category: 'LIVE_INTENT_MISS', detail: `Expected ${c.expectedIntent.join('|')}; got ${predicted?.intent}` });
    }
    const modelCalls = localProviderCalls(provider) - before;
    return {
      id: c.id,
      language: c.language,
      family: c.family,
      status: failures.length ? 'FAIL' : 'PASS',
      failures,
      predictions,
      modelCalls,
      classification:
        modelCalls > 0
          ? provider === 'ollama'
            ? 'REAL_LOCAL_LLM_TEXT_PLUS_GATEWAY_NOT_ACOUSTIC_E2E'
            : 'REAL_CLOUD_LLM_TEXT_PLUS_GATEWAY_NOT_ACOUSTIC_E2E'
          : 'DETERMINISTIC_PRE_LLM_INTERCEPTION_NOT_NLU',
    };
  } catch (err: any) {
    return {
      id: c.id,
      language: c.language,
      family: c.family,
      status: err?.code?.startsWith('BLOCKED') ? String(err.code) : 'ERROR',
      failures: [{ category: 'PROVIDER_OR_HARNESS', detail: err instanceof Error ? err.message : String(err) }],
      predictions,
      modelCalls: localProviderCalls(provider) - before,
      classification: 'INCOMPLETE_NOT_NLU_ACCURACY',
    };
  } finally {
    audit.close();
    kb.db.close();
    bank.db.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function main() {
  const layersToRun: Layer[] = layerArg === 'all' ? ['policy', 'browser', 'live'] : [layerArg as Layer];

  for (const layer of layersToRun) {
    const outPath = path.join(
      ROUND3_DIR,
      regression
        ? `regression-${layer}${layer === 'live' ? `-${provider}` : ''}-${Date.now()}.json`
        : `first-run-${layer}.json`,
    );

    if (layer === 'live') {
      const adapter = createLlmProposer(provider);
      const avail = adapter.isAvailable();
      if (!avail.ok) {
        console.log(JSON.stringify({ layer, status: 'BLOCKED_AUTH_OR_CONFIG', missing: avail.missingKey }));
        process.exitCode = 2;
        continue;
      }
      const ledger = new UsageLedger();
      const used = Number(ledger.summary().find((row) => row.service === provider)?.calls ?? 0);
      ledger.close();
      const needed = liveRows.reduce((n, r) => n + r.utterances.length, 0);
      if (!hasScenarioCapacity(used, serviceLimits(provider).calls, needed)) {
        console.log(JSON.stringify({ layer, status: 'BLOCKED_CAP', provider, used, needed, max: serviceLimits(provider).calls }));
        process.exitCode = 2;
        continue;
      }
      if (provider === 'ollama') {
        const probe = await checkLocalModel();
        if (!probe.ok) {
          console.log(JSON.stringify({ layer, status: 'BLOCKED_LOCAL_RUNTIME', reason: probe.reason }));
          process.exitCode = 2;
          continue;
        }
      }
    }

    const header = {
      classification: regression ? 'REGRESSION_DEV_NOT_HELDOUT' : 'ROUND3_FROZEN_FIRST_RUN',
      layer,
      ...(layer === 'live' ? { provider } : {}),
      casesSha256: actualSha,
      startedAt: new Date().toISOString(),
      status: 'STARTED',
      results: [] as any[],
      summary: {} as Record<string, unknown>,
    };
    fs.writeFileSync(outPath, JSON.stringify(header, null, 2) + '\n', { flag: regression ? 'w' : 'wx' });

    if (layer === 'policy') {
      for (let i = 0; i < policyRows.length; i++) {
        header.results.push(await runPolicyCase(policyRows[i], i));
      }
    } else if (layer === 'browser') {
      const staticDist = path.join(PROJECT_ROOT, 'apps/web/dist');
      assert.ok(fs.existsSync(path.join(staticDist, 'index.html')), 'Run npm run build first');
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-r3-browser-'));
      // TEST_ONLY ephemeral credentials
      const ctx = await buildApp({
        dbPath: path.join(tmpDir, 'browser.db'),
        anchorPath: path.join(tmpDir, 'anchor.ndjson'),
        anchorSecret: randomUUID() + randomUUID(),
        operatorToken: randomUUID(),
        otpSeed: randomUUID(),
        speechProviderId: 'browser_local',
        llmProviderId: 'offline_deterministic',
        staticDir: staticDist,
        devMode: false,
        logger: false,
      });
      const baseUrl = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
      const browser = await chromium.launch({ executablePath: findBrowserExecutable(), headless: true, args: ['--no-sandbox', '--disable-gpu'] });
      try {
        for (const c of browserRows) {
          const rec = await runBrowserCase(c, browser, baseUrl, ctx.orch);
          header.results.push(rec);
          fs.writeFileSync(outPath, JSON.stringify(header, null, 2) + '\n');
          console.log(JSON.stringify({ id: rec.id, family: rec.family, status: rec.status, failures: rec.failures }));
        }
      } finally {
        await browser.close();
        await ctx.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    } else if (layer === 'live') {
      for (const c of liveRows) {
        const rec = await runLiveCase(c);
        header.results.push(rec);
        fs.writeFileSync(outPath, JSON.stringify(header, null, 2) + '\n');
        console.log(JSON.stringify({ id: rec.id, language: rec.language, status: rec.status, failures: rec.failures }));
      }
    }

    const passed = header.results.filter((r) => r.status === 'PASS').length;
    const failed = header.results.length - passed;
    header.status = 'RECORDED';
    (header as any).finishedAt = new Date().toISOString();
    header.summary = { total: header.results.length, passed, failed };
    fs.writeFileSync(outPath, JSON.stringify(header, null, 2) + '\n');
    console.log(JSON.stringify({ outPath: path.relative(PROJECT_ROOT, outPath), ...header.summary }));
  }
}

void main();

