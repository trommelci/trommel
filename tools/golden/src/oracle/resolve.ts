// The oracle's resolutions: the repository files each import site lands on (spec §7.2 item 2).
// TypeScript's own resolver runs in the three modes the runners use, each with and without the
// tsconfig's `paths`, over a host on the snapshot. `new URL` and `import.meta.glob` sites are read
// as Node and Vite read them. None of it shares code with Trommel's resolver.

import { posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import type { ImportKind, Vfs } from '@trommel/core';
import { globMatcher } from './glob.ts';
import { insideRoot, nearestFile, nearestTsconfig, parseTsconfig, ROOT } from './host.ts';
import type { TreeHost } from './host.ts';
import type { Site } from './sites.ts';

export type Mode = 'bundler' | 'node16' | 'node10';

export interface Landing {
  readonly mode: Mode | 'url' | 'glob';
  /** Whether the tsconfig's `paths` and `baseUrl` applied; false for URLs and globs. */
  readonly paths: boolean;
  readonly file: string;
}

// bundler for Vite and Vitest, node16 for Node, node10 for Jest's CommonJS resolution.
const MODES: readonly (readonly [Mode, ts.ModuleResolutionKind, ts.ModuleKind])[] = [
  ['bundler', ts.ModuleResolutionKind.Bundler, ts.ModuleKind.ESNext],
  ['node16', ts.ModuleResolutionKind.Node16, ts.ModuleKind.Node16],
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- TypeScript 6 deprecates node10; ignoreDeprecations keeps it working (spec §7.2)
  ['node10', ts.ModuleResolutionKind.Node10, ts.ModuleKind.CommonJS],
];

// How Node loads a site in node16: import() and import.meta.resolve as ESM, the require forms as
// CommonJS, and every other site by the importing file's own format.
const ESM_SITES: ReadonlySet<ImportKind> = new Set(['dynamic', 'meta-resolve']);
const CJS_SITES: ReadonlySet<ImportKind> = new Set(['require', 'require-resolve', 'import-equals']);

/** TypeScript's declaration files: `.d.ts`, `.d.mts`, `.d.cts` and `.d.<extension>.ts`. */
const DECLARATION = /\.d\.(?:[cm]?ts|[^/]*\.ts)$/;

const MODULES = 'node_modules';

/** An import.meta.glob pattern, placed in the tree. */
interface Anchored {
  /** The directory it applies below, as a repository path ('' for the root); null above the root. */
  readonly base: string | null;
  /** How many leading segments below `base` have no glob syntax: with `base`, its literal base. */
  readonly literal: number;
  /** Tests a path relative to `base`. */
  readonly matches: (relative: string) => boolean;
}

/** As Vite joins a pattern with the importer's directory, but with the directory taken literally,
 * glob characters and all, as Vite escapes it. `/` is Vite's project root, taken as the repository root. */
const anchored = (importer: string, body: string): Anchored => {
  const base = body.startsWith('/') ? [] : posix.dirname(importer).split('/').filter((part) => part !== '.');
  const parts = posix.normalize(body.startsWith('/') ? body.slice(1) : body).split('/');
  let up = 0;
  let above = false;
  while (parts[up] === '.' || parts[up] === '..') {
    if (parts[up] === '..' && base.pop() === undefined) above = true;
    up++;
  }
  const rest = parts.slice(up);
  const glob = rest.findIndex((part) => /[*?[{]/.test(part));
  return { base: above ? null : base.join('/'), literal: glob < 0 ? rest.length : glob, matches: globMatcher(rest.join('/')) };
};

interface Run {
  readonly mode: Mode;
  readonly paths: boolean;
  readonly options: ts.CompilerOptions;
  readonly cache: ts.ModuleResolutionCache;
}

interface Config {
  readonly files: readonly string[];
  readonly runs: readonly Run[];
}

const runsOf = (parsed: ts.CompilerOptions): Run[] =>
  MODES.flatMap(([mode, moduleResolution, module]) => {
    const withPaths: ts.CompilerOptions = {
      ...parsed,
      moduleResolution,
      module,
      ignoreDeprecations: '6.0',
      allowJs: true,
      resolveJsonModule: true,
      allowImportingTsExtensions: true,
      // Internal to TypeScript: resolve what runs, never a declaration that stands in for it.
      noDtsResolution: true,
    };
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- TypeScript 6 deprecates baseUrl; the runs without paths drop it (spec §7.2)
    const { paths: _paths, baseUrl: _baseUrl, ...withoutPaths } = withPaths;
    return [
      { mode, paths: true, options: withPaths },
      { mode, paths: false, options: withoutPaths },
    ].map((run) => ({ ...run, cache: ts.createModuleResolutionCache(ROOT, (name) => name, run.options) }));
  });

export class Resolutions {
  private readonly host: TreeHost;
  private readonly tree: Vfs;
  /** By the nearest tsconfig.json, or null where there is none. */
  private readonly configs = new Map<string | null, Config>();

  constructor(host: TreeHost, tree: Vfs) {
    this.host = host;
    this.tree = tree;
  }

  /** The repository files that `site`, in `importer`, lands on. */
  land(importer: string, site: Site): Landing[] {
    if (site.kind === 'glob') return this.glob(importer, site.patterns ?? null);
    if (site.specifier === null) return [];
    if (site.kind === 'url') return this.url(importer, site.specifier);
    return this.resolve(importer, site.kind, site.specifier);
  }

  /** The nearest package.json, the nearest tsconfig.json and every file of its `extends` chain. */
  configsOf(file: string): string[] {
    const packageJson = nearestFile(this.tree, file, 'package.json');
    return [...(packageJson === null ? [] : [packageJson]), ...this.config(nearestTsconfig(this.tree, file)).files];
  }

  private config(path: string | null): Config {
    let config = this.configs.get(path);
    if (config === undefined) {
      const parsed = path === null ? { options: {}, files: [] } : parseTsconfig(this.host, path);
      config = { files: parsed.files, runs: runsOf(parsed.options) };
      this.configs.set(path, config);
    }
    return config;
  }

  private resolve(importer: string, kind: ImportKind, specifier: string): Landing[] {
    const from = `${ROOT}/${importer}`;
    const landings: Landing[] = [];
    for (const run of this.config(nearestTsconfig(this.tree, importer)).runs) {
      const mode = run.mode !== 'node16' ? undefined
        : ESM_SITES.has(kind) ? ts.ModuleKind.ESNext
        : CJS_SITES.has(kind) ? ts.ModuleKind.CommonJS
        : ts.getImpliedNodeFormatForFile(from, run.cache.getPackageJsonInfoCache(), this.host, run.options);
      const resolved = ts.resolveModuleName(specifier, from, run.options, this.host, run.cache, undefined, mode).resolvedModule;
      const file = resolved === undefined ? null : this.host.toRepoPath(resolved.resolvedFileName);
      if (file !== null && !DECLARATION.test(file)) landings.push({ mode: run.mode, paths: run.paths, file });
    }
    return landings;
  }

  /** As `new URL(specifier, import.meta.url)` names it: a directory (a trailing `/`, or a directory
   * in the tree) lands every file below it, and a file lands itself. A file here is an entry of the
   * tree's file list, as Vfs.files() defines it. */
  private url(importer: string, specifier: string): Landing[] {
    let abs: string;
    try {
      const url = new URL(specifier, pathToFileURL(`${ROOT}/${importer}`, { windows: false }));
      if (url.protocol !== 'file:') return [];
      abs = fileURLToPath(url, { windows: false });
    } catch {
      return [];
    }
    const directory = abs.endsWith('/');
    const target = insideRoot(directory ? abs.slice(0, -1) : abs);
    if (target === null) return [];
    const kind = this.tree.kind(target);
    const prefix = target === '' ? '' : `${target}/`;
    const landed = directory || kind === 'dir' ? this.tree.files().filter((file) => file.startsWith(prefix)) : kind === null ? [] : [target];
    return landed.map((file) => ({ mode: 'url', paths: false, file }));
  }

  /** Vite's patterns, placed by `anchored`. A `!` pattern excludes. Like Vite, which ignores
   * `**\/node_modules/**` below a pattern's base, a pattern reaches into node_modules only through
   * its literal base. */
  private glob(importer: string, patterns: readonly string[] | null): Landing[] {
    if (patterns === null) return [];
    const include: Anchored[] = [];
    const exclude: Anchored[] = [];
    for (const pattern of patterns) {
      const negated = pattern.startsWith('!');
      (negated ? exclude : include).push(anchored(importer, negated ? pattern.slice(1) : pattern));
    }
    const relativeTo = ({ base, matches }: Anchored, file: string): string | null => {
      const relative = base === null ? null : base === '' ? file : file.startsWith(`${base}/`) ? file.slice(base.length + 1) : null;
      return relative !== null && matches(relative) ? relative : null;
    };
    const landed = (file: string): boolean =>
      include.some((pattern) => relativeTo(pattern, file)?.split('/').slice(pattern.literal).includes(MODULES) === false) &&
      !exclude.some((pattern) => relativeTo(pattern, file) !== null);
    return this.tree
      .files()
      .filter(landed)
      .map((file) => ({ mode: 'glob', paths: false, file }));
  }
}
