// Word error rate for gold-labelled clips. Normalisation: NFC, lowercase, strip punctuation incl. Devanagari danda.
export const norm = (s) => s.normalize('NFC').toLowerCase().replace(/[.,!?;:"'()\[\]{}।|-]/g, ' ').split(/\s+/).filter(Boolean);
export function wer(ref, hyp) {
  const r = norm(ref), h = norm(hyp);
  if (!r.length) return h.length ? 1 : 0;
  const d = Array.from({ length: r.length + 1 }, (_, i) => [i, ...Array(h.length).fill(0)]);
  for (let j = 1; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++) for (let j = 1; j <= h.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
  return d[r.length][h.length] / r.length;
}
