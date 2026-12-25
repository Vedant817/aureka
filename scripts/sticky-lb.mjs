import http from 'node:http';
import net from 'node:net';
import { gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

/**
 * Minimal session-affinity (sticky) reverse proxy for AUreka instances.
 *
 * Dialogue sessions, call tokens, WS streams and in-process locks are
 * process-local (see docs/DUAL-PROVIDER-ARCH.md), so every request for a
 * given session MUST land on the instance that owns it. Affinity key =
 * session id parsed from /api/call/:id/... or /ws/call/:id... paths
 * (stable-djb2 hash -> instance). Session-less routes (/api/call/start,
 * /api/health) round-robin; the per-call routes that follow always carry
 * the session id, so affinity holds for the whole call incl. WebSocket
 * upgrades. Wrong-instance access fails cleanly (404/401) — never
 * silently served by a non-owner.
 *
 * CLI: AUREKA_INSTANCES=http://127.0.0.1:3001,http://127.0.0.1:3002 \
 *      LB_PORT=3100 node scripts/sticky-lb.mjs
 */
export function sessionKeyFromPath(url) {
  const m = String(url).match(/\/(?:api|ws)\/call\/([^/?]+)/);
  if (!m || m[1] === 'start') return null;
  return m[1];
}

export function hashKey(key) {
  // SHA-256 based (uniform for sequential ids; djb2 mod-small skewed badly
  // in the 21 Dec multi-instance load test: 58 vs 368 requests).
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (h * 31 + key.charCodeAt(i)) >>> 0;
    h ^= h << 13; h = (h ^ (h >>> 17)) >>> 0; h ^= h << 5; h >>>= 0;
  }
  return h;
}

export function pickInstanceIndex(instances, url, rrCounter, affinity) {
  const key = sessionKeyFromPath(url);
  if (key) {
    const learned = affinity?.get(key);
    if (learned !== undefined) return learned;
    return hashKey(key) % instances.length;
  }
  const idx = rrCounter.value % instances.length;
  rrCounter.value++;
  return idx;
}

export function startStickyLb(instances, { host = '127.0.0.1', port = 0, learnAffinity = true, perSessionPerMin = 0 } = {}) {
  const targets = instances.map((u) => new URL(u));
  const rr = { value: 0 };
  const stats = targets.map(() => ({ requests: 0, upgrades: 0 }));
  // Learned affinity: session creation is round-robin (no id in request),
  // so the LB records sessionId -> instance from start responses and
  // routes every later per-call request (incl. WS upgrades) to the owner.
  const affinity = new Map();
  // Optional per-caller bucket at the LB layer (25 Dec 2026): bounds one
  // abusive session without touching others behind the same proxy/NAT.
  // Fixed 60s window per session key; 0 (default) disables.
  const sessionBuckets = new Map();
  const sessionRateLimited = (key) => {
    if (!(perSessionPerMin > 0) || !key) return null;
    const now = Date.now();
    let bucket = sessionBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      if (sessionBuckets.size > 10000) {
        for (const [k, v] of sessionBuckets) if (now >= v.resetAt) sessionBuckets.delete(k);
      }
      bucket = { count: 0, resetAt: now + 60_000 };
      sessionBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count <= perSessionPerMin) return null;
    return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  };
  const learn = (sessionId, idx) => {
    if (affinity.size > 100000) {
      const oldest = affinity.keys().next().value;
      if (oldest !== undefined) affinity.delete(oldest);
    }
    affinity.set(sessionId, idx);
  };
  const server = http.createServer((req, res) => {
    const retryAfter = sessionRateLimited(sessionKeyFromPath(req.url ?? ''));
    if (retryAfter !== null) {
      res.writeHead(429, { 'content-type': 'application/json', 'retry-after': String(retryAfter) });
      res.end(JSON.stringify({ error: 'RATE_LIMITED', message: `Too many requests for this call. Try again in ${retryAfter}s.`, retryAfterSec: retryAfter }));
      return;
    }
    // learnAffinity=false (shared-session mode): pure round-robin, any
    // instance may serve any session via the shared session store.
    const idx = learnAffinity ? pickInstanceIndex(targets, req.url ?? '/', rr, affinity) : (rr.value++ % targets.length);
    stats[idx].requests++;
    const target = targets[idx];
    const isStart = learnAffinity && req.method === 'POST' && (req.url ?? '').startsWith('/api/call/start');
    const proxyReq = http.request(
      {
        host: target.hostname,
        port: target.port,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: target.host },
      },
      (proxyRes) => {
        if (isStart && proxyRes.statusCode === 200) {
          const chunks = [];
          proxyRes.on('data', (c) => chunks.push(c));
          proxyRes.on('end', () => {
            const body = Buffer.concat(chunks);
            try {
              // Start responses are gzip-compressed by the server (>1KB);
              // decompress only for affinity learning, forward bytes as-is.
              const plain = proxyRes.headers['content-encoding'] === 'gzip' ? gunzipSync(body) : body;
              const parsed = JSON.parse(plain.toString('utf8'));
              const sid = parsed?.snapshot?.sessionId;
              if (typeof sid === 'string') learn(sid, idx);
            } catch { /* non-JSON start response: affinity falls back to hash */ }
            const headers = { ...proxyRes.headers };
            delete headers['transfer-encoding'];
            headers['content-length'] = String(body.length);
            res.writeHead(proxyRes.statusCode ?? 502, headers);
            res.end(body);
          });
          return;
        }
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res);
        if (req.method === 'DELETE') {
          const key = sessionKeyFromPath(req.url ?? '');
          if (key) affinity.delete(key);
        }
      },
    );
    proxyReq.on('error', (err) => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'LB_UPSTREAM_ERROR', message: String(err?.message ?? err) }));
    });
    req.pipe(proxyReq);
  });
  server.on('upgrade', (req, socket, head) => {
    const idx = learnAffinity ? pickInstanceIndex(targets, req.url ?? '/', rr, affinity) : (rr.value++ % targets.length);
    stats[idx].upgrades++;
    const target = targets[idx];
    const upstream = net.connect(Number(target.port), target.hostname, () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      }
      upstream.write(lines.join('\r\n') + '\r\n\r\n');
      if (head?.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const address = server.address();
      resolve({
        server,
        url: `http://${host}:${address.port}`,
        stats,
        affinity,
        sessionBuckets,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const instances = (process.env.AUREKA_INSTANCES ?? 'http://127.0.0.1:3001').split(',').map((s) => s.trim()).filter(Boolean);
  const lb = await startStickyLb(instances, { port: Number(process.env.LB_PORT ?? 3100), learnAffinity: process.env.AUREKA_LB_MODE !== 'roundrobin' });
  console.log(`sticky-lb ${lb.url} -> ${instances.join(', ')}`);
}
