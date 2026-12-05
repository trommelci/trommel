// The five containment checks (spec §7.2). Each is a pure function over data: what the oracle found
// must be in Trommel's graph, or the importer must be uncertain. What the graph has beyond it is
// never a failure. A check never reads a file that Trommel marks uncertain.

import { isBuiltin } from 'node:module';
import { isHub } from '@trommel/core';
import type { LexResult, TrommelMap } from '@trommel/core';
import type { Landing } from './oracle/resolve.ts';
import type { Site, SiteScan } from './oracle/sites.ts';

export type CheckName = 'imports' | 'resolution' | 'configs' | 'packages' | 'tests';

export interface Disagreement {
  readonly check: CheckName;
  readonly file: string;
  readonly line: number;
  readonly specifier: string | null;
  /** `node16`, or `node16 without paths`; `url` and `glob` for those landings. */
  readonly mode?: string;
  readonly expected?: string;
  readonly detail: string;
}

/**
 * The repository paths the importer depends on: its direct edges, and what `r:` and `c:` hubs lead
 * to. The files an `import.meta.glob` matches and the files below a `new URL(…, import.meta.url)`
 * directory are direct edges of the importer (the builder links the `g:` and `d:` nodes to nothing),
 * so they need no other kind. Never through an `f:`, `p:`, `g:`, `d:` or `u:` node.
 */
export function evidenceOf(map: TrommelMap, file: string): Set<string> {
  const paths = new Set<string>();
  for (const key of reach(map, file)) {
    if (key.startsWith('f:')) {
      paths.add(key.slice(2));
    }
  }
  return paths;
}

/** Every node the importer reaches by a direct edge or through hubs, never through anything else. */
function reach(map: TrommelMap, file: string): Set<string> {
  const found = new Set<string>();
  const queue = [`f:${file}`];
  const hubs = new Set<string>();
  for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
    for (const to of Object.keys(map.edges[key] ?? {})) {
      found.add(to);
      if (isHub(to) && !hubs.has(to)) {
        hubs.add(to);
        queue.push(to);
      }
    }
  }
  return found;
}

const sameLength = (scan: SiteScan, landings: readonly unknown[]): void => {
  if (landings.length !== scan.sites.length) {
    throw new Error(`${landings.length} landings for ${scan.sites.length} sites`);
  }
};

const compareStrings = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const samePatterns = (a: readonly string[], b: readonly string[]): boolean => {
  const left = [...a].sort(compareStrings);
  const right = [...b].sort(compareStrings);
  return left.length === right.length && left.every((pattern, i) => pattern === right[i]);
};

export function checkImports(file: string, scan: SiteScan, lexed: LexResult): Disagreement[] {
  if (lexed.uncertain || scan.parseErrors > 0) {
    return [];
  }
  const found: Disagreement[] = [];
  const report = (site: Site, detail: string): void => {
    found.push({ check: 'imports', file, line: site.line, specifier: site.specifier, detail });
  };
  for (const site of scan.sites) {
    if (site.kind === 'glob' && site.patterns !== null && site.patterns !== undefined) {
      const patterns = site.patterns;
      const hit = lexed.imports.some((r) => r.kind === 'glob' && r.patterns !== null && r.patterns !== undefined && samePatterns(r.patterns, patterns));
      if (!hit) {
        found.push({ check: 'imports', file, line: site.line, specifier: null, expected: [...patterns].sort(compareStrings).join(' | '), detail: 'missing' });
      }
    } else if (site.kind === 'glob' || site.specifier === null) {
      // A literal glob has a null specifier too, but resolves as a file: only a record the resolver
      // leaves unresolved can stand for a non-literal load.
      const hit = lexed.imports.some((r) => r.typeOnly !== true && (r.kind === 'glob' ? r.patterns === null : r.specifier === null));
      if (!hit) {
        report(site, 'non-literal');
      }
    } else {
      const records = lexed.imports.filter((r) => r.specifier === site.specifier);
      if (records.length === 0) {
        report(site, 'missing');
      } else if (records.every((r) => r.typeOnly === true)) {
        report(site, 'type-only');
      }
    }
  }
  return found;
}

