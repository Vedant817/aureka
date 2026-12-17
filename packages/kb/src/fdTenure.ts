type Tenure = { months: number; days: number; text: string };

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20,
  ek: 1, do: 2, teen: 3, chaar: 4, char: 4, paanch: 5, panch: 5,
  chhah: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, terah: 13,
  chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19, bees: 20,
  pachas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
};
const NUMBER = `(?:\\d+|${Object.keys(NUMBER_WORDS).join('|')})`;
const PART = `(${NUMBER})[\\s-]*(years?|yrs?|months?|weeks?|days?|saal|mahine?|hafte?|saptah|साल|वर्ष|महीन[ाे]|हफ्त[ाे]|हफ़्त[ाे]|सप्ताह|दिन)`;
const TENURE_PATTERN = new RegExp(`(?<![\\p{L}\\p{N}.])${PART}(?:,?\\s+(?:and\\s+)?(${NUMBER})[\\s-]*(days?|दिन))?(?![\\p{L}\\p{N}])`, 'giu');

function readParts(text: string): Tenure[] {
  const input = text.normalize('NFKC').replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966));
  return [...input.matchAll(TENURE_PATTERN)].map(([text, amount, unit, extra]) => {
    const value = NUMBER_WORDS[amount.toLowerCase()] ?? Number(amount);
    const days = /^(?:day|दिन)/i.test(unit);
    const weeks = /^(?:week|haft|saptah|हफ्त|हफ़्त|सप्ताह)/i.test(unit);
    const years = /^(?:y|saal|साल|वर्ष)/i.test(unit);
    const extraDays = NUMBER_WORDS[extra?.toLowerCase()] ?? Number(extra ?? 0);
    return {
      months: days || weeks ? 0 : value * (years ? 12 : 1),
      days: (days ? value : weeks ? value * 7 : 0) + extraDays,
      text,
    };
  });
}

export function extractTenure(query: string): string | undefined {
  const period = readParts(query).at(-1);
  if (!period) return undefined;
  if (!period.months) return `${period.days} days`;
  if (period.days) return `${period.months} months ${period.days} days`;
  if (period.months % 12 !== 0) return `${period.months} months`;
  const years = period.months / 12;
  return `${years} ${years === 1 ? 'year' : 'years'}`;
}

// With no start date, compare conservatively where a duration in calendar months
// overlaps the same duration expressed in days. Equal calendar units stay exact.
function compare(a: Tenure, b: Tenure): -1 | 0 | 1 | undefined {
  const months = a.months - b.months;
  const days = a.days - b.days;
  if (!months) return days === 0 ? 0 : days < 0 ? -1 : 1;
  const min = days + Math.min(28 * months, 31 * months);
  const max = days + Math.max(28 * months, 31 * months);
  return min > 0 ? 1 : max < 0 ? -1 : undefined;
}

