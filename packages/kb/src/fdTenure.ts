type Tenure = { months: number; days: number; text: string };

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20,
  ek: 1, do: 2, teen: 3, chaar: 4, char: 4, paanch: 5, panch: 5,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5,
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
  const match = query.match(/(?:₹|\b(?:inr|rs\.?|rupees)\s*)([\d,]+(?:\.\d+)?)(?:\s*(crores?|lakhs?))?|\b([\d,]+(?:\.\d+)?)\s*(crores?|lakhs?)\b/i);
  if (!match) return undefined;
  const amount = Number((match[1] ?? match[3]).replace(/,/g, ''));
  const unit = (match[2] ?? match[4] ?? '').toLowerCase();
  return amount * (unit.startsWith('crore') ? 10_000_000 : unit.startsWith('lakh') ? 100_000 : 1);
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

function delimitedRateExcerpts(text: string, requested: Tenure, senior: boolean, nonCallable = false): string[] {
  let header: string[] = [];
  const excerpts: string[] = [];
  for (const line of text.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 2 || /\b(?:tenure|duration|period)\b/i.test(cells[0])) {
      header = cells.length >= 2 ? cells : [];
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

  const combined = delimitedRateExcerpts(source.text, requested, senior, nonCallable);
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
