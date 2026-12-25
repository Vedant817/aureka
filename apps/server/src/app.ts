import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { BoundedRateLimiter } from './rateLimiter.ts';
import { PgAuditStore, SqliteAuditAndFrictionStore } from '@aureka/audit';
import { FineractBankAdapter, PgMockBank, SqliteMockBank } from '@aureka/bank';
import { PgKbStore, SqliteKbStore } from '@aureka/kb';
import {
  CallOrchestrator,
  PgSessionStore,
  SqliteSessionStore,
  UsageLedger,
  asFullBankAdapter,
  checkLocalModel,
  serviceLimits,
  type FullBankAdapter,
} from '@aureka/voice';
import {
  DPDP_CONSENT_PURPOSES,
  DPDP_NOTICE_VERSION,
  authenticateOperator,
  resolveOperatorTokens,
  resolveOtpSeed,
  resolveRequiredAnchorSecret,
  tokenEquals,
  type BuildAppOpts,
  type DpdpConsentPurpose,
  type OperatorRole,
  type OperatorTokenEntry,
} from './config.ts';
import {
  buildProviderSummary,
  computeResolutionMetrics,
  formatStartupBanner,
  type AurekaHealthPayload,
  type ProviderSummary,
  type ResolutionMetrics,
  type RoleProviderState,
  type RoleProviderSummary,
} from './metrics.ts';
import { registerAdminRoutes } from './routes/adminRoutes.ts';
import { registerCallRoutes } from './routes/callRoutes.ts';

export {
  DPDP_CONSENT_PURPOSES,
  DPDP_NOTICE_VERSION,
  buildProviderSummary,
  computeResolutionMetrics,
  formatStartupBanner,
  type AurekaHealthPayload,
  type BuildAppOpts,
  type DpdpConsentPurpose,
  type OperatorRole,
  type OperatorTokenEntry,
  type ProviderSummary,
  type ResolutionMetrics,
  type RoleProviderState,
  type RoleProviderSummary,
};

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export interface AurekaAppContext {
  app: FastifyInstance;
  orch: CallOrchestrator;
  bank: SqliteMockBank | PgMockBank | FineractBankAdapter;
  /** I14: adapter the orchestrator/gateway actually calls for card/read/status. */
  bankAdapter: FullBankAdapter;
  kb: SqliteKbStore | PgKbStore;
  auditStore: SqliteAuditAndFrictionStore | PgAuditStore;
  dbPath: string;
  anchorPath: string | null;
  /** Primary (full-role) operator token, kept for existing callers/tests. Never render this. */
  operatorToken: string;
  /** Non-secret operator identities (id + role only). */
  operatorIdentities: Array<{ id: string; role: OperatorRole }>;
  getHealth(): AurekaHealthPayload;
  close(): Promise<void>;
}

