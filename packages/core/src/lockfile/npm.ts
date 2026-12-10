// npm lockfiles → `p:npm:<install location>` nodes (architecture §3.1). A package's hash is its
// lockfile identity at that location: the integrity when present, else version and resolved URL,
// and `link:<dir>` for workspace links (whose files are already `f:` nodes). Formats this module
// cannot read are reported as unparseable, which escalates to L3 (§3.5) instead of guessing.

import { createHash } from 'node:crypto';

import { canonicalJson } from '../canonical-json.ts';
import { lockfileNodeKey, type Lockfile } from './lockfile.ts';

export interface LockedPackage {
  readonly location: string;
  readonly name: string;
  readonly hash: string;
  /** The workspace directory a link entry points at. */
  readonly link?: string;
}

export interface Unparseable {
  readonly kind: 'unparseable';
  readonly format: 'npm' | 'pnpm' | 'yarn' | 'bun' | 'unknown';
  readonly reason: string;
}

export class NpmLockfile {
  readonly kind = 'npm';
  /** Installed packages by location, sorted by location. */
  readonly packages: ReadonlyMap<string, LockedPackage>;
  private readonly declared: ReadonlyMap<string, readonly string[]>;

  constructor(packages: ReadonlyMap<string, LockedPackage>, declared: ReadonlyMap<string, readonly string[]>) {
    this.packages = packages;
    this.declared = declared;
  }

  /** The location Node would load `name` from, searching node_modules upwards from `dir`; null if not installed. */
  locate(name: string, dir: string): string | null {
    for (const modules of lookupDirs(dir)) {
      const location = `${modules}/${name}`;
      if (this.packages.has(location)) {
        return location;
      }
    }
    return null;
  }

  /** Where a package's dependencies, optional dependencies and peers resolve from its own location. */
  dependencies(location: string): { resolved: string[]; missing: string[] } {
    const resolved = new Set<string>();
    const missing = new Set<string>();
    for (const name of this.declared.get(location) ?? []) {
      const found = this.locate(name, location);
      if (found === null) {
        missing.add(name);
      } else {
        resolved.add(found);
      }
    }
    return { resolved: [...resolved].sort(compareStrings), missing: [...missing].sort(compareStrings) };
  }
}

export function parseNpmLockfile(text: string): NpmLockfile | Unparseable {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { kind: 'unparseable', format: 'npm', reason: 'invalid JSON' };
  }
  const root = isRecord(json) ? json : {};
  if (root['lockfileVersion'] === 1) {
    return { kind: 'unparseable', format: 'npm', reason: 'lockfileVersion 1 has no packages map' };
  }
  const entries = root['packages'];
  if (!isRecord(entries)) {
    return { kind: 'unparseable', format: 'npm', reason: 'no packages map' };
  }
  const packages = new Map<string, LockedPackage>();
  const declared = new Map<string, string[]>();
  for (const location of Object.keys(entries).sort(compareStrings)) {
    const entry = entries[location];
    // '' is the root project and paths without node_modules are workspace declarations: both are
    // package.json files in the repository, already tracked as `f:` nodes.
    if (!location.includes('node_modules/') || !isRecord(entry)) {
      continue;
    }
    const name = typeof entry['name'] === 'string' ? entry['name'] : location.slice(location.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const resolved = typeof entry['resolved'] === 'string' ? entry['resolved'] : '';
    if (entry['link'] === true) {
      packages.set(location, { location, name, hash: `link:${resolved}`, link: resolved });
      continue;
    }
    const integrity = typeof entry['integrity'] === 'string' ? entry['integrity'] : null;
    const version = typeof entry['version'] === 'string' ? entry['version'] : '';
    packages.set(location, { location, name, hash: integrity ?? `${version}|${resolved}` });
    declared.set(location, [
      ...Object.keys(isRecord(entry['dependencies']) ? entry['dependencies'] : {}),
      ...Object.keys(isRecord(entry['optionalDependencies']) ? entry['optionalDependencies'] : {}),
      ...Object.keys(isRecord(entry['peerDependencies']) ? entry['peerDependencies'] : {}),
    ]);
  }
  return new NpmLockfile(packages, declared);
}

const NPM = 'p:npm:';

