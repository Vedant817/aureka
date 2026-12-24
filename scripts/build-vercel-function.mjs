/**
 * Bundles api-src/index.ts (Fastify app adapter) into api/index.js — a
 * single self-contained ESM function for Vercel. The remote builder does
 * not trace bare .ts workspace imports, so the committed/generated
 * api/index.js is what runs. @aws-sdk/client-s3 stays external: it is an
 * optional unzipper peer only reached on the S3 code path, never at
 * bundle import time. The createRequire banner lets CJS deps (fastify
 * plugins) use require() inside the ESM bundle.
 */
import { build } from 'esbuild';

await build({
  entryPoints: ['api-src/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  external: ['@aws-sdk/client-s3'],
  minifyWhitespace: true,
  legalComments: 'none',
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  outfile: 'api/index.js',
  logLevel: 'info',
});
