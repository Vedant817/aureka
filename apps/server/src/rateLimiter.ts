/**
 * Bounded per-key fixed/sliding window rate limiter for high-capacity serving.
 *
 * Uses a Map capped at `maxKeys` (evicting expired entries first, then oldest
 * insertion order) so traffic floods from spoofed IPs cannot exhaust memory.
 */
export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
}

export class BoundedRateLimiter {
  readonly limit: number;
  readonly windowMs: number;
  readonly maxKeys: number;
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(opts: { limit: number; windowMs?: number; maxKeys?: number }) {
    this.limit = Math.max(1, Math.floor(opts.limit));
    this.windowMs = Math.max(1000, opts.windowMs ?? 60_000);
    this.maxKeys = Math.max(100, opts.maxKeys ?? 10_000);
  }

  check(key: string, nowMs = Date.now()): RateLimitDecision {
    const existing = this.buckets.get(key);
    if (!existing || nowMs >= existing.resetAt) {
      this.evictIfFull(nowMs);
      this.buckets.set(key, { count: 1, resetAt: nowMs + this.windowMs });
      return {
        allowed: true,
        limit: this.limit,
        remaining: Math.max(0, this.limit - 1),
        retryAfterSec: 0,
      };
    }
    // Refresh insertion order for lightweight LRU behavior
    this.buckets.delete(key);
    existing.count += 1;
    this.buckets.set(key, existing);
    const allowed = existing.count <= this.limit;
    return {
      allowed,
      limit: this.limit,
      remaining: Math.max(0, this.limit - existing.count),
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }

  private evictIfFull(nowMs: number): void {
    if (this.buckets.size < this.maxKeys) return;
    for (const [k, v] of this.buckets) {
      if (nowMs >= v.resetAt) this.buckets.delete(k);
    }
    while (this.buckets.size >= this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }

  stats(): { trackedKeys: number; limit: number; windowMs: number; maxKeys: number } {
    return {
      trackedKeys: this.buckets.size,
      limit: this.limit,
      windowMs: this.windowMs,
      maxKeys: this.maxKeys,
    };
  }
}