/**
 * An npm lockfile as the one `Lockfile` interface (spec 2026-11-15-pnpm-yarn-lockfiles §8.1). Its
 * nodes are the install locations with their hashes and the ⊥ node of every name some package
 * declares but nothing installs, exactly what the builder has always added, and the lockfile node
 * (DECISIONS 45): every install location depends on it, and it has an edge to every install location,
 * hashing that list. A package that loads a name it does not declare finds whatever is hoisted, so
 * through it each package reaches every other; a new location changes the list, as npm's shadow rule
 * also marks.
 */
export function npmLockfile(parsed: NpmLockfile, path: string): Lockfile {
  const nodes = new Map<string, string | null>();
  const edges = new Map<string, readonly string[]>();
  const lockfileKey = lockfileNodeKey('npm');
  for (const [location, pkg] of parsed.packages) {
    nodes.set(NPM + location, pkg.hash);
  }
  for (const location of parsed.packages.keys()) {
    const { resolved, missing } = parsed.dependencies(location);
    const out = new Set<string>(resolved.map((dependency) => NPM + dependency));
    for (const name of missing) {
      const key = `${NPM}node_modules/${name}`;
      out.add(key);
      if (!nodes.has(key)) {
        nodes.set(key, null);
      }
    }
    out.add(lockfileKey);
    edges.set(NPM + location, Object.freeze([...out].sort(compareStrings)));
  }
  // The ⊥ node of a missing name is no install location: it loads nothing.
  const locations = Object.freeze([...parsed.packages.keys()].map((location) => NPM + location).sort(compareStrings));
  nodes.set(lockfileKey, createHash('sha256').update(canonicalJson(locations)).digest('hex'));
  edges.set(lockfileKey, locations);
  return {
    kind: 'npm',
    path,
    nodes,
    hash: (key) => nodes.get(key),
    dependencies: (key) => edges.get(key) ?? [],
    locate: (name, dir) => {
      const location = parsed.locate(name, dir);
      return location === null ? null : NPM + location;
    },
    links: () => npmLinks(parsed),
  };
}

/** Each link entry's `resolved` directory, by the name under its `node_modules/` (M6, probe 5). */
function npmLinks(parsed: NpmLockfile): ReadonlyMap<string, readonly string[]> {
  const links = new Map<string, string[]>();
  for (const [location, pkg] of parsed.packages) {
    if (pkg.link !== undefined) {
      const name = location.slice(location.lastIndexOf('node_modules/') + 'node_modules/'.length);
      links.set(name, [...(links.get(name) ?? []), pkg.link]);
    }
  }
  return links;
}

const LOCKFILES: readonly (readonly [string, Unparseable['format']])[] = [
  ['npm-shrinkwrap.json', 'npm'],
  ['package-lock.json', 'npm'],
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
];

/** Every root lockfile name `detectLockfile` knows. */
export const LOCKFILE_PATHS: readonly string[] = LOCKFILES.map(([path]) => path);

export type DetectedLockfile = { readonly kind: 'npm' | 'pnpm' | 'yarn'; readonly path: string } | (Unparseable & { readonly path: string }) | { readonly kind: 'none' };

/** Which root lockfile the install uses. npm's, pnpm's and yarn's are read; bun's, or several kinds at once, are unparseable. */
export function detectLockfile(rootFiles: ReadonlySet<string>): DetectedLockfile {
  const present = LOCKFILES.filter(([path]) => rootFiles.has(path));
  if (present.length === 0) {
    return { kind: 'none' };
  }
  const [path, format] = present[0]!;
  const formats = new Set(present.map(([, f]) => f));
  if (formats.size > 1) {
    const names = present.map(([p]) => p).sort(compareStrings);
    return { kind: 'unparseable', format: 'unknown', path: names[0]!, reason: `more than one lockfile: ${names.join(', ')}` };
  }
  if (format === 'npm' || format === 'pnpm' || format === 'yarn') {
    return { kind: format, path };
  }
  return { kind: 'unparseable', format, path, reason: `${format} lockfiles are not parsed` };
}

/** node_modules directories Node searches from `dir`, nearest first (never `node_modules/node_modules`). */
function lookupDirs(dir: string): string[] {
  const dirs: string[] = [];
  const parts = dir === '' ? [] : dir.split('/');
  for (let i = parts.length; i >= 0; i--) {
    if (i > 0 && parts[i - 1] === 'node_modules') {
      continue;
    }
    const base = parts.slice(0, i).join('/');
    dirs.push(base === '' ? 'node_modules' : `${base}/node_modules`);
  }
  return dirs;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
