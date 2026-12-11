/**
 * IST clock helper. Git Bash on this PC ignores TZ=Asia/Kolkata (times came out UTC),
 * which mislabelled 11 Dec timestamps. Always derive IST via Intl with explicit timeZone.
 */
export function istParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value);
  return {
    year: get('year'), month: get('month'), day: get('day'),
    hour: get('hour'), minute: get('minute'), second: get('second'),
  };
}

export function formatIST(date = new Date()) {
  const p = istParts(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)} IST`;
}

export function nowIST() {
  return formatIST(new Date());
}
