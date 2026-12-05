import 'dotenv/config';
import { buildApp, formatStartupBanner } from './app.ts';

async function main() {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3001);
  const devMode = process.argv.includes('--dev') || process.env.AUREKA_DEV_MODE === 'true';
  const ctx = await buildApp({
    devMode,
    logger: process.env.NODE_ENV !== 'test',
  });

  const shutdown = async () => {
    await ctx.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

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
