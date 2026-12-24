import { gzipSync } from 'node:zlib';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PgAuditStore, type SqliteAuditAndFrictionStore } from '@aureka/audit';
import { UNKNOWN_LINE, type FineractBankAdapter, type PgMockBank, type SqliteMockBank } from '@aureka/bank';
import type { KillSwitchMode } from '@aureka/gateway';
import type { PgKbStore, SqliteKbStore } from '@aureka/kb';
import { DISPOSITION_CODES, type CallOrchestrator, type LlmProviderId, type SpeechProviderId } from '@aureka/voice';
import {
  DPDP_CONSENT_PURPOSES,
  DPDP_NOTICE_VERSION,
  VALID_KILL,
  VALID_LLM,
  VALID_SPEECH,
  authenticateOperator,
  publicCallRef,
  type OperatorTokenEntry,
} from '../config.ts';
import { computeResolutionMetrics } from '../metrics.ts';

export interface AdminRoutesDeps {
  app: FastifyInstance;
  orch: CallOrchestrator;
  bank: SqliteMockBank | PgMockBank | FineractBankAdapter;
  kb: SqliteKbStore | PgKbStore;
  auditStore: SqliteAuditAndFrictionStore | PgAuditStore;
  dbPath: string;
  anchorPath: string | null;
  operatorTokens: OperatorTokenEntry[];
  requireOperator: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  callTokenValid: (id: string, provided: unknown) => boolean;
}

const VALID_CONSENT_PURPOSES = new Set<string>(DPDP_CONSENT_PURPOSES.map((p) => p.id));

