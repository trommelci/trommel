// Counts of the patterns that are known gaps in Trommel, each of which can skip a test (spec §6). A
// count shows where a fix will change a golden graph, and makes a regression visible in the summary diff.

import { posix } from 'node:path';
import type { TrommelMap, Vfs } from '@trommel/core';
import type { SiteScan } from './oracle/sites.ts';

/** Counts of the known-gap patterns found in a repository. */
export interface Patterns {
  readonly unlexedImports: number;
  readonly fileLinks: number;
  readonly createRequire: number;
  readonly globBars: number;
  readonly shadowedWorkspaces: number;
}

/** File types Trommel does not lex, so an import of one is never followed. */
const UNLEXED = /\.(?:vue|svelte|astro|mdx|css|scss|sass|less|styl)$/;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const isUnlexed = (specifier: string): boolean => UNLEXED.test(specifier.replace(/[?#].*$/s, ''));

/** The `file:` values of a package.json's dependency fields that point outside every member directory. */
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

/**
 * The names the map holds as an installed copy rather than a workspace link. The key and hash forms are
 * the builder's: a pnpm or yarn entry is `p:pnpm:<id>` or `p:yarn:<id>` (a name node ends in `@*`, pnpm's
 * own document is `#env`, a Berry workspace is `<name>@workspace:<dir>`), and a lookup or npm install
 * location is `p:npm:<dir>/node_modules/<name>` whose hash is `link:<dir>` for a link, null for a name
 * nothing installs, and `<name>@*` for a reference a pnpm or yarn reader could not resolve.
 */
function installedNames(map: TrommelMap): Set<string> {
  const names = new Set<string>();
  for (const [key, hash] of Object.entries(map.nodes)) {
    if (key.startsWith('p:pnpm:') || key.startsWith('p:yarn:')) {
      const id = key.slice('p:pnpm:'.length);
      if (id !== '#env' && !id.endsWith('@*') && !id.includes('@workspace:')) {
        names.add(nameOfId(id));
      }
    } else if (key.startsWith('p:npm:') && hash !== null && !hash.startsWith('link:') && !hash.endsWith('@*')) {
      const at = key.lastIndexOf('node_modules/');
      if (at >= 0) {
        names.add(key.slice(at + 'node_modules/'.length));
      }
    }
  }
  return names;
}

/** `@scope/x@…` → `@scope/x`; `x@…` → `x`. */
function nameOfId(id: string): string {
  const slash = id.indexOf('/');
  const at = id.startsWith('@') ? (slash < 0 ? -1 : id.indexOf('@', slash + 1)) : id.indexOf('@');
  return at < 0 ? id : id.slice(0, at);
}

export function knownGapPatterns(sites: ReadonlyMap<string, SiteScan>, tree: Vfs, members: ReadonlyMap<string, string>, map: TrommelMap): Patterns {
  let unlexedImports = 0;
  let createRequire = 0;
  let globBars = 0;
  for (const scan of sites.values()) {
    for (const site of scan.sites) {
      if (site.viaCreateRequire === true) {
        createRequire++;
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
  let shadowedWorkspaces = 0;
  for (const name of members.keys()) {
    shadowedWorkspaces += installed.has(name) ? 1 : 0;
  }
  return { unlexedImports, fileLinks, createRequire, globBars, shadowedWorkspaces };
}
