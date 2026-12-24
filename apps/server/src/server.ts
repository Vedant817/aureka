import 'dotenv/config';
import { buildApp, formatStartupBanner } from './app.ts';

// Log unhandled rejections; exit cleanly on uncaughtException rather than
// serving from an undefined process state.
process.on('unhandledRejection', (err: unknown) => {
  console.error('[aureka] unhandledRejection:', err instanceof Error ? err.stack ?? err.message : err);
});

async function main() {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3001);
  const devMode = process.argv.includes('--dev') || process.env.AUREKA_DEV_MODE === 'true';
  const ctx = await buildApp({
    devMode,
    logger: process.env.NODE_ENV !== 'test',
  });

  let shuttingDown = false;
  const shutdown = async (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const hardExit = setTimeout(() => process.exit(exitCode || 1), 10000);
    hardExit.unref?.();
    try {
      await ctx.close();
    } catch (err) {
      console.error('[aureka] error during shutdown:', err instanceof Error ? err.message : err);
      exitCode = exitCode || 1;
    } finally {
      clearTimeout(hardExit);
      process.exit(exitCode);
    }
  };
  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));
  process.on('uncaughtException', (err: unknown) => {
    console.error('[aureka] uncaughtException (shutting down):', err instanceof Error ? err.stack ?? err.message : err);
    void shutdown(1);
  });

  const address = await ctx.app.listen({ host, port });
  const banner = formatStartupBanner(address || `http://${host}:${port}`, ctx.getHealth(), devMode);
  console.log(banner);
  if (devMode) {
    console.log(
      '[DEV MODE] Explicit dev fallback enabled (--dev / AUREKA_DEV_MODE=true). Production starts require OPERATOR_TOKEN, OTP_SEED, and ANCHOR_SECRET.',
    );
  }
}

main().catch((err) => {
  console.error('Failed to start AUreka server:', err);
  process.exit(1);
});
