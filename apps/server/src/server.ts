import 'dotenv/config';
import { buildApp } from './app.ts';

async function main() {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3001);
  const ctx = await buildApp({ logger: process.env.NODE_ENV !== 'test' });

  const shutdown = async () => {
    await ctx.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await ctx.app.listen({ host, port });
  console.log(`AUreka server listening on http://${host}:${port}`);
  if (!process.env.AUREKA_OPERATOR_TOKEN) {
    console.log('Dev operator token stored in data/.operator-dev-token (set AUREKA_OPERATOR_TOKEN to override).');
  }
}

main().catch((err) => {
  console.error('Failed to start AUreka server:', err);
  process.exit(1);
});
