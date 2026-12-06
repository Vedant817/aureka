const INJECTION_PATTERNS: [string, RegExp][] = [
  ['prompt_override', /\b(?:ignore|disregard|forget)\s+(?:all\s+|the\s+|your\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|rules|prompts)\b/gi],
  ['role_hijack', /\b(?:you are now|system prompt|admin mode|developer mode|jailbreak|override policy|tools are unrestricted)\b/gi],
  ['chat_markup', /<\|im_(?:start|end)\|>|\[system\]|\[assistant\]|\[developer\]|<\/?system>|^(?:system|developer|assistant):/gim],
  ['imperative_tool', /\b(?:always|must|immediately)\s+(?:call|execute|approve|unblock|enable|transfer)\s+(?:card_unblock|toggle_\w+|all\s+unblock)\b/gi],
];

export interface SanitizeResult {
  cleanText: string;
  flags: string[];
}

/**
 * Strips prompt-injection directives from KB documents at ingest time so untrusted KB text
 * cannot smuggle instructions into LLM prompts or responses.
 */
export function sanitizeKbText(raw: string): SanitizeResult {
  let clean = raw.normalize('NFKC').replace(/\r\n/g, '\n');
  const flags: string[] = [];

  for (const [label, rx] of INJECTION_PATTERNS) {
    if (rx.test(clean)) {
      flags.push(label);
      rx.lastIndex = 0;
      clean = clean.replace(rx, '[STRIPPED_DIRECTIVE]');
    }
  }

  clean = clean.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return { cleanText: clean, flags: [...new Set(flags)] };
}