export function registerAdminRoutes(deps: AdminRoutesDeps): void {
  const { app, orch, bank, kb, auditStore, dbPath, anchorPath, operatorTokens, requireOperator, callTokenValid } = deps;

  app.get('/api/providers', async () => orch.getProviderStatus());

  app.post<{ Body: { speechProviderId?: SpeechProviderId; llmProviderId?: LlmProviderId } }>(
    '/api/providers/config',
    { preHandler: requireOperator },
    async (req, reply) => {
      const body = req.body ?? {};
      if (body.speechProviderId && !VALID_SPEECH.has(body.speechProviderId)) {
        return reply.code(400).send({ error: 'INVALID_SPEECH_PROVIDER' });
      }
      if (body.llmProviderId && !VALID_LLM.has(body.llmProviderId)) {
        return reply.code(400).send({ error: 'INVALID_LLM_PROVIDER' });
      }
      return orch.setProviders({
        speechProviderId: body.speechProviderId,
        llmProviderId: body.llmProviderId,
      });
    },
  );

  app.get('/api/bank/customers', async () => {
    const provenance = bank.getProvenance();
    const customers = bank.listCustomers().map((c) => ({
      id: c.id,
      key: c.key,
      name: provenance.sourceKind === 'OFFICIAL_UC3_EXCEL' ? 'Customer' : c.name,
      mobile: c.mobile,
      savingsAccounts: c.savingsAccounts.map((a) => ({
        last4: a.last4,
        type: a.type,
      })),
      cards: c.cards.map((k) => {
        const g = orch.gw.cards.get(k.id);
        return {
          id: k.id,
          kind: k.kind,
          last4: k.last4,
          variant: k.variant,
          status: g?.status ?? k.status,
          ecom: g?.ecom ?? k.ecom,
          pos: g?.pos ?? k.pos,
          atm: g?.atm ?? k.atm,
        };
      }),
    }));
    return {
      provenance,
      unknownLine: UNKNOWN_LINE,
      customers,
    };
  });

  app.post('/api/bank/reset', { preHandler: requireOperator }, async () => {
    orch.resetDemoWorld();
    return { ok: true, provenance: bank.getProvenance() };
  });

  let kbPayloadCache: { key: string; json: string; gzip: Buffer } | null = null;
  app.get('/api/kb/chunks', async (req, reply) => {
    const provenance = kb.getProvenance();
    const chunks = kb.listChunks();
    const key = `${provenance.loadedAt}|${provenance.chunkCount}|${chunks.length}`;
    if (!kbPayloadCache || kbPayloadCache.key !== key) {
      const json = JSON.stringify({ provenance, chunks });
      kbPayloadCache = { key, json, gzip: gzipSync(Buffer.from(json, 'utf8')) };
    }
    reply.header('Content-Type', 'application/json; charset=utf-8');
    reply.header('Vary', 'Accept-Encoding');
    if (String(req.headers['accept-encoding'] ?? '').includes('gzip')) {
      reply.header('Content-Encoding', 'gzip');
      return reply.send(kbPayloadCache.gzip);
    }
    return reply.send(kbPayloadCache.json);
  });

  app.post<{ Body: { mode: KillSwitchMode; actor?: string } }>(
    '/api/kill-switch',
    { preHandler: requireOperator },
    async (req, reply) => {
      const mode = req.body?.mode;
      if (!mode || !VALID_KILL.has(mode)) {
        return reply.code(400).send({ error: 'mode must be normal | info_only | human_only' });
      }
      orch.gw.setKillSwitch(mode, req.body?.actor ?? 'operator-ui');
      return { ok: true, killSwitch: orch.gw.killSwitch };
    },
  );

  app.get('/api/audit/verify', async () => {
    let verify: ReturnType<typeof auditStore.verifyChain>;
    let stale = false;
    try {
      verify = auditStore instanceof PgAuditStore ? await auditStore.verifyChainAsync() : auditStore.verifyChain();
    } catch {
      // Full scan can lose pool contention right after heavy load; serve the
      // last incrementally-verified result instead of a bare 500.
      verify = auditStore.verifyChain();
      stale = true;
    }
    return {
      dbPath,
      anchorPath,
      ...verify,
      ...(stale ? { stale: true } : {}),
    };
  });

  app.get<{ Querystring: { limit?: string } }>('/api/audit/entries', async (req) => {
    const limit = Math.min(500, Math.max(1, Number(req.query?.limit ?? 100) || 100));
    const all = auditStore.listAuditEntries();
    return {
      total: all.length,
      entries: all.slice(-limit).map((entry) => ({ ...entry, session: publicCallRef(entry.session) })),
      checkpoints: auditStore.anchor.list(),
    };
  });

  app.get('/api/audit/anchor', async () => ({
    checkpoints: auditStore.anchor.list(),
    verify: auditStore.verifyChain(),
  }));

  app.post('/api/audit/anchor', { preHandler: requireOperator }, async () => {
    const checkpoint = auditStore.anchorNow();
    return { checkpoint, verify: auditStore.verifyChain() };
  });

  /** Non-destructive simulation: clones the live chain in memory, tampers one entry, and verifies anchor rejection. */
  app.post('/api/audit/simulate-tamper', { preHandler: requireOperator }, async () => {
    const realVerify = auditStore.verifyChain();
    const entries = auditStore.listAuditEntries().map((e) => ({
      ...e,
      data: { ...e.data },
    }));
    if (entries.length === 0) {
      return {
        realChainValid: realVerify.ok,
        simulatedTamperDetected: false,
        reason: 'No audit entries yet; start a call first.',
      };
    }
    const targetIdx = Math.max(0, Math.floor(entries.length / 2));
    entries[targetIdx].data = { ...entries[targetIdx].data, _tamperedByCheck: true };
    const simCheck = auditStore.anchor.verifyAgainstEntries(entries);
    return {
      realChainValid: realVerify.ok,
      simulatedTamperDetected: !simCheck.ok,
      mutatedEntrySeq: entries[targetIdx].seq,
      brokenAt: simCheck.brokenAt ?? entries[targetIdx].seq,
      error: simCheck.error ?? 'Hash chain mismatch detected by tamper simulation',
    };
  });

  app.get('/api/friction', async () => {
    const interactions = auditStore.listInteractions();
    return {
      resolution: computeResolutionMetrics(interactions, auditStore.listAuditEntries()),
      summary: auditStore.getFrictionSummary(),
      interactions: interactions.map(({ maskedTranscript: _transcript, ...row }) => ({
        ...row, sessionId: publicCallRef(row.sessionId),
      })),
      latencySpans: auditStore.listLatencySpans(100).map((span) => ({ ...span, sessionId: publicCallRef(span.sessionId) })),
    };
  });

  // S06: DPDP notice + purpose-limited consent recording (prototype).
  // Public pre-call surface: the caller records their own choice before a
  // call starts. Only a pseudonymised subject reference reaches the audit
  // log — raw identifiers, caller lines and any secrets are never stored here.
  app.get('/api/privacy/notice', async () => ({
    noticeVersion: DPDP_NOTICE_VERSION,
    title: 'Privacy notice — AUreka prototype voice banking (SIMULATED)',
    summary:
      'This prototype processes your call to answer banking questions and check actions. ' +
      'Keypad verification digits go straight to the gateway and are never shown to the AI, spoken, or logged. ' +
      'You may decline or withdraw consent; automated processing then stops and you are offered a human handoff.',
    purposes: DPDP_CONSENT_PURPOSES,
    rights: [
      'Withdraw consent for future processing by recording a withdrawal or asking on the call.',
      'Request erasure of your transcript/analytics via the DPDP erasure endpoint.',
      'Ask the agent to transfer you to a human at any time.',
    ],
    retention:
      'Interaction transcripts/analytics expire after the 90-day retention TTL and are wiped on validated erasure. ' +
      'Masked security audit events and the hash chain are retained for chain integrity (see docs/DPIA-NOTE.md).',
    limits:
      'Prototype notice only — not a certified DPDP consent-manager flow and not legal advice.',
  }));

  // I07 agent-assist: human-agent disposition fed back onto the audit chain
  // (operator role required; ticket refs are masked HO-#### ids only).
  app.post<{ Body: { ticket?: unknown; disposition?: unknown } }>(
    '/api/handoffs/disposition',
    { preHandler: requireOperator },
    async (req, reply) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const ticket = typeof body.ticket === 'string' ? body.ticket : '';
      if (!/^HO-\d+$/.test(ticket)) {
        return reply.code(400).send({ error: 'INVALID_DISPOSITION_REQUEST', message: 'ticket must be a masked handoff reference (HO-<digits>).' });
      }
      if (typeof body.disposition !== 'string' || !(DISPOSITION_CODES as readonly string[]).includes(body.disposition)) {
        return reply.code(400).send({ error: 'INVALID_DISPOSITION_REQUEST', message: `disposition must be one of: ${DISPOSITION_CODES.join(', ')}.` });
      }
      const entry = orch.audit.append('SYSTEM', 'handoff_disposition', { ticket, disposition: body.disposition });
      return { ok: true, ticket, disposition: body.disposition, auditSeq: entry.seq };
    },
  );

  app.post<{ Body: { subjectRef?: unknown; granted?: unknown; purposes?: unknown; noticeVersion?: unknown; lang?: unknown } }>(
    '/api/privacy/consent',
    async (req, reply) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const granted = body.granted;
      if (typeof granted !== 'boolean') {
        return reply.code(400).send({ error: 'INVALID_CONSENT_REQUEST', message: 'granted must be a boolean.' });
      }
      if (body.noticeVersion !== DPDP_NOTICE_VERSION) {
        return reply.code(400).send({
          error: 'NOTICE_VERSION_MISMATCH',
          message: `noticeVersion must be the current notice version (${DPDP_NOTICE_VERSION}).`,
        });
      }
      if (body.lang !== undefined && body.lang !== 'en' && body.lang !== 'hi') {
        return reply.code(400).send({ error: 'INVALID_CONSENT_REQUEST', message: 'lang must be en or hi when supplied.' });
      }
      let purposes: string[] = [];
      if (body.purposes !== undefined) {
        if (!Array.isArray(body.purposes) || body.purposes.some((p) => typeof p !== 'string' || !VALID_CONSENT_PURPOSES.has(p))) {
          return reply.code(400).send({
            error: 'INVALID_CONSENT_REQUEST',
            message: `purposes must be a subset of: ${[...VALID_CONSENT_PURPOSES].join(', ')}.`,
          });
        }
        purposes = [...new Set(body.purposes as string[])];
      }
      if (granted && purposes.length === 0) {
        return reply.code(400).send({ error: 'INVALID_CONSENT_REQUEST', message: 'At least one purpose is required when granting consent.' });
      }
      const subjectRef = typeof body.subjectRef === 'string' && body.subjectRef.trim() ? body.subjectRef.trim() : null;
      const entry = orch.audit.append('SYSTEM', 'dpdp_consent_recorded', {
        customerPseudoId: subjectRef ? auditStore.pseudonymizeCustomer(subjectRef) : null,
        granted,
        purposes,
        noticeVersion: DPDP_NOTICE_VERSION,
        lang: typeof body.lang === 'string' ? body.lang : null,
      });
      return {
        ok: true,
        granted,
        purposes,
        noticeVersion: DPDP_NOTICE_VERSION,
        auditSeq: entry.seq,
        recordedAt: entry.ts,
      };
    },
  );

  app.delete<{ Params: { customerId: string } }>('/api/privacy/customer/:customerId', async (req, reply) => {
    const sessionHeader = req.headers['x-session-id'];
    const sessionId = typeof sessionHeader === 'string' ? sessionHeader.trim() : '';
    if (sessionId) await orch.ensureSessionLoaded(sessionId);
    // Cycle 24: a bare session id is public-ish knowledge (it rides snapshots);
    // self-service erasure additionally requires possession of that call's
    // token, exactly like every other per-call route.
    const verifiedSelf =
      !!sessionId &&
      callTokenValid(sessionId, req.headers['x-call-token']) &&
      orch.isCustomerVerifiedInSession(sessionId, req.params.customerId);
    const opEntry = authenticateOperator(req, operatorTokens);
    const fullOperator = opEntry?.role === 'operator';
    if (!fullOperator && !verifiedSelf) {
      return reply.code(403).send({
        error: 'FORBIDDEN',
        message: 'DPDP customer erasure requires valid operator authorization or an OTP-verified session presenting its call token for that customer.',
      });
    }
    const erasedRows = auditStore.eraseCustomerData(req.params.customerId);
    orch.forgetCaseForCustomer(req.params.customerId);
    orch.audit.append('SYSTEM', 'dpdp_customer_erased', {
      customerPseudoId: auditStore.pseudonymizeCustomer(req.params.customerId),
      erasedRows,
      authorizedVia: verifiedSelf ? 'verified_customer_session' : 'operator',
      operatorId: verifiedSelf ? null : (opEntry?.id ?? null),
    });
    return { ok: true, customerId: req.params.customerId, erasedRows };
  });
}
