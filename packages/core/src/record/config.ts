// Normalization and digest of Vitest's resolved root and project options (DECISIONS 64 item 4).
import { createHash } from 'node:crypto';

import { canonicalJson } from '../canonical-json.ts';
import { toRepoPath } from './path.ts';
import type { JsonValue } from './types.ts';

export const RUNNER_CONFIG_FRAME = 'trommel-runner-config-1';

/** Top-level option keys left out of the `runner-config` digest (DECISIONS 64 item 4). */
export const DIGEST_EXCLUDED: readonly string[] = [
  'include',
  'exclude',
  'project',
  'shard',
  'changed',
  'related',
  'maxWorkers',
  'minWorkers',
  'fileParallelism',
  'reporters',
  'outputFile',
  'silent',
  'ui',
  'api',
  'watch',
  'coverage',
  'cache',
  'cacheDir',
  // Vitest 3 and 4 copy `--reporter` into the resolved options under its own name.
  'reporter',
  // Vitest 5's positional filters.
  '_cliFilters',
];

/**
 * Vitest 5's resolved options that repeat others by name: `cliOptions`, the raw command line, and
 * `providedOptions`, which says which options the run gave. The exclusions hold inside them too.
 */
const REPEATING_KEYS: ReadonlySet<string> = new Set(['cliOptions', 'providedOptions']);

const EXCLUDED_KEYS: ReadonlySet<string> = new Set(DIGEST_EXCLUDED);

function normalize(value: unknown, root: string, seen: Set<object>): JsonValue {
  if (value === null || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const rel = toRepoPath(root, value);
    return rel === null ? value : { path: rel };
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : { number: String(value) };
  }
  if (typeof value === 'bigint') {
    return { bigint: String(value) };
  }
  if (typeof value === 'symbol') {
    return { symbol: String(value) };
  }
  if (typeof value === 'function') {
    return { function: true };
  }
  if (typeof value !== 'object') {
    return null;
  }
  if (seen.has(value)) {
    return { cycle: true };
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return Array.from(value, (item) => (item === undefined ? null : normalize(item, root, seen)));
    }
    if (value instanceof RegExp) {
      return { regexp: value.source, flags: value.flags };
    }
    if (value instanceof Date) {
      return { class: 'Date', time: Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString() };
    }
    if (value instanceof Map) {
      return {
        class: 'Map',
        entries: [...value.entries()].map(([k, v]) => [
          k === undefined ? null : normalize(k, root, seen),
          v === undefined ? null : normalize(v, root, seen),
        ]),
      };
    }
    if (value instanceof Set) {
      return {
        class: 'Set',
        values: [...value.values()].map((item) => (item === undefined ? null : normalize(item, root, seen))),
      };
    }
    if (value instanceof URL) {
      return { class: 'URL', href: normalize(value.href, root, seen) };
    }
    const proto: unknown = Object.getPrototypeOf(value);
    const isPlain = proto === Object.prototype || proto === null;
    const out: Record<string, JsonValue> = {};
    if (!isPlain) {
      const ctor = (value as { constructor?: { name?: unknown } }).constructor;
      const name = typeof ctor?.name === 'string' && ctor.name !== '' ? ctor.name : 'Object';
      out['class'] = name;
    }
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined && (isPlain || k !== 'class')) {
        out[k] = normalize(v, root, seen);
      }
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

/** Turn arbitrary resolved runner options into deterministic JSON, making paths under `root` repository-relative. */
export function normalizeConfigValue(value: unknown, root: string): JsonValue {
  return normalize(value, root, new Set());
}

function isPlainJsonObject(value: JsonValue | undefined): value is Readonly<Record<string, JsonValue>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isShuffleOn(shuffle: JsonValue | undefined): boolean {
  if (shuffle === true) {
    return true;
  }
  if (isPlainJsonObject(shuffle)) {
    return Object.values(shuffle).some((entry) => entry === true);
  }
  return false;
}

function stripExcluded(options: JsonValue): JsonValue {
  if (!isPlainJsonObject(options)) {
    return options;
  }
  const out: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(options)) {
    if (EXCLUDED_KEYS.has(key)) {
      continue;
    }
    if (key === 'sequence' && isPlainJsonObject(value) && !isShuffleOn(value['shuffle'])) {
      const { seed: _seed, ...rest } = value;
      // `--sequence.seed` alone, in `cliOptions`, leaves nothing to say.
      if (Object.keys(rest).length > 0) {
        out[key] = rest;
      }
      continue;
    }
    out[key] = REPEATING_KEYS.has(key) ? stripExcluded(value) : value;
  }
  return out;
}

/** SHA-256 of canonical JSON of `["trommel-runner-config-1", root, project]` with excluded options stripped. */
export function runnerConfigDigest(root: JsonValue, project: JsonValue): string {
  return createHash('sha256')
    .update(canonicalJson([RUNNER_CONFIG_FRAME, stripExcluded(root), stripExcluded(project)]))
    .digest('hex');
}