export function statedFdAmount(query: string): number | undefined {
  // B5: digit, word-number and compound Indian amounts ("do lakh",
  // "2 lakh 50 hazaar", "ek crore pachas hazaar", "1.5 crore").
  // Cycle 23: compounds may join with "aur"/"and"/"plus", and an explicitly
  // currency-marked bare amount ("₹250,000") outranks an unrelated "4K".
  const unitRe = /(crores?|cr|lakhs?|lacs?|hazaars?|thousands?|k)\b/i;
  const numRe = /(\d[\d,]*(?:\.\d+)?|[a-z\u0900-\u097F]+)/i;
  const phraseRe = new RegExp(`(?:₹\\s*|\\b(?:inr|rs\\.?|rupees)\\s*)?${numRe.source}\\s*(?:${unitRe.source})`, 'gi');
  interface Cand { value: number; start: number; end: number; currency: boolean }
  const cands: Cand[] = [];
  for (const m of query.matchAll(phraseRe)) {
    const rawNum = m[1];
    const unit = (m[2] ?? '').toLowerCase();
    const mult = AMOUNT_UNITS[unit];
    if (mult === undefined) continue;
    const value = /^\d/.test(rawNum)
      ? Number(rawNum.replace(/,/g, ''))
      : (NUMBER_WORDS[rawNum.toLowerCase()] ?? NUMBER_WORDS[rawNum]);
    if (value === undefined) continue;
    cands.push({
      value: value * mult,
      start: m.index,
      end: m.index + m[0].length,
      currency: /₹|^\s*(?:inr|rs\.?|rupees)\b/i.test(m[0]),
    });
  }
  const currencyCands = cands.filter((c) => c.currency);
  // An explicitly currency-marked bare amount outranks unit-only shorthand
  // elsewhere in the sentence ("₹250,000 ... 4K" means 250,000, not 4,000).
  // Cycle 24: "₹ 250,000" (space after the symbol) counts too.
  if (!currencyCands.length) {
    const bare = query.match(/(?:₹\s*|\b(?:inr|rs\.?|rupees)\s*)([\d,]+(?:\.\d+)?)/i);
    if (bare) return Number(bare[1]!.replace(/,/g, ''));
  }
  // Cycle 24: a compound may START currency-marked and continue bare
  // ("₹2 lakh aur 50 hazaar" = 250,000) — accumulate every following
  // adjacent candidate, not only currency-marked ones.
  const pool = currencyCands.length ? cands.slice(cands.indexOf(currencyCands[0]!)) : cands;
  if (pool.length) {
    let total = pool[0]!.value;
    let lastEnd = pool[0]!.end;
    for (const c of pool.slice(1)) {
      const gap = query.slice(lastEnd, c.start).trim().toLowerCase();
      if (!/^(and|aur|plus|\+|ya)?$/.test(gap)) break;
      total += c.value;
      lastEnd = c.end;
    }
    return total;
  }
  const match = query.match(/(?:₹\s*|\b(?:inr|rs\.?|rupees)\s*)([\d,]+(?:\.\d+)?)/i);
  return match ? Number(match[1]!.replace(/,/g, '')) : undefined;
}

function coversTableTenure(label: string, requested: Tenure): boolean {
  const [lower, upper, ...extra] = readParts(label);
  if (!lower || extra.length || !label.startsWith(lower.text)) return false;
  if (!upper) return compare(requested, lower) === 0 && label === lower.text;
  if (!label.endsWith(upper.text)) return false;

  const connector = label.slice(lower.text.length, label.lastIndexOf(upper.text)).trim();
  if (!/^to(?:\s+less than)?$|^[-–—]$/i.test(connector)) return false;
  const lowerComparison = compare(requested, lower);
  const upperComparison = compare(requested, upper);
  return (lowerComparison === 0 || lowerComparison === 1) &&
    (upperComparison === -1 || (upperComparison === 0 && !/less than/i.test(connector)));
}

function matchesFdColumn(
  label: string,
  senior: boolean,
  nonCallable: boolean,
  requireCallableTag = false,
): boolean {
  const norm = label.trim();
  const isNonCallableCol = /non-?\s*callable/i.test(norm);
  if (nonCallable !== isNonCallableCol) return false;
  if (senior) {
    return /^senior citizens?(?:\s*\(.+\)|\s+rate)?$/i.test(norm);
  }
  if (nonCallable) {
    return /^(?:regular|general)\s*\(.+\)$/i.test(norm);
  }
  const hasParen = /\s*\(.+\)$/.test(norm);
  if (hasParen) {
    return /^(?:regular|general)\s*\(.+\)$/i.test(norm) && /\bcallable\b|<\s*(?:inr\s*)?3\s*cr|for\s+amount\s*</i.test(norm);
  }
  return !requireCallableTag && /^(?:regular|general)(?:\s+rate)?$/i.test(norm);
}

const AMOUNT_UNITS: Record<string, number> = {
  crore: 10_000_000, crores: 10_000_000, cr: 10_000_000,
  lakh: 100_000, lakhs: 100_000, lac: 100_000, lacs: 100_000,
  hazaar: 1_000, hazaars: 1_000, thousand: 1_000, thousands: 1_000, k: 1_000,
};
const AMOUNT_MENTION_RE =
  /(?:\d+(?:\.\d+)?\s*(?:crores?|cr|lakhs?|lacs?|thousands?|k)\.?\s*(?:and\s*)?)+(?:\d+(?:\.\d+)?\.?)?|\d[\d,]*(?:\.\d+)?/gi;

function parseCompoundAmount(text: string): number | undefined {
  let total = 0;
  let matched = false;
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|thousands?|k)?/gi)) {
    const unit = (m[2] ?? '').toLowerCase();
    total += Number(m[1]) * (AMOUNT_UNITS[unit] ?? 1);
    matched = true;
  }
  return matched ? total : undefined;
}

