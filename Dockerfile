# AUreka one-command demo image. Build context = repo root.
#   docker compose up --build
# Judges: defaults to explicit dev mode + offline providers; no keys required.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/audit/package.json packages/audit/
COPY packages/bank/package.json packages/bank/
COPY packages/gateway/package.json packages/gateway/
COPY packages/kb/package.json packages/kb/
COPY packages/voice/package.json packages/voice/
COPY eval/benchmark/package.json eval/benchmark/
COPY eval/scenarios/package.json eval/scenarios/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.base.json tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
COPY eval ./eval
COPY scripts ./scripts
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
RUN apk add --no-cache wget
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps ./apps
COPY --from=build /app/packages ./packages
COPY --from=build /app/eval ./eval
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/package.json ./package.json
COPY .env.example ./.env.example
# S09: the app runs as the unprivileged `node` user (uid 1000, ships with
# node:22-alpine). Only /app/data is writable by it: it holds the SQLite DB
# (+ WAL), the usage ledger, the audit anchor ndjson, and the dev-mode token /
# anchor-secret files written beside the DB. Everything else stays root-owned
# read-only for the runtime user.
RUN mkdir -p /app/data && chown node:node /app/data
ENV NODE_ENV=development \
    AUREKA_DEV_MODE=true \
    SPEECH_PROVIDER=browser_local \
    LLM_PROVIDER=offline_deterministic \
    HOST=0.0.0.0 \
    PORT=3001 \
    AUREKA_DB_PATH=/app/data/aureka.db \
    AUREKA_USAGE_DB=/app/data/provider-usage.db \
    AUREKA_ANCHOR_PATH=/app/data/audit-anchor.ndjson
VOLUME ["/app/data"]
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --retries=5 CMD wget -qO- "http://127.0.0.1:${PORT:-3001}/ready" >/dev/null || exit 1
USER node
CMD ["node", "--no-warnings", "scripts/supervise.mjs", "--", "node", "--no-warnings", "apps/server/src/server.ts", "--dev"]
