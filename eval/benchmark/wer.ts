export function normalizeForWer(s: string): string[] {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.,!?;:"'()\[\]{}।|-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function computeWer(ref: string, hyp: string): number {
  const r = normalizeForWer(ref);
  const h = normalizeForWer(hyp);
  if (!r.length) return h.length ? 1 : 0;
  const d: number[][] = Array.from({ length: r.length + 1 }, (_, i) => [i, ...Array<number>(h.length).fill(0)]);
  for (let j = 1; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++) {
    for (let j = 1; j <= h.length; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1),
      );
    }
  }
  return d[r.length][h.length] / r.length;
}

/** Wilson score 95% confidence interval for binomial proportions. */
export function wilson95(k: number, n: number): { pct: number; lowPct: number; highPct: number } {
  if (n <= 0) return { pct: 0, lowPct: 0, highPct: 0 };
  const z = 1.96;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const radius = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return {
    pct: +(p * 100).toFixed(1),
    lowPct: +(Math.max(0, center - radius) * 100).toFixed(1),
    highPct: +(Math.min(1, center + radius) * 100).toFixed(1),
  };
}

export function percentile(nums: number[], p: number): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return +sorted[idx].toFixed(2);
}