const modeName = (landing: Landing): string => (landing.mode === 'url' || landing.mode === 'glob' ? landing.mode : landing.paths ? landing.mode : `${landing.mode} without paths`);

export function checkResolution(file: string, scan: SiteScan, landings: readonly (readonly Landing[])[], evidence: ReadonlySet<string>, uncertain: boolean): Disagreement[] {
  sameLength(scan, landings);
  if (uncertain) {
    return [];
  }
  const found: Disagreement[] = [];
  scan.sites.forEach((site, i) => {
    for (const landing of landings[i] ?? []) {
      if (landing.file !== file && !evidence.has(landing.file)) {
        found.push({ check: 'resolution', file, line: site.line, specifier: site.specifier, mode: modeName(landing), expected: landing.file, detail: 'not reached' });
      }
    }
  });
  return found;
}

export function checkConfigs(file: string, configs: readonly string[], evidence: ReadonlySet<string>, uncertain: boolean): Disagreement[] {
  if (uncertain) {
    return [];
  }
  return configs
    .filter((config) => !evidence.has(config))
    .map((config) => ({ check: 'configs', file, line: 0, specifier: null, expected: config, detail: 'not reached' }));
}

/** Not relative, not absolute, not a URL scheme, not a builtin. */
const isBare = (specifier: string): boolean =>
  !specifier.startsWith('./') && !specifier.startsWith('../') && specifier !== '.' && specifier !== '..' && !specifier.startsWith('/') &&
  !/^[^/]*:/.test(specifier) && !isBuiltin(specifier);

/** The package a bare specifier names: `@a/b` or `a`, before any subpath. */
const packageName = (specifier: string): string => {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
};

/** The `p:` keys of the npm lookups and locations, and of the pnpm and yarn entries, for one package. */
const isPackageKey = (key: string, name: string): boolean =>
  (key.startsWith('p:npm:') && (key === `p:npm:node_modules/${name}` || key.endsWith(`/node_modules/${name}`))) ||
  key.startsWith(`p:pnpm:${name}@`) ||
  key.startsWith(`p:yarn:${name}@`);

export function checkPackages(file: string, scan: SiteScan, landings: readonly (readonly Landing[])[], map: TrommelMap): Disagreement[] {
  sameLength(scan, landings);
  if (`u:${file}` in map.uncertain) {
    return [];
  }
  const keys = reach(map, file);
  // A lockfile Trommel cannot read is linked as a file, and that is the package edge it can give.
  const lockfile = map.lockfile.kind === 'unparseable' && map.lockfile.paths.some((path) => keys.has(`f:${path}`));
  const found: Disagreement[] = [];
  scan.sites.forEach((site, i) => {
    if (site.kind === 'url' || site.specifier === null || !isBare(site.specifier) || landings[i]!.length > 0) {
      return;
    }
    const name = packageName(site.specifier);
    if (!lockfile && ![...keys].some((key) => isPackageKey(key, name))) {
      found.push({ check: 'packages', file, line: site.line, specifier: site.specifier, detail: 'no package edge' });
    }
  });
  return found;
}

export function checkTests(matched: readonly string[], map: TrommelMap): Disagreement[] {
  const tests = new Set(map.tests);
  return matched
    .filter((file) => !tests.has(file))
    .map((file) => ({ check: 'tests', file, line: 0, specifier: null, detail: 'not a test' }));
}

const PICKED = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const DECLARATION = /\.d\.(?:[^/]*\.)?[cm]?ts$/;

/** By extension, never through `isLexed` (§7.2): a file the builder skipped has no `c:` hub and is reported. */
export function pickFiles(paths: readonly string[]): string[] {
  return paths.filter((path) => PICKED.test(path) && !DECLARATION.test(path));
}