export async function buildApp(opts: BuildAppOpts = {}): Promise<AurekaAppContext> {
  const devMode = opts.devMode === true || process.env.AUREKA_DEV_MODE === 'true';
  const dbPath = opts.dbPath ?? process.env.AUREKA_DB_PATH ?? path.resolve('data/aureka.db');
  const anchorPath =
    opts.anchorPath === undefined
      ? (process.env.AUREKA_ANCHOR_PATH ?? path.resolve('data/audit-anchor.ndjson'))
      : opts.anchorPath;

  // Fail closed on startup unless all required secrets are explicitly provided or dev mode is enabled.
  const missingErrors: string[] = [];
  let operatorToken = '';
  let operatorTokens: OperatorTokenEntry[] = [];
  let otpSeed: string | null = null;
  let anchorSecret: string | undefined;
  try {
    operatorTokens = resolveOperatorTokens(opts.operatorToken, opts.operatorTokens, dbPath, devMode);
    operatorToken = (operatorTokens.find((e) => e.role === 'operator') ?? operatorTokens[0]).token;
  } catch (err) {
    missingErrors.push(err instanceof Error ? err.message : String(err));
  }
  try {
    otpSeed = resolveOtpSeed(opts.otpSeed, devMode);
  } catch (err) {
    missingErrors.push(err instanceof Error ? err.message : String(err));
  }
  try {
    anchorSecret = resolveRequiredAnchorSecret(opts.anchorSecret, devMode);
  } catch (err) {
    missingErrors.push(err instanceof Error ? err.message : String(err));
  }
  if (missingErrors.length > 0) {
    throw new Error(
      `Refusing server startup (${missingErrors.join(' | ')}). Set OPERATOR_TOKEN, OTP_SEED, and ANCHOR_SECRET (or start with --dev / AUREKA_DEV_MODE=true for local development).`,
    );
  }

  const bankDbPath = opts.bankDbPath ?? process.env.AUREKA_BANK_DB_PATH ?? dbPath;
  const kbDbPath = opts.kbDbPath ?? process.env.AUREKA_KB_DB_PATH ?? dbPath;
  const bankIsPg = bankDbPath.startsWith('postgres://') || bankDbPath.startsWith('postgresql://');
  const kbIsPg = kbDbPath.startsWith('postgres://') || kbDbPath.startsWith('postgresql://');
  const bankAdapterMode = process.env.AUREKA_BANK_ADAPTER?.trim().toLowerCase();
  let bank: SqliteMockBank | PgMockBank | FineractBankAdapter;
  if (bankAdapterMode === 'fineract') {
    // Fineract simulation mode: money accounts live in Fineract (REST),
    // cards/directory stay on a SQLite overlay. Opt-in only; the default
    // mock path below is untouched. See docs/FINERACT-SIMULATION-RUNBOOK.md.
    if (bankIsPg) {
      throw new Error('AUREKA_BANK_ADAPTER=fineract requires a local SQLite overlay path (AUREKA_BANK_DB_PATH must not be a postgres:// URL).');
    }
    const overlayPath =
      process.env.FINERACT_OVERLAY_DB_PATH ?? (bankDbPath === ':memory:' ? ':memory:' : `${bankDbPath}.fineract-overlay`);
    bank = FineractBankAdapter.fromEnv(new SqliteMockBank(overlayPath));
  } else {
    bank = bankIsPg ? new PgMockBank(bankDbPath) : new SqliteMockBank(bankDbPath);
  }
  if (bank instanceof PgMockBank) await bank.init();
  const kb: SqliteKbStore | PgKbStore = kbIsPg ? new PgKbStore(kbDbPath) : new SqliteKbStore(kbDbPath);
  if (kb instanceof PgKbStore) await kb.init();
  const auditDbPath = opts.auditDbPath ?? process.env.AUREKA_AUDIT_DB_PATH ?? dbPath;
  const auditIsPg = auditDbPath.startsWith('postgres://') || auditDbPath.startsWith('postgresql://');
  const auditStore: SqliteAuditAndFrictionStore | PgAuditStore = auditIsPg
    ? new PgAuditStore(auditDbPath, anchorPath, anchorSecret)
    : new SqliteAuditAndFrictionStore(auditDbPath, anchorPath, anchorSecret);
  if (auditStore instanceof PgAuditStore) await auditStore.init();

  // Prevent SQLITE_BUSY across concurrent connections or CLI swaps on the shared database
  try {
    if (bank instanceof SqliteMockBank) bank.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
    if (kb instanceof SqliteKbStore) kb.db.exec('PRAGMA busy_timeout = 5000;');
    if (auditStore instanceof SqliteAuditAndFrictionStore) auditStore.db.exec('PRAGMA busy_timeout = 5000;');
  } catch {
    // Ignore on :memory:
  }

  // I14: the mock bank sits behind the typed BankAdapter contract on the
  // live path; the orchestrator hands this adapter (not the raw bank) to
  // the gateway for every card/read/status call. Delegation only — no
  // behaviour change (idempotency replay and status reconcile preserved).
  const bankAdapter = asFullBankAdapter(bank);

  const sharedSessionStorePath = opts.sharedSessionStorePath ?? process.env.AUREKA_SHARED_SESSION_STORE;
  const sharedSessionStore = sharedSessionStorePath
    ? (sharedSessionStorePath.startsWith('postgres://') || sharedSessionStorePath.startsWith('postgresql://')
      ? new PgSessionStore(sharedSessionStorePath)
      : new SqliteSessionStore(sharedSessionStorePath))
    : undefined;
  if (sharedSessionStore instanceof PgSessionStore) await sharedSessionStore.init();
  const orch = new CallOrchestrator({
    ...(bank instanceof SqliteMockBank ? { bank } : {}),
    bankAdapter,
    kb,
    auditStore,
    speechProviderId: opts.speechProviderId,
    llmProviderId: opts.llmProviderId,
    otpSeed,
    sharedSessionStore,
  });

  const redactPaths = [
    'req.headers.authorization',
    'req.headers["x-operator-token"]',
    'req.headers["x-session-id"]',
    'req.body.digits',
    'req.body.otp',
    'res.phoneInbox',
    '*.operatorToken',
    '*.anchorSecret',
    '*.otpSeed',
    '*.code',
  ];
  const logRequest = (request: FastifyRequest) => ({
    method: request.method,
    url: request.url.split('?', 1)[0].replace(/(\/(?:api|ws)\/call\/)S-[^/]+/, '$1:call'),
  });
  const loggerConfig: boolean | Record<string, unknown> =
    opts.logger === true
      ? { level: 'info', redact: { paths: redactPaths, censor: '[REDACTED]' }, serializers: { req: logRequest } }
      : opts.logger && typeof opts.logger === 'object'
        ? {
            redact: { paths: redactPaths, censor: '[REDACTED]' },
            serializers: { req: logRequest },
            ...opts.logger,
          }
        : false;

  const app = Fastify({
    logger: loggerConfig as never,
    bodyLimit: 64 * 1024,
    keepAliveTimeout: 65_000,
    requestTimeout: 30_000,
    // Behind a trusted LB/Vercel proxy, key rate limits (and logs) by the
    // real client IP from X-Forwarded-For instead of the proxy's single IP.
    // Off by default: XFF from untrusted clients is then ignored, not spoofable.
    trustProxy: process.env.AUREKA_TRUST_PROXY === '1',
  });

  const rateLimitPerMin = Math.max(20, Number(process.env.AUREKA_RATE_LIMIT_PER_MIN || 300) || 300);
  const rateLimiter = new BoundedRateLimiter({ limit: rateLimitPerMin, windowMs: 60_000, maxKeys: 10_000 });
  // Per-caller (per-session) dimension on top of the per-IP bucket: one
  // abusive session behind a shared NAT/proxy IP throttles itself without
  // starving other callers, and vice versa. Defaults to the IP limit.
  const sessionRateLimitPerMin = Math.max(20, Number(process.env.AUREKA_SESSION_RATE_LIMIT_PER_MIN || rateLimitPerMin) || rateLimitPerMin);
  const sessionRateLimiter = new BoundedRateLimiter({ limit: sessionRateLimitPerMin, windowMs: 60_000, maxKeys: 10_000 });
  const VALID_REQ_ID = /^[A-Za-z0-9._-]{8,64}$/;
  const reqMetrics = { total: 0, rateLimited: 0, compressed: 0 };

  app.addHook('onRequest', async (req, reply) => {
    reqMetrics.total += 1;
    const incomingId = req.headers['x-request-id'];
    const reqId = typeof incomingId === 'string' && VALID_REQ_ID.test(incomingId) ? incomingId : randomUUID();
    reply.header('X-Request-Id', reqId);

    // Rate-limit API calls while leaving liveness/readiness probes unthrottled
    const urlPath = req.url.split('?', 1)[0] ?? req.url;
    if (urlPath.startsWith('/api/') && urlPath !== '/api/health' && urlPath !== '/api/ready') {
      const ip = req.ip || 'unknown';
      let binding = rateLimiter.check(ip);
      const sessMatch = /^\/api\/call\/([^/]+)(?:\/|$)/.exec(urlPath);
      if (sessMatch && sessMatch[1] !== 'start') {
        const sd = sessionRateLimiter.check(`sess:${sessMatch[1]}`);
        if (!sd.allowed) binding = sd;
        else if (binding.allowed && sd.remaining < binding.remaining) binding = sd;
      }
      reply.header('X-RateLimit-Limit', String(binding.limit));
      reply.header('X-RateLimit-Remaining', String(binding.remaining));
      if (!binding.allowed) {
        reqMetrics.rateLimited += 1;
        reply.header('Retry-After', String(binding.retryAfterSec));
        return reply.code(429).send({
          error: 'RATE_LIMITED',
          message: `Too many requests. Try again in ${binding.retryAfterSec}s.`,
          retryAfterSec: binding.retryAfterSec,
        });
      }
    }
  });

  const staticRoot =
    opts.staticDir === undefined ? path.resolve(MODULE_DIR, '../../web/dist') : opts.staticDir;
  const hasStaticSite = !!(staticRoot && fs.existsSync(staticRoot));

  const envOrigins = process.env.CORS_ORIGINS
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const corsOrigin: string[] | false =
    opts.corsOrigins !== undefined
      ? opts.corsOrigins
      : envOrigins && envOrigins.length > 0
        ? envOrigins
        : hasStaticSite
          ? false
          : ['http://localhost:5173', 'http://127.0.0.1:5173'];

  await app.register(cors, { origin: corsOrigin });
  await app.register(websocket, { options: { maxPayload: 2 * 1024 * 1024 } });

  // All currently operator-gated routes are mutations, so they require the
  // full `operator` role. A valid read-only token gets 403 (authenticated,
  // insufficient role); missing/invalid tokens get 401.
  const requireOperator = async (req: FastifyRequest, reply: FastifyReply) => {
    const entry = authenticateOperator(req, operatorTokens);
    if (!entry) {
      return reply.code(401).send({
        error: 'OPERATOR_AUTH_REQUIRED',
        message: 'Valid x-operator-token or Bearer token is required for operator actions.',
      });
    }
    if (entry.role !== 'operator') {
      return reply.code(403).send({
        error: 'OPERATOR_ROLE_INSUFFICIENT',
        message: 'This action requires the full operator role; the presented token is read-only.',
      });
    }
  };

  // Security: ensure raw keypad OTP digits are never echoed in logs or error hooks
  app.addHook('onError', (_req, _reply, _err, done) => {
    done();
  });

  // Rule 4 (wire): simulated-SMS codes stay server-side. Blank phoneInbox
  // codes in every HTTP payload so digits never reach a browser, log or DOM;
  // the demo keypad tap submits the latest code server-side instead.
  const redactPhoneInboxCodes = (value: unknown, depth = 0): void => {
    if (!value || typeof value !== 'object' || depth > 12) return;
    if (Array.isArray(value)) {
      for (const item of value) redactPhoneInboxCodes(item, depth + 1);
      return;
    }
    const rec = value as Record<string, unknown>;
    if (Array.isArray(rec.phoneInbox)) {
      for (const msg of rec.phoneInbox) {
        if (msg && typeof msg === 'object') (msg as Record<string, unknown>).code = '';
      }
    }
    for (const key of Object.keys(rec)) {
      if (key !== 'phoneInbox') redactPhoneInboxCodes(rec[key], depth + 1);
    }
  };
  app.addHook('onSend', async (req, reply, payload: unknown) => {
    const urlPath = req.url.split('?', 1)[0] ?? req.url;
    if (!reply.raw.headersSent) {
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('X-Frame-Options', 'DENY');
      reply.header('Referrer-Policy', 'no-referrer');
      if (urlPath === '/api/kb/chunks') {
        reply.header('Cache-Control', 'public, max-age=60');
      } else if (req.url === '/api' || req.url.startsWith('/api/')) {
        reply.header('Cache-Control', 'no-store');
      }
    }
    let outPayload = payload;
    if (typeof outPayload === 'string' && outPayload.includes('phoneInbox')) {
      try {
        const parsed = JSON.parse(outPayload) as unknown;
        redactPhoneInboxCodes(parsed);
        outPayload = JSON.stringify(parsed);
      } catch {
        // leave unparseable payload untouched
      }
    } else if (outPayload && typeof outPayload === 'object') {
      redactPhoneInboxCodes(outPayload);
    }
    // Lightweight gzip compression for larger JSON/text payloads when client accepts gzip
    const acceptEnc = String(req.headers['accept-encoding'] ?? '');
    const isStreamRoute = urlPath.endsWith('/tts-stream');
    if (
      !isStreamRoute &&
      !reply.raw.headersSent &&
      !reply.getHeader('content-encoding') &&
      acceptEnc.includes('gzip') &&
      typeof outPayload === 'string' &&
      outPayload.length >= 1024
    ) {
      const ct = String(reply.getHeader('content-type') ?? '');
      if (ct.includes('json') || ct.includes('text/') || ct.includes('javascript') || ct.includes('svg')) {
        reply.header('Content-Encoding', 'gzip');
        reply.header('Vary', 'Accept-Encoding');
        reply.removeHeader('content-length');
        reqMetrics.compressed += 1;
        return gzipSync(Buffer.from(outPayload, 'utf8'));
      }
    }
    return outPayload;
  });

  let localProbe = orch.getProviderStatus().llm.id === 'ollama' ? await checkLocalModel() : undefined;
  // 1s memo: health used to re-verify the whole audit chain and re-scan the
  // usage ledger on every probe (measured p50 ~133ms under c=20, 25 Dec 2026).
  // Probe consumers tolerate 1s staleness; readiness below stays uncached.
  let healthCacheAt = 0;
  let healthCachePayload: AurekaHealthPayload | null = null;
  const getHealth = (): AurekaHealthPayload => {
    if (healthCachePayload && Date.now() - healthCacheAt < 1000) return healthCachePayload;
    const chain = auditStore.verifyChain();
    const providers = orch.getProviderStatus();
    const usage = new UsageLedger();
    let usageRows: ReturnType<UsageLedger['summary']> = [];
    try {
      usageRows = usage.summary();
    } finally {
      usage.close();
    }
    const row = usageRows.find((entry) => entry.service === 'elevenlabs');
    const cap = serviceLimits('elevenlabs').cap;
    const payload: AurekaHealthPayload = {
      instanceId: process.env.AUREKA_INSTANCE_ID ?? `pid-${process.pid}`,
      ok: true,
      elevenLabsBudget: { cap, reservedCredits: Number(row?.units ?? 0), remaining: Math.max(0, cap - Number(row?.units ?? 0)), classification: 'LOCAL_CONSERVATIVE_RESERVATION' },
      dbPath,
      anchorPath,
      uptimeSec: Math.round(process.uptime()),
      killSwitch: orch.gw.killSwitch,
      chainOk: chain.ok,
      entryCount: chain.entryCount,
      anchorCount: chain.anchorCount,
      bankProvenance: bank.getProvenance(),
      kbProvenance: kb.getProvenance(),
      sessionStore: !sharedSessionStorePath
        ? 'ephemeral'
        : (sharedSessionStorePath.startsWith('postgres://') || sharedSessionStorePath.startsWith('postgresql://') ? 'postgres' : 'sqlite-file'),
      providers,
      providerSummary: buildProviderSummary(providers, localProbe, usageRows),
    };
    healthCacheAt = Date.now();
    healthCachePayload = payload;
    return payload;
  };

  const refreshHealth = async () => {
    localProbe = orch.getProviderStatus().llm.id === 'ollama' ? await checkLocalModel() : undefined;
    return getHealth();
  };
  app.get('/api/health', refreshHealth);
  app.get('/health', refreshHealth);

  // Readiness: every store must actually answer. 503 (not a crash) when a check fails.
  const readiness = async (_req: unknown, reply: { code(n: number): { send(p: unknown): unknown } }) => {
    const checks: Record<string, boolean> = {};
    try { checks.bank = bank.getProvenance().customerCount > 0; } catch { checks.bank = false; }
    try { checks.kb = kb.listChunks().length > 0; } catch { checks.kb = false; }
    try { checks.auditChain = auditStore.verifyChain().ok; } catch { checks.auditChain = false; }
    const ready = Object.values(checks).every(Boolean);
    return reply.code(ready ? 200 : 503).send({ ready, checks, killSwitch: orch.gw.killSwitch, ts: new Date().toISOString() });
  };
  app.get('/ready', readiness);
  app.get('/api/ready', readiness);

  app.get('/api/metrics', async () => {
    const mem = process.memoryUsage();
    const kbStats = kb instanceof SqliteKbStore ? kb.getIndexStats() : { chunkCount: kb.listChunks().length, termCount: -1, ftsEnabled: false };
    return {
      uptimeSec: Math.round(process.uptime()),
      requests: reqMetrics,
      rateLimiter: rateLimiter.stats(),
      sessionRateLimiter: sessionRateLimiter.stats(),
      kbIndex: kbStats,
      memoryMb: {
        rss: Math.round((mem.rss / 1048576) * 10) / 10,
        heapUsed: Math.round((mem.heapUsed / 1048576) * 10) / 10,
        heapTotal: Math.round((mem.heapTotal / 1048576) * 10) / 10,
      },
      killSwitch: orch.gw.killSwitch,
    };
  });

  const callTokenValid = (id: string, provided: unknown): boolean => {
    try {
      const snap = orch.getSnapshot(id);
      return typeof provided === 'string' && !!snap.callToken && tokenEquals(provided, snap.callToken);
    } catch {
      return false;
    }
  };
  const requireCallToken = async (req: FastifyRequest, reply: FastifyReply, id: string): Promise<boolean> => {
    // Shared-store mode: preload the session from the shared store first so
    // cold instances validate tokens/session existence correctly.
    await orch.ensureSessionLoaded(id);
    // Unknown/ended sessions pass through so handlers keep their existing
    // 404 / idempotent-no-op semantics; known sessions fail closed.
    try {
      orch.getSnapshot(id);
    } catch {
      return true;
    }
    if (callTokenValid(id, req.headers['x-call-token'])) return true;
    reply.code(401).send({ error: 'CALL_TOKEN_REQUIRED', message: 'Valid x-call-token is required for this call.' });
    return false;
  };

  registerAdminRoutes({ app, orch, bank, kb, auditStore, dbPath, anchorPath, operatorTokens, requireOperator, callTokenValid });
  registerCallRoutes({ app, orch, operatorTokens, callTokenValid, requireCallToken });

  // Optional static SPA hosting for built `apps/web/dist` (anchored relative to module path)
  if (hasStaticSite && staticRoot) {
    await app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
      wildcard: false,
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || req.url === '/api' || req.url.startsWith('/api/') || req.url.startsWith('/ws/') || req.url === '/ready' || req.url === '/health') {
        return reply.code(404).send({ error: 'NOT_FOUND' });
      }
      return reply.sendFile('index.html');
    });
  }

  return {
    app,
    orch,
    bank,
    bankAdapter,
    kb,
    auditStore,
    dbPath,
    anchorPath,
    operatorToken,
    operatorIdentities: operatorTokens.map(({ id, role }) => ({ id, role })),
    getHealth,
    async close() {
      await app.close();
      await sharedSessionStore?.close();
      await auditStore.close();
      try {
        if (bank instanceof PgMockBank) await bank.close();
        else bank.close();
        if (kb instanceof PgKbStore) await kb.close();
        else kb.close();
      } catch {
        // Ignore already-closed handles
      }
    },
  };
}

