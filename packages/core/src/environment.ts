// Environment components of the process that runs a test. They belong to a record (ADR-0005,
// DECISIONS 64 item 2) and are compared in the job that runs the test, never in the static map: a
// map is a function of the tree, the config and the engine only (ADR-0003, DECISIONS 28). Nothing
// under graph/, lex/, lockfile/, resolve/, select/, or smap/ may import this module.
import { createHash } from 'node:crypto';

/** Environment variables always included in a record, before `env.track` (DECISIONS 64). */
export const DEFAULT_TRACKED: readonly string[] = ['TZ', 'LANG', 'LC_ALL', 'NODE_ENV', 'NODE_OPTIONS'];

function tokenizeOptions(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let inToken = false;
  for (const ch of input) {
    if (quote !== null) {
      current += ch;
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      inToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = '';
        inToken = false;
      }
      continue;
    }
    current += ch;
    inToken = true;
  }
  if (inToken) {
    tokens.push(current);
  }
  return tokens;
}

function unquote(token: string): string {
  if (token.length >= 2 && ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'")))) {
    return token.slice(1, -1);
  }
  return token;
}

function stripPreload(raw: string, preload: string): string | null {
  const tokens = tokenizeOptions(raw);
  const kept: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token === '--import' && i + 1 < tokens.length && unquote(tokens[i + 1]!) === preload) {
      i++;
      continue;
    }
    if (token.startsWith('--import=') && unquote(token.slice('--import='.length)) === preload) {
      continue;
    }
    kept.push(token);
  }
  return kept.length === 0 ? null : kept.join(' ');
}

/**
 * Environment components: full Node version, OS and architecture, CI image, and each tracked
 * variable (`DEFAULT_TRACKED` then `track`, without duplicates). When `preload` is non-null, its
 * `--import` flag is stripped from `NODE_OPTIONS`.
 */
export function environment(
  track: readonly string[],
  proc: Pick<NodeJS.Process, 'versions' | 'platform' | 'arch' | 'env'> = process,
  preload: string | null = null,
): Record<string, string | null> {
  const env: Record<string, string | null> = {
    runtime: `node ${proc.versions.node}`,
    platform: `${proc.platform}-${proc.arch}`,
    image: proc.env['ImageOS'] ?? null,
  };
  const seen = new Set<string>();
  for (const name of [...DEFAULT_TRACKED, ...track]) {
    if (seen.has(name)) {
      continue;
    }
    seen.add(name);
    const raw = proc.env[name] ?? null;
    env[`env/${name}`] = name === 'NODE_OPTIONS' && raw !== null && preload !== null ? stripPreload(raw, preload) : raw;
  }
  return env;
}

/** The hash of one component; values are hashed so that what is stored never holds an environment value. */
export function envHash(value: string | null): string | null {
  return value === null ? null : createHash('sha256').update(value).digest('hex');
}

/** Map every component of an environment record through `envHash`. */
export function hashEnvironment(env: Readonly<Record<string, string | null>>): Record<string, string | null> {
  const hashed: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(env)) {
    hashed[key] = envHash(value);
  }
  return hashed;
}
