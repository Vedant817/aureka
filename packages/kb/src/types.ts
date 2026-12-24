export type KbCategory = 'casa_td' | 'assets' | 'mf_hi_li' | 'rates_at_a_glance';

export interface KbChunk {
  id: string;
  category: KbCategory;
  docTitle: string;
  sourceFile: string;
  /** Public source URL this chunk was built from (prototype KB provenance). */
  sourceUrl?: string;
  /** Date (ISO) the public source was fetched. */
  fetchedAt?: string;
  asOf: string;
  isOfficial: boolean;
  text: string;
  keywords: string[];
  profileDependent: boolean;
  sanitizationFlags: string[];
}

export interface KbProvenance {
  sourceKind: 'SYNTHETIC_KB_SEED' | 'OFFICIAL_UC3_KB';
  loadedAt: string;
  chunkCount: number;
  flaggedChunks: number;
  categoriesPresent: KbCategory[];
}

export interface KbDialogueContext {
  product?:
    | 'fd'
    | 'rd'
    | 'savings'
    | 'current_account'
    | 'nri'
    | 'payments'
    | 'support'
    | 'digital'
    | 'loan'
    | 'card'
    | 'mf_hi_li';
  customerSegment?: 'senior_citizen' | 'general';
  tenure?: string;
  fdAmount?: number;
  /** FD callable qualification carried across follow-ups until explicitly changed. */
  fdNonCallable?: boolean;
}

export interface KbWhy {
  document: string;
  asOf: string;
  passage: string;
  conditions: {
    tenure?: string;
    segment?: string;
    amount?: number;
    nonCallable?: boolean;
  };
  conflicts?: string[];
}

export interface KbAnswerResult {
  answered: boolean;
  needsClarification?: boolean;
  clarifyPrompt?: { en: string; hi: string };
  needsTransfer?: boolean;
  transferDept?: 'deposits' | 'loans' | 'wealth_insurance' | 'cards_disputes';
  chunk?: KbChunk;
  score: number;
  why?: KbWhy;
  citation?: string;
  asOf?: string;
  speak: { en: string; hi: string };
  validation: {
    ok: boolean;
    ungroundedNumbers: string[];
    reason?: string;
  };
  updatedContext: KbDialogueContext;
}
