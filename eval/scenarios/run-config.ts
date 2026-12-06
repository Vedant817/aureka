export function scenarioProvider(args: string[], env: Record<string, string | undefined> = {}): { regression: boolean; provider: 'groq' | 'ollama' } {
  const regression = args.includes('--regression');
  const provider = args.find((v) => v.startsWith('--provider='))?.slice('--provider='.length) ?? (regression ? env.LLM_PROVIDER ?? 'groq' : 'ollama');
  if (provider !== 'ollama' && provider !== 'groq') throw new Error('Unsupported scenario provider; choose groq or ollama.');
  if (!regression && provider !== 'ollama') throw new Error('Frozen first execution is already reserved; provider comparisons require --regression.');
  return { regression, provider };
}

export function hasScenarioCapacity(used: number, maximum: number, needed: number) {
  return [used, maximum, needed].every((v) => Number.isSafeInteger(v) && v >= 0) && used + needed <= maximum;
}