interface AmountBounds { lower?: number; lowerExclusive?: boolean; upper?: number; upperExclusive?: boolean }

/** Bounds stated in a column label, e.g. "1 Crore 1 thousand to less than 3 Crore". */
function parseAmountBounds(label: string): AmountBounds | undefined {
  const mentions: { value: number; start: number; end: number }[] = [];
  for (const m of label.matchAll(AMOUNT_MENTION_RE)) {
    const value = parseCompoundAmount(m[0]);
    if (value !== undefined) mentions.push({ value, start: m.index, end: m.index + m[0].length });
  }
  if (!mentions.length) return undefined;
  if (mentions.length >= 2) {
    const connector = label.slice(mentions[0].end, mentions[1].start).trim().toLowerCase();
    const cm = connector.match(/^(?:to|[-–—])\s*(less than|<|below)?$/);
    if (cm) {
      return { lower: mentions[0].value, upper: mentions[1].value, upperExclusive: Boolean(cm[1]) };
    }
    return undefined;
  }
  const only = mentions[0];
  const prefix = label.slice(0, only.start).trim().toLowerCase();
  const suffix = label.slice(only.end).trim().toLowerCase();
  if (/(?:less than|<|below|under)\s*$/.test(prefix)) return { upper: only.value, upperExclusive: true };
  if (/(?:more than|greater than|above|over)\s*$/.test(prefix)) return { lower: only.value, lowerExclusive: true };
  if (/(?:up to|maximum|max\.?|<=)\s*$/.test(prefix)) return { upper: only.value };
  if (/^and\s+above\b|^onwards\b|^or\s+more\b/.test(suffix)) return { lower: only.value };
  return undefined;
}

function withinAmountBounds(amount: number, bounds: AmountBounds): boolean {
  if (bounds.lower !== undefined && (bounds.lowerExclusive ? amount <= bounds.lower : amount < bounds.lower)) return false;
  if (bounds.upper !== undefined && (bounds.upperExclusive ? amount >= bounds.upper : amount > bounds.upper)) return false;
  return true;
}

function delimitedRateExcerpts(text: string, requested: Tenure, senior: boolean, nonCallable = false, amount?: number): string[] {
  let header: string[] = [];
  let headerLine = -1;
  // A separate band row (Callable/Non-Callable parent bands above the header
  // row) means bare labels were NOT aligned under a band — gutter columns.
  let bandRowSeen = false;
  const excerpts: string[] = [];
  const lines = text.split('\n');
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx]!;
    // B09 proximity: a new product/section heading ends the current table.
    // Data rows below it must not inherit a previous table's column labels.
    const trimmed = line.trim();
    if (
      !line.includes('|') &&
      trimmed.length <= 78 &&
      /^(?:AU\s+[A-Z]|(?:Personal|Home|Vehicle|Gold|Education(?:al)?|Business)\s+Loans?\b|Fixed\s+Deposits?\b|Term\s+Deposits?\b|Savings\s+Accounts?\b|Credit\s+Cards?\b|Debit\s+Cards?\b|Mutual\s+Funds?\b|Deposit Accounts\b|Non-Resident|NRO\s*\(|NRE\s*\(|FCNR\b)/i.test(trimmed)
    ) {
      header = [];
      headerLine = -1;
      bandRowSeen = false;
      continue;
    }
    // Header association expires after a generous table length; distant
    // pipe rows are a different (unlabelled) table, not this header's rows.
    if (header.length > 0 && headerLine >= 0 && lineIdx - headerLine > 60) {
      header = [];
      headerLine = -1;
    }
    const cells = line.split('|').map((cell) => cell.trim());
    const tenureFirst = /\b(?:tenure|duration|period)\b/i.test(cells[0] ?? '');
    if (cells.length >= 2 && !tenureFirst && /\bcallable\b|non-?\s*callable/i.test(line)) bandRowSeen = true;
    if (cells.length < 2 || tenureFirst) {
      header = cells.length >= 2 ? cells : [];
      headerLine = cells.length >= 2 ? lineIdx : -1;
      continue;
    }
    if (cells.length !== header.length || !coversTableTenure(cells[0], requested)) continue;
    const regularCols = header.filter((h) => /^(?:regular|general)\b/i.test(h.trim())).length;
    const requireCallableTag =
      header.some((h) => /\bcallable\b|non-?\s*callable/i.test(h)) || regularCols > 1;
    const matching = header.flatMap((label, index) =>
      matchesFdColumn(label, senior, nonCallable, requireCallableTag) ? [index] : [],
    );
    if (matching.length !== 1) continue;
    const column = matching[0];
    const columnLabel = header[column].trim();
    // Gutter guard: a bare label under a separate band row sits in no band;
    // its cell must not be quoted as that segment's rate.
    if (bandRowSeen && !/\s*\(.+\)$/.test(columnLabel) &&
      (/^senior citizens?(?:\s+rate)?$/i.test(columnLabel) || /^(?:regular|general)(?:\s+rate)?$/i.test(columnLabel))) {
      continue;
    }
    if (amount !== undefined) {
      const bounds = parseAmountBounds(columnLabel);
      if (bounds && !withinAmountBounds(amount, bounds)) continue;
    }
    if (!/^\d+(?:\.\d+)?\s*%$/.test(cells[column])) continue;
    excerpts.push(`${cells[0]}: ${header[column]} ${cells[column]}.`);
  }
  return excerpts;
}

