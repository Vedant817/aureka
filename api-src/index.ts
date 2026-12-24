/**
 * Vercel serverless adapter for the AUreka Fastify app.
 *
 * The same buildApp() used by `npm start` runs here as a single function:
 * static web assets are served by Vercel from apps/web/dist, and /api/*
 * plus /ready are rewritten to this handler (see vercel.json).
 *
 * Deployment is DEMO-grade ephemeral: SQLite state lives under /tmp and is
 * lost on cold start; sessions are already in-memory. Set real secrets
 * (OPERATOR_TOKEN(S), OTP_SEED, ANCHOR_SECRET) in the Vercel project env and
 * leave AUREKA_DEV_MODE unset for anything beyond a demo deployment.
 */
import { buildApp, type AurekaAppContext } from '../apps/server/src/app.ts';

let ctxPromise: Promise<AurekaAppContext> | null = null;

function getContext(): Promise<AurekaAppContext> {
  if (!ctxPromise) {
    ctxPromise = buildApp({
      dbPath: process.env.AUREKA_DB_PATH || '/tmp/aureka.db',
      anchorPath: process.env.AUREKA_ANCHOR_PATH || '/tmp/aureka-anchor.ndjson',
      staticDir: null,
      devMode: process.env.AUREKA_DEV_MODE === 'true',
    }).catch((err) => {
      // Clear cached rejection so subsequent warm requests can retry init.
      ctxPromise = null;
      throw err;
    });
  }
  return ctxPromise;
}

export default async function handler(req: unknown, res: unknown): Promise<void> {
  const ctx = await getContext();
  await ctx.app.ready();
  const server = ctx.app.server as unknown as { emit: (event: string, ...args: unknown[]) => boolean };
  server.emit('request', req, res);
}
