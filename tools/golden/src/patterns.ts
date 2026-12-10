// Counts of the patterns that are known gaps in Trommel, each of which can skip a test (spec §6). A
// count shows where a fix will change a golden graph, and makes a regression visible in the summary diff.

import { posix } from 'node:path';
import type { TrommelMap, Vfs } from '@trommel/core';
import type { SiteScan } from './oracle/sites.ts';

/** Counts of the known-gap patterns found in a repository. */
export interface Patterns {
  readonly unlexedImports: number;
  readonly fileLinks: number;
  readonly createRequireSites: number;
  readonly globBars: number;
  readonly shadowedWorkspaces: number;
}

/** File types Trommel does not lex, so an import of one is never followed. */
const UNLEXED = /\.(?:vue|svelte|astro|mdx|css|scss|sass|less|styl)$/;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const isUnlexed = (specifier: string): boolean => UNLEXED.test(specifier.replace(/[?#].*$/s, ''));

/**
 * The `file:` values of a package.json's dependency fields that point outside every member directory.
 * Since DECISIONS 50 the map follows each to its directory, so the count says where a review looks.
 */
function fileLinksIn(path: string, text: string | null, memberDirs: ReadonlySet<string>): number {
  let json: unknown;
  try {
    json = JSON.parse(text ?? '');
  } catch {
    return 0;
  }
  if (!isRecord(json)) {
    return 0;
  }
  const dir = posix.dirname(path) === '.' ? '' : posix.dirname(path);
  let count = 0;
  for (const field of DEPENDENCY_FIELDS) {
    const declared = json[field];
    if (!isRecord(declared)) {
      continue;
    }
    for (const value of Object.values(declared)) {
      if (typeof value !== 'string' || !value.startsWith('file:')) {
        continue;
      }
      const target = posix.normalize(posix.join(dir, value.slice('file:'.length)));
      const normal = target === '.' ? '' : target.replace(/\/$/, '');
      count += memberDirs.has(normal) ? 0 : 1;
    }
  }
  return count;
}

const PNPM = 'p:pnpm:';
const YARN = 'p:yarn:';
const NPM = 'p:npm:';

/**
 * The names the map holds as an installed copy rather than a workspace link, by the lockfile the map
 * was built from. For pnpm and yarn that is an entry `p:pnpm:<id>` or `p:yarn:<id>` that is not a name
 * node (ends in `@*`), pnpm's own document (`#env`) or a Berry workspace (`<name>@workspace:<dir>`).
 * Their `p:npm:` lookups are never read: a root lookup of a linked member carries the sha256 of its
 * name node, not a `link:` hash. For npm it is a location `p:npm:<dir>/node_modules/<name>` whose hash
 * is not `link:<dir>` and not null (a name nothing installs). An unparseable or absent lockfile gives none.
 */
function installedNames(map: TrommelMap): Set<string> {
  const names = new Set<string>();
  const kind = map.lockfile.kind;
  const prefix = kind === 'pnpm' ? PNPM : kind === 'yarn-berry' || kind === 'yarn-classic' ? YARN : null;
  for (const [key, hash] of Object.entries(map.nodes)) {
    if (prefix !== null && key.startsWith(prefix)) {
      const id = key.slice(prefix.length);
      if (id !== '#env' && !id.endsWith('@*') && !id.includes('@workspace:')) {
        names.add(nameOfId(id));
      }
    } else if (kind === 'npm' && key.startsWith(NPM) && hash !== null && !hash.startsWith('link:')) {
      const at = key.lastIndexOf('node_modules/');
      if (at >= 0) {
        names.add(key.slice(at + 'node_modules/'.length));
      }
    }
  }
  return names;
}

/** The root package.json's name, or null. Trommel's resolver claims it as a workspace at the root
 * whether or not an install links it, so it can be shadowed like any member's (M6, probe 6). Since
 * DECISIONS 46 every bare import of such a name also has the edge of the lockfile's lookup, so the
 * count says where a review looks, not where the map has a gap. */
function rootName(tree: Vfs): string | null {
  let json: unknown;
  try {
    json = JSON.parse(tree.read('package.json') ?? '');
  } catch {
    return null;
  }
  const name = isRecord(json) ? json['name'] : undefined;
  return typeof name === 'string' && name !== '' ? name : null;
}

/** `@scope/x@…` → `@scope/x`; `x@…` → `x`. */
function nameOfId(id: string): string {
  const slash = id.indexOf('/');
  const at = id.startsWith('@') ? (slash < 0 ? -1 : id.indexOf('@', slash + 1)) : id.indexOf('@');
  return at < 0 ? id : id.slice(0, at);
}

export function knownGapPatterns(sites: ReadonlyMap<string, SiteScan>, tree: Vfs, members: ReadonlyMap<string, string>, map: TrommelMap): Patterns {
  let unlexedImports = 0;
  let createRequireSites = 0;
  let globBars = 0;
  for (const scan of sites.values()) {
    for (const site of scan.sites) {
      if (site.viaCreateRequire === true) {
        createRequireSites++;
      }
      if (site.kind === 'glob') {
        globBars += site.patterns?.some((pattern) => pattern.includes('|')) === true ? 1 : 0;
      } else if (site.kind !== 'url' && site.specifier !== null && isUnlexed(site.specifier)) {
        unlexedImports++;
      }
    }
  }

  const memberDirs = new Set(members.values());
  let fileLinks = 0;
  for (const path of tree.files()) {
    if (path === 'package.json' || path.endsWith('/package.json')) {
      fileLinks += fileLinksIn(path, tree.read(path), memberDirs);
    }
  }

  const installed = installedNames(map);
  const root = rootName(tree);
  // The members' names and the root's, once each: a root that is also a member counts once.
  const names = new Set([...members.keys(), ...(root === null ? [] : [root])]);
  let shadowedWorkspaces = 0;
  for (const name of names) {
    shadowedWorkspaces += installed.has(name) ? 1 : 0;
  }
  return { unlexedImports, fileLinks, createRequireSites, globBars, shadowedWorkspaces };
}