export function fdRateExcerpt(
  source: { text: string; docTitle: string },
  tenure: string,
  senior: boolean,
  amount?: number,
  nonCallable = false,
): string | undefined {
  const requested = readParts(tenure)[0];
  if (!requested) return undefined;
  const sourceTitle = source.docTitle;
  const seniorTable = /senior citizen/i.test(sourceTitle);
  const retailLimit = source.text.match(/(?:deposits|amounts)\s+(?:below|less than)\s+(INR\s+[\d,.]+\s*(?:crores?|lakhs?)?)/i)?.[1];
  const maximum = retailLimit ? statedFdAmount(retailLimit) : undefined;
  if (maximum !== undefined && amount !== undefined && amount >= maximum) return undefined;
  const condition = retailLimit ? ` (deposits below ${retailLimit})` : '';

  const combined = delimitedRateExcerpts(source.text, requested, senior, nonCallable, amount);
  if (combined.length > 0) {
    return combined.length === 1 ? `Published FD slab${condition}: ${combined[0]}` : undefined;
  }
  if (nonCallable) return undefined;

  const ranges = [...source.text.matchAll(/(?:^|[:;])\s*((\d+\s+(?:months?|days?)(?:\s+\d+\s+days?)?)\s+to\s+(less than\s+)?(\d+\s+(?:months?|days?)(?:\s+\d+\s+days?)?)\s+\d+(?:\.\d+)?\s*%)/gi)];
  if (ranges.length > 0) {
    if (senior !== seniorTable) return undefined;
    const applicable = ranges.filter(([, , lower, exclusive, upper]) => {
      const lowerComparison = compare(requested, readParts(lower)[0]);
      const upperComparison = compare(requested, readParts(upper)[0]);
      return (lowerComparison === 0 || lowerComparison === 1) && (upperComparison === -1 || (upperComparison === 0 && !exclusive));
    });
    if (applicable.length !== 1) return undefined;
    const eligibility = senior ? source.text.match(/Only resident Indian [^.]+\./i)?.[0] : undefined;
    return `Published annual FD slab${condition}: ${applicable[0][1]}.${eligibility ? ` ${eligibility}` : ''}`;
  }

  // Approved prose imports can state a single, explicitly labelled rate row.
  // Keep that form usable without assuming another paragraph applies to the period.
  const excerpts: string[] = [];
  for (const clause of source.text.split(/\n+|(?<=\.)\s+(?=[A-Z])/)) {
    const [period, ...others] = readParts(clause.replace(/\([^()]*\)/g, ''));
    if (!period || others.length || compare(requested, period) !== 0) continue;
    const labelled = clause.match(senior ? /senior citizens?\s*(?:rate\s*(?:is\s*)?)?[:=]?\s*\d+(?:\.\d+)?\s*%/i : /(?:regular|general)\s*(?:rate\s*(?:is\s*)?)?[:=]?\s*\d+(?:\.\d+)?\s*%/i);
    if (labelled) {
      excerpts.push(`${period.text}: ${labelled[0]}.`);
    } else if (/\d+(?:\.\d+)?\s*%/.test(clause) && (clause.match(/%/g) ?? []).length === 1 && senior === (seniorTable || /senior citizen/i.test(clause))) {
      excerpts.push(clause.trim());
    }
  }
  return excerpts.length === 1 ? excerpts[0] : undefined;
}
