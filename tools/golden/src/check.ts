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

const UNCERTAIN = 'u:';

/**
 * The repository paths the importer depends on: its direct edges, and what `r:` and `c:` hubs lead
 * to. The files an `import.meta.glob` matches and the files below a `new URL(…, import.meta.url)`
 * directory are direct edges of the importer (the builder links the `g:` and `d:` nodes to nothing),
 * so they need no other kind. Never through an `f:`, `p:`, `g:`, `d:` or `u:` node.
 * When Trommel marks the importer uncertain, the set also holds `u:<file>`, which no path can equal
 * as a repository path of the importer; the checks that take only this set read it as "skip".
 */
export function evidenceOf(map: TrommelMap, file: string): Set<string> {
  const paths = new Set<string>();
  for (const key of reach(map, file)) {
    if (key.startsWith('f:')) {
      paths.add(key.slice(2));
    }
  }
  if (`${UNCERTAIN}${file}` in map.uncertain) {
    paths.add(`${UNCERTAIN}${file}`);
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

const skipped = (evidence: ReadonlySet<string>, file: string): boolean => evidence.has(`${UNCERTAIN}${file}`);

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
        report(site, 'missing');
      }
    } else if (site.kind === 'glob' || site.specifier === null) {
      if (!lexed.imports.some((r) => r.specifier === null)) {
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

export function checkResolution(file: string, scan: SiteScan, landings: readonly (readonly Landing[])[], evidence: ReadonlySet<string>): Disagreement[] {
  if (skipped(evidence, file)) {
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

export function checkConfigs(file: string, configs: readonly string[], evidence: ReadonlySet<string>): Disagreement[] {
  if (skipped(evidence, file)) {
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

export function checkPackages(file: string, scan: SiteScan, landings: readonly (readonly Landing[])[], map: TrommelMap): Disagreement[] {
  if (`${UNCERTAIN}${file}` in map.uncertain) {
    return [];
  }
  let reached: boolean | undefined;
  const found: Disagreement[] = [];
  scan.sites.forEach((site, i) => {
    if (site.specifier === null || !isBare(site.specifier) || (landings[i] ?? []).length > 0) {
      return;
    }
    reached ??= [...reach(map, file)].some((key) => key.startsWith('p:'));
    if (!reached) {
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
const DECLARATION = /\.d\.(?:ts|mts|cts)$/;

/** By extension, never through `isLexed` (§7.2): a file the builder skipped has no `c:` hub and is reported. */
export function pickFiles(paths: readonly string[]): string[] {
  return paths.filter((path) => PICKED.test(path) && !DECLARATION.test(path));
}
