const REMOVED_EXACT = new Set(['NODE_OPTIONS', 'NODE_ENV', 'TEST', 'VITEST']);

export function cleanEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      continue;
    }
    if (REMOVED_EXACT.has(key) || key.startsWith('VITEST_') || key.startsWith('TROMMEL_RECORD_')) {
      continue;
    }
    out[key] = value;
  }
  return out;
}
