// Module resolution for TypeScript and JavaScript (architecture §3.2), over git's view of the
// repository rather than the working tree, so every OS resolves the same way.
//
// Runners resolve differently (TypeScript prefers `.ts`, Vite's default probes `.js` first, Jest
// and Node have their own lists), so this resolver takes the union: every candidate any of them
// might pick is probed. Each probe is recorded — an existing file is a target, a missing one an
// absent (⊥) node, a probed directory a `d:` node, a config file read a config node — so a
// result depends only on what it recorded. Anything it cannot decide is `unresolved`, never
// silently dropped.
//
// Evidence that depends only on one path or one directory is a resolution hub (ADR-0003,
// DECISIONS 32): `r:<path>` holds what resolving that path probed, and `c:<dir>` the config chain
// that governs files in that directory. Each hub is worked out once and shared by every importer,
// so the map gives an import one edge to its hub instead of one edge per probe. A Resolution still
// lists everything it recorded; `hubs` and `direct` say how that splits.
import { createHash } from 'node:crypto';

import { canonicalJson } from '../canonical-json.ts';
import type { ImportKind } from '../lex/ts.ts';
import { escapeGlob, globToRegExp, matchGlobs } from './glob.ts';
import { parseJsonc } from './jsonc.ts';
import { parsePnpmWorkspace } from './yaml.ts';

export type EntryKind = 'file' | 'symlink' | 'submodule' | 'dir';

/** A read-only view of one snapshot: repo-relative POSIX paths, case-sensitive, '' is the root. */
export interface Vfs {
  kind(path: string): EntryKind | null;
  /** File contents, or a symlink's target. */
  read(path: string): string | null;
  /** Every file, symlink and submodule path (never a directory), sorted by UTF-16 code units. */
  files(): readonly string[];
}

export class MemoryVfs implements Vfs {
  private readonly entries = new Map<string, EntryKind>([['', 'dir']]);
  private readonly contents = new Map<string, string>();
  private readonly list: string[];

  constructor(files: Readonly<Record<string, string>>, symlinks: Readonly<Record<string, string>> = {}) {
    const add = (path: string, kind: EntryKind, content: string): void => {
      this.entries.set(path, kind);
      this.contents.set(path, content);
      for (let dir = dirname(path); dir !== ''; dir = dirname(dir)) {
        this.entries.set(dir, 'dir');
      }
    };
    for (const [path, content] of Object.entries(files)) {
      add(path, 'file', content);
    }
    for (const [path, target] of Object.entries(symlinks)) {
      add(path, 'symlink', target);
    }
    this.list = [...Object.keys(files), ...Object.keys(symlinks)].sort(compareStrings);
  }

  kind(path: string): EntryKind | null {
    return this.entries.get(path) ?? null;
  }

  read(path: string): string | null {
    return this.contents.get(path) ?? null;
  }

  files(): readonly string[] {
    return this.list;
  }
}

export type ResolutionKind = 'file' | 'external' | 'builtin' | 'ignored' | 'unresolved';

export interface GlobEvidence {
  readonly key: string;
  readonly matches: readonly string[];
  /** For `import.meta.glob`: the repo-relative patterns (`!` excludes) that recompute `matches` over any snapshot. */
  readonly patterns?: readonly string[];
}

export interface Resolution {
  readonly kind: ResolutionKind;
  /** Repo files the import may load, sorted. */
  readonly targets: readonly string[];
  /** Probed paths that do not exist: ⊥ nodes. */
  readonly absent: readonly string[];
  /** Directories whose listing the result depends on: `d:` nodes (absent ones included). */
  readonly dirs: readonly string[];
  /** Config files read: package.json, tsconfig chains, workspace files. */
  readonly configs: readonly string[];
  /** Sets the result depends on: workspace name maps and glob matches (`g:` nodes). */
  readonly globs: readonly GlobEvidence[];
  /** The npm package a bare specifier may load from node_modules (a `p:` node). */
  readonly packageName?: string;
  /** Every npm package the specifier may load from node_modules (e.g. multi-target `imports`), sorted. */
  readonly packageNames?: readonly string[];
  /**
   * The workspace package a bare specifier named, by its directory ('' for the root). Its files are
   * among the targets, and `packageNames` holds its name too: a nearer installed copy can shadow the
   * member's link for this importer, so the builder also adds the edge of the lockfile's lookup (M6,
   * probe 6).
   */
  readonly workspace?: string;
  /**
   * The directories and tarballs a bare specifier's name is linked or copied from by a `file:`,
   * `link:` or `portal:` dependency, sorted (M6, probe 5): POSIX and relative to the repository root,
   * `../`-prefixed outside it. Each directory inside is followed as a workspace member is, a tarball
   * is a target, and `packageNames` holds the name too.
   */
  readonly links?: readonly string[];
  /** Why the import is unresolved. */
  readonly reason?: string;
  /** Inputs the resolver could not read (an unparseable config): the result may be incomplete. */
  readonly uncertain?: true;
  /** Hubs whose evidence the fields above include, sorted. */
  readonly hubs: readonly string[];
  /** The evidence recorded outside every hub in `hubs`: what the importer depends on itself. */
  readonly direct: PathEvidence;
}

export interface PathEvidence {
  readonly targets: readonly string[];
  readonly absent: readonly string[];
  readonly dirs: readonly string[];
  readonly configs: readonly string[];
}

/**
 * A resolution hub: `r:<path>`, what resolving one path probed, or `c:<dir>`, the config chain of
 * one directory. The path fields hold what the hub recorded itself; its sub-hubs hold the rest.
 */
export interface Hub extends PathEvidence {
  readonly key: string;
  /** Sub-hubs, sorted: a package directory's entries, each resolved as a path of its own. */
  readonly hubs: readonly string[];
  readonly reason?: string;
  readonly uncertain?: true;
}

export interface ResolveRequest {
  readonly from: string;
  readonly specifier: string | null;
  readonly kind: ImportKind;
  readonly patterns?: readonly string[] | null;
  readonly base?: string;
}

/** Every extension any supported runner may append, union of TypeScript, Vite and Jest. */
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'];
/** A `.js` specifier may name a TypeScript source (TypeScript and Vite both map it). */
const TS_SOURCE_FOR: Readonly<Record<string, readonly string[]>> = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
const PACKAGE_FIELDS = ['main', 'module', 'browser', 'jsnext:main'];
/** tsconfig bases published under this scope never set `paths` or `baseUrl`. */
const PATHLESS_TSCONFIG_SCOPE = '@tsconfig/';

const BUILTINS: ReadonlySet<string> = new Set([
  'assert', 'assert/strict', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto', 'dgram',
  'diagnostics_channel', 'dns', 'dns/promises', 'domain', 'events', 'fs', 'fs/promises', 'http', 'http2', 'https', 'inspector',
  'inspector/promises', 'module', 'net', 'os', 'path', 'path/posix', 'path/win32', 'perf_hooks', 'process', 'punycode',
  'querystring', 'readline', 'readline/promises', 'repl', 'stream', 'stream/consumers', 'stream/promises', 'stream/web',
  'string_decoder', 'sys', 'timers', 'timers/promises', 'tls', 'trace_events', 'tty', 'url', 'util', 'util/types', 'v8', 'vm',
  'wasi', 'worker_threads', 'zlib',
]);

class Evidence {
  readonly targets = new Set<string>();
  readonly absent = new Set<string>();
  readonly dirs = new Set<string>();
  readonly configs = new Set<string>();
  readonly globs = new Map<string, { readonly matches: readonly string[]; readonly patterns?: readonly string[] }>();
  /** Hubs merged into the sets above, and what they put there. */
  readonly hubs = new Set<string>();
  readonly fromHubs = { targets: new Set<string>(), absent: new Set<string>(), dirs: new Set<string>(), configs: new Set<string>() };
  readonly packageNames = new Set<string>();
  workspace: string | undefined;
  links: readonly string[] | undefined;
  reason: string | undefined;
  uncertain = false;

  note(reason: string): void {
    this.reason ??= reason;
  }

  /**
   * Merges a hub's evidence. Its reason counts as if its probes had been made here, in order. A
   * null hub is one still being worked out further up the stack: a cycle of package entries.
   */
  include(key: string, hub: Evidence | null, uncertainty: boolean): void {
    this.hubs.add(key);
    if (hub === null) {
      this.note('resolution cycle');
      this.uncertain = true;
      return;
    }
    for (const field of ['targets', 'absent', 'dirs', 'configs'] as const) {
      for (const path of hub[field]) {
        this[field].add(path);
        this.fromHubs[field].add(path);
      }
    }
    if (hub.reason !== undefined) {
      this.note(hub.reason);
    }
    if (uncertainty && hub.uncertain) {
      this.uncertain = true;
    }
  }
}

interface PathSubstitution {
  /** Fixed base (`leafDir` for `${configDir}` entries), or null to use the tsconfig's `pathsBase`. */
  readonly base: string | null;
  readonly target: string;
}

interface Tsconfig {
  readonly files: readonly string[];
  readonly absent: readonly string[];
  readonly baseUrl: string | null;
  readonly paths: Readonly<Record<string, readonly PathSubstitution[]>> | null;
  readonly pathsBase: string;
  /** `compilerOptions.jsxImportSource`, the extending config and a later base winning (DECISIONS 44). */
  readonly jsxImportSource: string | null;
  readonly uncertain: boolean;
}

interface Workspaces {
  readonly configs: readonly string[];
  readonly absent: readonly string[];
  readonly byName: ReadonlyMap<string, string>;
  readonly names: readonly string[];
  /** Every workspace member directory, named or not, sorted. */
  readonly members: readonly string[];
  readonly uncertain: boolean;
}

/** What `file:`, `link:` and `portal:` dependencies link each name to (M6, probe 5). */
interface Links {
  /** Name → the directories and tarballs it is linked or copied from, sorted (`Resolution.links`). */
  readonly byName: ReadonlyMap<string, readonly string[]>;
  /** The package.json files read to find them, and the linked ones that are absent. */
  readonly configs: readonly string[];
  readonly absent: readonly string[];
  /** A linked directory's package.json cannot be read, so its own links are unknown. */
  readonly uncertain: boolean;
}

export class Resolver {
  private readonly vfs: Vfs;
  private readonly tsconfigCache = new Map<string, Tsconfig>();
  private readonly packageJsonCache = new Map<string, Record<string, unknown> | null>();
  private workspaceCache: Workspaces | null = null;
  /** Hub evidence by key; null while a hub is being worked out. */
  private readonly hubCache = new Map<string, Evidence | null>();
  private readonly lockfileLinks: ReadonlyMap<string, readonly string[]>;
  private linkCache: Links | null = null;

  /** `lockfileLinks`: the lockfile's own links by name (`Lockfile.links`), which may add overrides. */
  constructor(vfs: Vfs, lockfileLinks: ReadonlyMap<string, readonly string[]> = new Map()) {
    this.vfs = vfs;
    this.lockfileLinks = lockfileLinks;
  }

  resolve(request: ResolveRequest): Resolution {
    const ev = new Evidence();
    const { from, kind } = request;
    if (kind === 'glob') {
      this.resolveGlob(request, ev);
      return finish(ev, true);
    }
    const specifier = request.specifier;
    if (specifier === null) {
      ev.note('non-literal');
      return finish(ev, false);
    }
    if (specifier.startsWith('node:') || BUILTINS.has(specifier)) {
      return { kind: 'builtin', targets: [], absent: [], dirs: [], configs: [], globs: [], hubs: [], direct: NO_EVIDENCE };
    }
    if (specifier.startsWith('data:')) {
      return { kind: 'ignored', targets: [], absent: [], dirs: [], configs: [], globs: [], hubs: [], direct: NO_EVIDENCE };
    }
    if (/^https?:/.test(specifier)) {
      ev.note('remote module');
      return finish(ev, false);
    }
    if (/^[a-z][\w+.-]*:/i.test(specifier)) {
      ev.note('virtual module');
      return finish(ev, false);
    }
    const path = stripQuery(specifier);
    const fromDir = dirname(from);
    if (kind === 'url') {
      const target = joinPath(fromDir, path);
      if (target === null) {
        ev.note('outside repository');
      } else {
        this.resolveUrl(target, ev);
      }
      return finish(ev, false);
    }
    if (path === '.' || path === '..' || path.startsWith('./') || path.startsWith('../')) {
      this.resolveRelative(fromDir, path, ev);
    } else if (path.startsWith('/')) {
      // Vite treats a leading slash as relative to its root: the package root, or the repo root.
      for (const root of new Set([this.owner(from, ev), ''])) {
        this.resolveRelative(root, `.${path}`, ev);
      }
    } else if (path.startsWith('#')) {
      this.resolveImportsField(from, path, kind, ev);
    } else {
      this.resolveBare(from, path, kind, ev);
    }
    if (kind === 'mock' || kind === 'actual') {
      this.mockCandidates(ev);
    }
    return finish(ev, false);
  }

  /**
   * Config files that govern `path` itself, whatever it imports: its tsconfig chain and the nearest
   * package.json (whose `type` decides how Node loads it), plus every miss found on the way up.
   * This is the evidence of the hub `c:<dirname(path)>`.
   */
  fileConfigs(path: string): { configs: string[]; absent: string[] } {
    const hub = this.hub(`c:${dirname(path)}`);
    return { configs: [...hub.configs], absent: [...hub.absent] };
  }

  /**
   * The `jsxImportSource` that governs files in `dir`, from the nearest tsconfig.json and its
   * `extends` chain, or null when none sets it (DECISIONS 44). The chain is the evidence of the hub
   * `c:<dir>`. `uncertain` when a config in it cannot be read, which may set the option; bases under
   * `@tsconfig/` are taken to set none, as they are taken to set no `paths`.
   */
  jsxImportSource(dir: string): { readonly source: string | null; readonly uncertain: boolean } {
    const tsconfig = this.findTsconfig(dir);
    return { source: tsconfig.jsxImportSource, uncertain: tsconfig.uncertain };
  }

  /** The evidence a hub recorded itself. Throws for a key that is not `r:<path>` or `c:<dir>`. */
  hub(key: string): Hub {
    const ev = this.hubEvidence(key);
    if (ev === null) {
      throw new Error(`hub ${key} is still being resolved`);
    }
    const own = finish(ev, false).direct;
    return {
      key,
      ...own,
      hubs: [...ev.hubs].sort(compareStrings),
      ...(ev.reason === undefined ? {} : { reason: ev.reason }),
      ...(ev.uncertain ? { uncertain: true as const } : {}),
    };
  }

  /** A hub's evidence, worked out once; null while it is being worked out (a cycle). */
  private hubEvidence(key: string): Evidence | null {
    const cached = this.hubCache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const kind = key.slice(0, 2);
    if (kind !== 'r:' && kind !== 'c:') {
      throw new Error(`not a hub: ${key}`);
    }
    this.hubCache.set(key, null);
    const ev = new Evidence();
    if (kind === 'r:') {
      this.probePath(key.slice(2), ev);
    } else {
      this.configChain(key.slice(2), ev);
    }
    this.hubCache.set(key, ev);
    return ev;
  }

  /** The hub `c:<dir>`: the tsconfig chain of `dir` and the nearest package.json at or above it. */
  private configChain(dir: string, ev: Evidence): void {
    const tsconfig = this.findTsconfig(dir);
    for (const file of tsconfig.files) {
      ev.configs.add(file);
    }
    for (const path of tsconfig.absent) {
      ev.absent.add(path);
    }
    if (tsconfig.uncertain) {
      ev.uncertain = true;
    }
    for (let at = dir; ; at = dirname(at)) {
      const packageJson = joinPath(at, 'package.json')!;
      if (this.isFileOrSymlink(packageJson)) {
        this.followConfig(packageJson, ev);
        break;
      }
      ev.absent.add(packageJson);
      if (at === '') {
        break;
      }
    }
  }

  /**
   * The importer's package root (`ownerDir`), recorded as evidence: the package.json lookup lies in
   * the importer's own `c:` hub (review finding L3). Its tsconfig plays no part in this lookup, so
   * an unreadable one does not make the import uncertain.
   */
  private owner(from: string, ev: Evidence): string {
    const key = `c:${dirname(from)}`;
    ev.include(key, this.hubEvidence(key), false);
    return this.ownerDir(from);
  }

  /**
   * The package a path belongs to, for escalations: the deepest workspace member that holds it,
   * else the repository root (''). A package.json that is not a workspace member, such as a test
   * fixture or a `type` marker, does not start a package. Module resolution uses `ownerDir`.
   */
  packageOf(path: string): string {
    let owner = '';
    for (const dir of this.workspaces().members) {
      if ((path === dir || path.startsWith(`${dir}/`)) && dir.length > owner.length) {
        owner = dir;
      }
    }
    return owner;
  }

  /** The directory of the nearest package.json above `path` ('' when only the root has one, or none). */
  ownerDir(path: string): string {
    for (let dir = dirname(path); ; dir = dirname(dir)) {
      if (this.isFileOrSymlink(joinPath(dir, 'package.json')!) || dir === '') {
        return dir;
      }
    }
  }

  private resolveRelative(fromDir: string, specifier: string, ev: Evidence): void {
    const path = joinPath(fromDir, specifier);
    if (path === null) {
      ev.note('outside repository');
      return;
    }
    this.resolvePath(path, ev);
  }

  /** A path that may need an extension, a TypeScript source, an index file or a package entry: the hub `r:<path>`. */
  private resolvePath(path: string, ev: Evidence): void {
    const key = `r:${path}`;
    ev.include(key, this.hubEvidence(key), true);
  }

  /** The probes of `r:<path>`. They depend on the path alone, never on who imports it. */
  private probePath(path: string, ev: Evidence): void {
    this.probePathWithBrowser(path, ev, new Set([path]), true);
  }

  private probePathWithBrowser(path: string, ev: Evidence, seenBrowser: Set<string>, checkPackageDir: boolean): void {
    const kind = this.probe(path, ev);
    this.browserOverrideForPath(path, kind, ev, seenBrowser);
    if (kind === 'file' || kind === 'symlink') {
      return; // every runner tries the exact path first
    }
    const dot = path.lastIndexOf('.');
    const ext = dot > path.lastIndexOf('/') ? path.slice(dot) : '';
    for (const source of TS_SOURCE_FOR[ext] ?? []) {
      this.probe(path.slice(0, dot) + source, ev);
    }
    for (const extension of EXTENSIONS) {
      this.probe(path + extension, ev);
    }
    if (kind === 'dir') {
      if (checkPackageDir && this.packageJson(path, ev) !== null) {
        this.resolvePackage(path, '.', ev);
      }
      for (const extension of EXTENSIONS) {
        this.probe(joinPath(path, `index${extension}`)!, ev);
      }
    } else {
      ev.dirs.add(path); // it may yet become a directory with an index file
    }
  }

  /**
   * Object `browser` remaps inside `path`'s owning package (e.g. `./src/util.ts` -> `./src/util-browser.ts`).
   * Reads `package.json` silently first so non-browser packages keep exact-file hubs and unchanged configs.
   */
  private browserOverrideForPath(path: string, kind: EntryKind | null, ev: Evidence, seenBrowser: Set<string>): void {
    if (path === '') {
      return;
    }
    const pkgDir = this.ownerDir(path);
    const pkgJsonPath = joinPath(pkgDir, 'package.json')!;
    const pkgJson = this.readPackageJson(pkgJsonPath);
    if (pkgJson === undefined || pkgJson === null || !isRecord(pkgJson['browser'])) {
      return;
    }
    this.packageJson(pkgDir, ev);
    const candidates = this.browserPathCandidates(path, kind);
    this.applyBrowserMappings(pkgDir, pkgJson['browser'], candidates, ev, seenBrowser);
  }

  private browserPathCandidates(path: string, kind: EntryKind | null): Set<string> {
    const candidates = new Set<string>([path]);
    const dot = path.lastIndexOf('.');
    const ext = dot > path.lastIndexOf('/') ? path.slice(dot) : '';
    if (ext !== '') {
      candidates.add(path.slice(0, dot));
    }
    for (const source of TS_SOURCE_FOR[ext] ?? []) {
      candidates.add(path.slice(0, dot) + source);
    }
    for (const extension of EXTENSIONS) {
      candidates.add(path + extension);
    }
    if (kind === 'dir') {
      candidates.add(`${path}/index`);
      for (const extension of EXTENSIONS) {
        candidates.add(`${path}/index${extension}`);
      }
    }
    return candidates;
  }

  private applyBrowserMappings(
    pkgDir: string,
    browser: Record<string, unknown>,
    candidates: ReadonlySet<string>,
    ev: Evidence,
    seenBrowser: Set<string>,
  ): void {
    for (const [key, value] of Object.entries(browser)) {
      if (!key.startsWith('./') && !key.startsWith('../') && key !== '.') {
        continue;
      }
      const keyPath = joinPath(pkgDir, key);
      if (keyPath === null || !candidates.has(keyPath) || typeof value !== 'string') {
        continue;
      }
      if (!value.startsWith('./') && !value.startsWith('../') && !value.startsWith('/') && value !== '.') {
        continue;
      }
      const targetPath = joinPath(pkgDir, value);
      if (targetPath === null || targetPath === pkgDir || seenBrowser.has(targetPath)) {
        continue;
      }
      seenBrowser.add(targetPath);
      this.probePathWithBrowser(targetPath, ev, seenBrowser, this.hubCache.get(`r:${targetPath}`) !== null);
    }
  }

  private resolveBare(from: string, specifier: string, kind: ImportKind, ev: Evidence, seenBare = new Set([specifier])): void {
    const match = /^((?:@[^/]+\/)?[^/]+)(\/.*)?$/.exec(specifier);
    if (match === null || match[1]!.startsWith('.')) {
      ev.note('invalid package name');
      return;
    }
    const name = match[1]!;
    const subpath = match[2] === undefined ? '.' : `.${match[2]}`;

    const tsconfig = this.tsconfigFor(dirname(from), ev);
    if (tsconfig !== null) {
      this.applyTsconfig(tsconfig, specifier, ev);
    }

    const ownerDir = this.ownerDir(from);
    const ownJson = this.readPackageJson(joinPath(ownerDir, 'package.json')!);
    if (ownJson !== undefined && ownJson !== null && isRecord(ownJson['browser'])) {
      this.packageJson(this.owner(from, ev), ev);
      const browser = ownJson['browser'];
      for (const candidate of new Set([specifier, name])) {
        const value = browser[candidate];
        if (typeof value !== 'string') {
          continue;
        }
        if (value.startsWith('./') || value.startsWith('../') || value.startsWith('/') || value === '.') {
          const targetPath = joinPath(ownerDir, value);
          if (targetPath !== null && targetPath !== ownerDir) {
            this.resolvePath(targetPath, ev);
          }
        } else if (!seenBare.has(value)) {
          seenBare.add(value);
          this.resolveBare(from, value, kind, ev, seenBare);
        }
      }
    }

    const workspaces = this.workspaces();
    for (const config of workspaces.configs) {
      ev.configs.add(config);
    }
    for (const path of workspaces.absent) {
      ev.absent.add(path);
    }
    ev.globs.set('workspaces', { matches: workspaces.names });
    if (workspaces.uncertain) {
      ev.uncertain = true;
    }
    ev.packageNames.add(name);
    const dir = workspaces.byName.get(name);
    if (dir !== undefined) {
      // The member's files, through its link or a self-reference. The name also goes through
      // node_modules, where a nearer installed copy can shadow that link (M6, probe 6), so it keeps
      // its package name. The root is claimed for every importer, a superset: Node self-references
      // only inside its package scope, and elsewhere loads it only where some workspace links it.
      ev.workspace = dir;
      this.packageJson(dir, ev);
      this.resolvePackage(dir, subpath, ev);
    }
    this.followLinks(name, subpath, dir, ev);
    if (dir === undefined || kind === 'mock' || kind === 'actual') {
      this.rootMocks(name, from, ev);
    }
  }

  /**
   * A `file:`, `link:` or `portal:` dependency (M6, probe 5): each directory any package links `name`
   * to is followed as a workspace member's is, a superset over importers, whether the install links
   * or copies it. A tarball in the repository is a target. A path outside it is in `links` only: the
   * builder makes the importer uncertain.
   */
  private followLinks(name: string, subpath: string, workspace: string | undefined, ev: Evidence): void {
    const links = this.links();
    const linked = (links.byName.get(name) ?? []).filter((path) => path !== workspace);
    if (linked.length === 0) {
      return;
    }
    ev.links = linked;
    for (const config of links.configs) {
      ev.configs.add(config);
    }
    for (const path of links.absent) {
      ev.absent.add(path);
    }
    if (links.uncertain) {
      ev.uncertain = true;
    }
    for (const path of linked) {
      if (isOutsideRepository(path)) {
        continue;
      }
      if (TARBALL.test(path)) {
        (this.vfs.kind(path) === 'file' ? ev.targets : ev.absent).add(path);
        continue;
      }
      if (this.vfs.kind(joinPath(path, 'package.json')!) === 'file') {
        this.resolvePackage(path, subpath, ev);
      } else {
        // No package.json: Node loads the directory's index, or the subpath as a plain path.
        this.packageJson(path, ev);
        this.resolvePath(joinPath(path, subpath === '.' ? 'index' : subpath)!, ev);
      }
    }
  }

  /**
   * Every name's links (`Links`), once: the lockfile's, and each `file:`, `link:` and `portal:`
   * declaration in the package.json of the root, of every workspace member and, in turn, of every
   * linked directory. The root's `resolutions`, `overrides` and `pnpm.overrides` count too.
   */
  private links(): Links {
    if (this.linkCache !== null) {
      return this.linkCache;
    }
    const byName = new Map<string, Set<string>>();
    const add = (name: string, path: string): void => {
      const paths = byName.get(name) ?? new Set<string>();
      paths.add(path);
      byName.set(name, paths);
    };
    const queue = ['', ...this.workspaces().members];
    const seen = new Set(queue);
    const visit = (path: string): void => {
      if (!isOutsideRepository(path) && !TARBALL.test(path) && !seen.has(path)) {
        seen.add(path);
        queue.push(path);
      }
    };
    for (const [name, paths] of this.lockfileLinks) {
      for (const path of paths) {
        add(name, path);
        visit(path);
      }
    }
    const read = new Evidence();
    let uncertain = false;
    for (let i = 0; i < queue.length; i++) {
      const dir = queue[i]!;
      const linkedDir = i > this.workspaces().members.length;
      const scan = new Evidence();
      const json = this.packageJson(dir, scan);
      for (const path of scan.configs) {
        read.configs.add(path);
      }
      if (linkedDir) {
        for (const path of scan.absent) {
          read.absent.add(path);
        }
        uncertain ||= scan.uncertain;
      }
      for (const [name, spec] of declaredLinks(json, dir === '')) {
        const path = linkTarget(dir, spec);
        if (path !== null) {
          add(name, path);
          visit(path);
        }
      }
    }
    const sorted = new Map([...byName].map(([name, paths]) => [name, [...paths].sort(compareStrings)] as const));
    this.linkCache = { byName: sorted, configs: [...read.configs].sort(compareStrings), absent: [...read.absent].sort(compareStrings), uncertain };
    return this.linkCache;
  }

  /** `#name` from the nearest package.json's `imports`; targets may themselves be packages. */
  private resolveImportsField(from: string, specifier: string, kind: ImportKind, ev: Evidence): void {
    const dir = this.owner(from, ev);
    const json = this.packageJson(dir, ev);
    const targets = json === null ? null : exportsTargets(json['imports'], specifier, true);
    if (targets === null || targets.length === 0) {
      ev.note('not imported');
      return;
    }
    for (const target of targets) {
      if (target.startsWith('./')) {
        const path = joinPath(dir, target);
        if (path === null) {
          ev.note('outside repository');
        } else {
          this.probe(path, ev);
        }
      } else {
        this.resolveBare(from, target, kind, ev);
      }
    }
  }

  /** A package's entry or subpath: `exports` when present, else main fields, index and plain paths. */
  private resolvePackage(dir: string, subpath: string, ev: Evidence): void {
    const json = this.packageJson(dir, ev);
    if (json === null) {
      return;
    }
    const browser = isRecord(json['browser']) ? json['browser'] : null;
    if (json['exports'] !== undefined) {
      const targets = exportsTargets(json['exports'], subpath);
      if (targets === null || targets.length === 0) {
        ev.note('not exported');
        return;
      }
      const browserCandidates = new Set<string>();
      const subPath = joinPath(dir, subpath);
      if (subPath !== null) {
        browserCandidates.add(subPath);
      }
      for (const target of targets) {
        const path = joinPath(dir, target);
        if (path === null) {
          ev.note('outside repository');
        } else {
          this.probe(path, ev);
          if (browser !== null) {
            for (const candidate of this.browserPathCandidates(path, null)) {
              browserCandidates.add(candidate);
            }
          }
        }
      }
      if (browser !== null) {
        this.applyBrowserMappings(dir, browser, browserCandidates, ev, new Set(browserCandidates));
      }
      return;
    }
    if (subpath !== '.') {
      this.resolvePath(joinPath(dir, subpath)!, ev);
      return;
    }
    for (const field of PACKAGE_FIELDS) {
      const value = json[field];
      if (typeof value === 'string') {
        const path = joinPath(dir, value);
        if (path !== null && path !== dir) {
          this.resolvePath(path, ev);
        }
      }
    }
    this.resolvePath(joinPath(dir, 'index')!, ev);
    if (browser !== null) {
      this.applyBrowserMappings(dir, browser, new Set([dir]), ev, new Set([dir]));
    }
  }

  private applyTsconfig(tsconfig: Tsconfig, specifier: string, ev: Evidence): void {
    if (tsconfig.paths !== null) {
      let best: string | null = null;
      let star = '';
      for (const pattern of Object.keys(tsconfig.paths)) {
        const at = pattern.indexOf('*');
        if (at === -1) {
          if (pattern === specifier) {
            best = pattern;
            star = '';
            break;
          }
          continue;
        }
        const prefix = pattern.slice(0, at);
        const suffix = pattern.slice(at + 1);
        if (specifier.startsWith(prefix) && specifier.endsWith(suffix) && specifier.length >= prefix.length + suffix.length) {
          if (best === null || prefix.length > best.indexOf('*')) {
            best = pattern;
            star = specifier.slice(prefix.length, specifier.length - suffix.length);
          }
        }
      }
      if (best !== null) {
        for (const sub of tsconfig.paths[best]!) {
          const base = sub.base ?? tsconfig.pathsBase;
          const path = joinPath(base, sub.target.replace('*', star));
          if (path !== null) {
            this.resolvePath(path, ev);
          }
        }
      }
    }
    if (tsconfig.baseUrl !== null) {
      const path = joinPath(tsconfig.baseUrl, specifier);
      if (path !== null) {
        this.resolvePath(path, ev);
      }
    }
  }

  /**
   * The tsconfig governing files in `dir`, recorded as evidence through the hub `c:<dir>`; null when
   * there is none. An unreadable tsconfig makes the import uncertain: its `paths` are unknown.
   */
  private tsconfigFor(dir: string, ev: Evidence): Tsconfig | null {
    const key = `c:${dir}`;
    ev.include(key, this.hubEvidence(key), true);
    const found = this.findTsconfig(dir);
    return found.files.length === 0 ? null : found;
  }

  /** The nearest tsconfig.json at or above `dir` with its `extends` chain, and every miss on the way. */
  private findTsconfig(dir: string): Tsconfig {
    const cached = this.tsconfigCache.get(dir);
    if (cached !== undefined) {
      return cached;
    }
    const path = joinPath(dir, 'tsconfig.json')!;
    let found: Tsconfig;
    if (this.isFileOrSymlink(path)) {
      found = this.loadTsconfig(path, new Set(), dir);
    } else if (dir === '') {
      found = { files: [], absent: [path], baseUrl: null, paths: null, pathsBase: '', jsxImportSource: null, uncertain: false };
    } else {
      const parent = this.findTsconfig(dirname(dir));
      found = { ...parent, absent: [path, ...parent.absent] };
    }
    this.tsconfigCache.set(dir, found);
    return found;
  }

  private loadTsconfig(path: string, seen: Set<string>, leafDir: string): Tsconfig {
    const dir = dirname(path);
    const followed = this.followFile(path);
    const files = [...followed.files];
    const absent = [...followed.absent];
    let uncertain = followed.target === null;
    if (followed.target !== null && seen.has(followed.target)) {
      return { files, absent, baseUrl: null, paths: null, pathsBase: dir, jsxImportSource: null, uncertain: true };
    }
    let json: Record<string, unknown> = {};
    if (followed.target !== null) {
      try {
        const parsed = parseJsonc(this.vfs.read(followed.target) ?? '');
        json = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
      } catch {
        uncertain = true;
      }
    }
    let baseUrl: string | null = null;
    let paths: Record<string, readonly PathSubstitution[]> | null = null;
    let pathsBase = dir;
    const nextSeen = new Set(seen);
    nextSeen.add(path);
    if (followed.target !== null) {
      nextSeen.add(followed.target);
    }
    let jsxImportSource: string | null = null;
    const bases = json['extends'] === undefined ? [] : Array.isArray(json['extends']) ? json['extends'] : [json['extends']];
    for (const base of bases) {
      if (typeof base !== 'string') {
        uncertain = true;
        continue;
      }
      if (!base.startsWith('.') && !base.startsWith('/')) {
        uncertain ||= !base.startsWith(PATHLESS_TSCONFIG_SCOPE);
        continue;
      }
      let target = joinPath(dir, base);
      if (target !== null && !this.isFileOrSymlink(target) && !target.endsWith('.json')) {
        absent.push(target);
        target = `${target}.json`;
      }
      if (target === null || nextSeen.has(target) || !this.isFileOrSymlink(target)) {
        if (target !== null && !nextSeen.has(target)) {
          absent.push(target);
        }
        uncertain = true;
        continue;
      }
      const inherited = this.loadTsconfig(target, nextSeen, leafDir);
      files.push(...inherited.files);
      absent.push(...inherited.absent);
      uncertain ||= inherited.uncertain;
      baseUrl = inherited.baseUrl ?? baseUrl;
      jsxImportSource = inherited.jsxImportSource ?? jsxImportSource;
      if (inherited.paths !== null) {
        paths = { ...inherited.paths };
        pathsBase = inherited.pathsBase;
      }
    }
    const options = json['compilerOptions'];
    if (typeof options === 'object' && options !== null) {
      const own = options as Record<string, unknown>;
      if (typeof own['baseUrl'] === 'string') {
        const rawBaseUrl = own['baseUrl'];
        baseUrl =
          rawBaseUrl === '${configDir}'
            ? leafDir
            : rawBaseUrl.startsWith('${configDir}/')
              ? joinPath(leafDir, rawBaseUrl.slice('${configDir}/'.length))
              : joinPath(dir, rawBaseUrl);
      }
      if (typeof own['paths'] === 'object' && own['paths'] !== null) {
        paths = {};
        for (const [pattern, targets] of Object.entries(own['paths'] as Record<string, unknown>)) {
          if (Array.isArray(targets)) {
            paths[pattern] = targets
              .filter((t): t is string => typeof t === 'string')
              .map((t): PathSubstitution =>
                t === '${configDir}'
                  ? { base: leafDir, target: '' }
                  : t.startsWith('${configDir}/')
                    ? { base: leafDir, target: t.slice('${configDir}/'.length) }
                    : { base: null, target: t },
              );
          }
        }
        pathsBase = dir;
      }
      if (typeof own['jsxImportSource'] === 'string') {
        jsxImportSource = own['jsxImportSource'];
      }
    }
    return { files, absent, baseUrl, paths, pathsBase: baseUrl ?? pathsBase, jsxImportSource, uncertain };
  }

  /** Workspace packages by name, from pnpm-workspace.yaml or the root package.json `workspaces`. */
  workspaces(): Workspaces {
    if (this.workspaceCache !== null) {
      return this.workspaceCache;
    }
    const configs: string[] = [];
    const absent: string[] = [];
    let uncertain = false;
    const parseJsonFile = (target: string): Record<string, unknown> | null => {
      try {
        const parsed: unknown = JSON.parse(this.vfs.read(target) ?? '');
        return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
      } catch {
        uncertain = true;
        return null;
      }
    };
    const readJson = (path: string): Record<string, unknown> | null => {
      if (!this.isFileOrSymlink(path)) {
        return null;
      }
      const followed = this.followFile(path);
      if (followed.target === null) {
        uncertain = true;
        return null;
      }
      return parseJsonFile(followed.target);
    };
    const followWorkspaceFile = (path: string): string | null => {
      if (!this.isFileOrSymlink(path)) {
        absent.push(path);
        return null;
      }
      const followed = this.followFile(path);
      configs.push(...followed.files);
      absent.push(...followed.absent);
      if (followed.target === null) {
        uncertain = true;
      }
      return followed.target;
    };
    const rootTarget = followWorkspaceFile('package.json');
    const root = rootTarget === null ? null : parseJsonFile(rootTarget);
    let patterns: string[] = [];
    const pnpmTarget = followWorkspaceFile('pnpm-workspace.yaml');
    if (pnpmTarget !== null) {
      try {
        patterns = parsePnpmWorkspace(this.vfs.read(pnpmTarget) ?? '');
      } catch {
        uncertain = true;
      }
    } else if (!this.isFileOrSymlink('pnpm-workspace.yaml')) {
      const field = root?.['workspaces'];
      const list = Array.isArray(field) ? field : typeof field === 'object' && field !== null ? (field as Record<string, unknown>)['packages'] : [];
      patterns = Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string') : [];
    }
    const includes = patterns.filter((p) => !p.startsWith('!')).map((p) => globToRegExp(trimSlashes(p)));
    const excludes = patterns.filter((p) => p.startsWith('!')).map((p) => globToRegExp(trimSlashes(p.slice(1))));
    const byName = new Map<string, string>();
    const members: string[] = [];
    const claim = (name: unknown, dir: string): void => {
      if (typeof name !== 'string') {
        return;
      }
      if (byName.has(name)) {
        uncertain = true; // two packages with one name: which one a bare import loads is unknowable here
        return;
      }
      byName.set(name, dir);
    };
    for (const file of this.vfs.files()) {
      if (!file.endsWith('/package.json')) {
        continue;
      }
      const dir = dirname(file);
      if (includes.some((re) => re.test(dir)) && !excludes.some((re) => re.test(dir))) {
        members.push(dir);
        claim(readJson(file)?.['name'], dir);
      }
    }
    if (root !== null && !byName.has(String(root['name']))) {
      claim(root['name'], '');
    }
    const names = [...byName].map(([name, dir]) => `${name}=${dir}`).sort(compareStrings);
    this.workspaceCache = { configs, absent, byName, names, members: members.sort(compareStrings), uncertain };
    return this.workspaceCache;
  }

  private resolveGlob(request: ResolveRequest, ev: Evidence): void {
    const patterns = request.patterns ?? null;
    if (patterns === null) {
      ev.note('non-literal');
      return;
    }
    const fromDir = dirname(request.from);
    const baseDir =
      request.base === undefined
        ? fromDir
        : request.base.startsWith('/')
          ? joinPath(this.owner(request.from, ev), `.${request.base}`)
          : joinPath(fromDir, request.base);
    if (baseDir === null) {
      ev.note('outside repository');
      return;
    }
    const absolute: string[] = [];
    for (const pattern of patterns) {
      const negated = pattern.startsWith('!');
      const body = negated ? pattern.slice(1) : pattern;
      const expanded = expandGlobBraces(body);
      if (expanded === null) {
        ev.note('unsupported glob');
        return;
      }
      for (const variant of expanded) {
        const path = variant.startsWith('/') ? joinPath(this.owner(request.from, ev), `.${variant}`) : joinPath(baseDir, variant);
        if (path === null) {
          ev.note('outside repository');
          return;
        }
        const normalized = rewriteNegatedClasses(path);
        absolute.push(negated ? `!${normalized}` : normalized);
      }
    }
    const matches = matchGlobs(this.vfs.files(), absolute);
    for (const match of matches) {
      ev.targets.add(match);
    }
    ev.globs.set(globKey(absolute), { matches, patterns: absolute });
  }

  /**
   * `new URL(spec, import.meta.url)` names an asset or a directory. A directory's files are all
   * dependencies, since the code may read any of them, and the glob over them records files that
   * appear. A missing path may yet become a directory. A symlink below the directory is followed to
   * the file it names; one that leads to a directory or out of the repository leaves the URL
   * unresolved, since what the code could read below it is unknowable.
   */
  private resolveUrl(target: string, ev: Evidence): void {
    const kind = this.probe(target, ev);
    if (kind === null) {
      ev.dirs.add(target);
      return;
    }
    if (kind !== 'dir') {
      return;
    }
    const pattern = target === '' ? '**' : `${escapeGlob(target)}/**`;
    const matches = matchGlobs(this.vfs.files(), [pattern]);
    ev.globs.set(globKey([pattern]), { matches, patterns: [pattern] });
    for (const match of matches) {
      const link = new Evidence();
      this.probe(match, link);
      if (link.reason !== undefined) {
        ev.note(link.reason);
        if (link.uncertain) {
          ev.uncertain = true;
        }
        ev.targets.clear();
        return;
      }
      for (const path of link.targets) {
        ev.targets.add(path);
      }
    }
  }

  /** `__mocks__/<name>` next to each resolved module, as Jest and Vitest manual mocks are found. */
  private mockCandidates(ev: Evidence): void {
    for (const target of [...ev.targets]) {
      if (target.split('/').includes('__mocks__')) {
        continue;
      }
      const dir = joinPath(dirname(target), '__mocks__')!;
      const file = target.slice(target.lastIndexOf('/') + 1);
      const stem = file.includes('.') ? file.slice(0, file.indexOf('.')) : file;
      ev.dirs.add(dir);
      if (this.vfs.kind(dir) === 'symlink' || this.belowSymlink(dir)) {
        ev.note('symlinked directory');
        ev.uncertain = true;
        continue;
      }
      for (const extension of ['', ...EXTENSIONS]) {
        this.probeIfPresent(`${dir}/${stem}${extension}`, ev);
      }
    }
  }

  /** Jest uses `<root>/__mocks__/<package>` automatically for node_modules packages. */
  private rootMocks(name: string, from: string, ev: Evidence): void {
    for (const root of new Set(['', this.owner(from, ev)])) {
      const mocks = joinPath(root, '__mocks__')!;
      ev.dirs.add(mocks);
      const scoped = name.startsWith('@') ? `${mocks}/${name.slice(0, name.indexOf('/'))}` : null;
      if (scoped !== null) {
        ev.dirs.add(scoped);
      }
      if (this.vfs.kind(mocks) === 'symlink' || (scoped !== null && this.vfs.kind(scoped) === 'symlink') || this.belowSymlink(mocks)) {
        ev.note('symlinked directory');
        ev.uncertain = true;
        continue;
      }
      for (const extension of ['', ...EXTENSIONS]) {
        this.probeIfPresent(`${mocks}/${name}${extension}`, ev);
      }
    }
  }

  private isFileOrSymlink(path: string): boolean {
    const kind = this.vfs.kind(path);
    return kind === 'file' || kind === 'symlink';
  }

  private probeIfPresent(path: string, ev: Evidence): void {
    if (this.isFileOrSymlink(path)) {
      this.probe(path, ev);
    }
  }

  /**
   * Follows relative in-repo symlinks up to depth 8, recording every symlink hop and the final
   * regular file (or missing path when dangling). Stops with a reason when a link cannot be
   * followed.
   */
  private followFile(path: string): { readonly target: string | null; readonly files: readonly string[]; readonly absent: readonly string[]; readonly reason: string | undefined } {
    const files: string[] = [];
    const absent: string[] = [];
    const seen = new Set<string>();
    let cur = path;
    for (let depth = 0; ; depth++) {
      if (this.belowSymlink(cur)) {
        absent.push(cur);
        return { target: null, files, absent, reason: 'symlinked directory' };
      }
      const kind = this.vfs.kind(cur);
      if (kind === 'file') {
        files.push(cur);
        return { target: cur, files, absent, reason: undefined };
      }
      if (kind !== 'symlink') {
        if (kind === 'dir') {
          return { target: null, files, absent, reason: depth === 0 ? undefined : 'symlinked directory' };
        }
        if (kind === 'submodule') {
          return { target: null, files, absent, reason: 'submodule' };
        }
        absent.push(cur);
        return { target: null, files, absent, reason: undefined };
      }
      if (seen.has(cur)) {
        return { target: null, files, absent, reason: 'resolution cycle' };
      }
      if (depth > 8) {
        return { target: null, files, absent, reason: 'symlink outside repository' };
      }
      seen.add(cur);
      files.push(cur);
      const raw = this.vfs.read(cur) ?? '';
      const next = raw.startsWith('/') ? null : joinPath(dirname(cur), raw);
      if (next === null) {
        return { target: null, files, absent, reason: 'symlink outside repository' };
      }
      cur = next;
    }
  }

  /** Records what is at `path`; follows symlinks; anything below a symlinked directory is unknowable. */
  private probe(path: string, ev: Evidence): EntryKind | null {
    if (this.belowSymlink(path)) {
      ev.note('symlinked directory');
      ev.uncertain = true;
      ev.absent.add(path);
      return null;
    }
    const kind = this.vfs.kind(path);
    if (kind === 'file') {
      ev.targets.add(path);
    } else if (kind === 'dir') {
      ev.dirs.add(path);
    } else if (kind === 'symlink') {
      const followed = this.followFile(path);
      for (const miss of followed.absent) {
        ev.absent.add(miss);
      }
      if (followed.reason !== undefined) {
        ev.note(followed.reason);
        ev.uncertain = true;
      } else {
        for (const file of followed.files) {
          ev.targets.add(file);
        }
      }
    } else if (kind === 'submodule') {
      ev.note('submodule');
      ev.uncertain = true;
    } else {
      ev.absent.add(path);
    }
    return kind;
  }

  private belowSymlink(path: string): boolean {
    for (let dir = dirname(path); dir !== ''; dir = dirname(dir)) {
      if (this.vfs.kind(dir) === 'symlink') {
        return true;
      }
    }
    return false;
  }

  /** Silently reads and caches a `package.json` (following in-repo symlinks) without recording it in `Evidence`; `undefined` when missing. */
  private readPackageJson(path: string): Record<string, unknown> | null | undefined {
    if (!this.isFileOrSymlink(path)) {
      return undefined;
    }
    const target = this.vfs.kind(path) === 'file' ? path : this.followFile(path).target;
    if (target === null) {
      return null;
    }
    return this.parsePackageJsonTarget(target);
  }

  private parsePackageJsonTarget(target: string): Record<string, unknown> | null {
    let json = this.packageJsonCache.get(target);
    if (json === undefined) {
      try {
        const parsed: unknown = JSON.parse(this.vfs.read(target) ?? '');
        json = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
      } catch {
        json = null;
      }
      this.packageJsonCache.set(target, json);
    }
    return json;
  }

  private followConfig(path: string, ev: Evidence): string | null {
    const followed = this.followFile(path);
    for (const file of followed.files) {
      ev.configs.add(file);
    }
    for (const miss of followed.absent) {
      ev.absent.add(miss);
    }
    if (followed.target === null) {
      ev.uncertain = true;
      if (followed.reason !== undefined) {
        ev.note(followed.reason);
      }
    }
    return followed.target;
  }

  /** The parsed package.json in `dir`, recorded as a config (or an absent probe). */
  private packageJson(dir: string, ev: Evidence): Record<string, unknown> | null {
    const path = joinPath(dir, 'package.json')!;
    if (!this.isFileOrSymlink(path)) {
      ev.absent.add(path);
      return null;
    }
    const target = this.followConfig(path, ev);
    if (target === null) {
      ev.note('invalid package.json');
      return null;
    }
    const json = this.parsePackageJsonTarget(target);
    if (json === null) {
      ev.uncertain = true;
      ev.note('invalid package.json');
    }
    return json;
  }
}

/**
 * Targets of `exports` (or `imports`) for a subpath, as a union over every condition except
 * `types`: null when no key matches, an empty list when the match is excluded.
 */
export function exportsTargets(field: unknown, subpath: string, imports = false): string[] | null {
  let map: Record<string, unknown>;
  if (typeof field === 'string' || Array.isArray(field) || (isRecord(field) && !imports && !Object.keys(field).some((key) => key.startsWith('.')))) {
    map = { '.': field };
  } else if (isRecord(field)) {
    map = field;
  } else {
    return null;
  }
  if (Object.hasOwn(map, subpath) && !subpath.includes('*')) {
    return targetsOf(map[subpath], null);
  }
  let best: string | null = null;
  let star = '';
  for (const key of Object.keys(map)) {
    const at = key.indexOf('*');
    if (at === -1 || key.includes('*', at + 1)) {
      continue;
    }
    const prefix = key.slice(0, at);
    const suffix = key.slice(at + 1);
    if (subpath.startsWith(prefix) && subpath !== prefix && subpath.length >= key.length && subpath.endsWith(suffix)) {
      if (best === null || patternKeyCompare(best, key) === 1) {
        best = key;
        star = subpath.slice(prefix.length, subpath.length - suffix.length);
      }
    }
  }
  return best === null ? null : targetsOf(map[best], star);
}

/** Node's PATTERN_KEY_COMPARE: 1 when `b` is the more specific key. */
function patternKeyCompare(a: string, b: string): number {
  const aStar = a.indexOf('*');
  const bStar = b.indexOf('*');
  const baseA = aStar === -1 ? a.length : aStar + 1;
  const baseB = bStar === -1 ? b.length : bStar + 1;
  if (baseA > baseB) {
    return -1;
  }
  if (baseB > baseA) {
    return 1;
  }
  if (aStar === -1) {
    return 1;
  }
  if (bStar === -1) {
    return -1;
  }
  return a.length > b.length ? -1 : b.length > a.length ? 1 : 0;
}

function targetsOf(value: unknown, star: string | null): string[] {
  if (typeof value === 'string') {
    return [star === null ? value : value.replaceAll('*', star)];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => targetsOf(item, star));
  }
  if (isRecord(value)) {
    return Object.entries(value).flatMap(([condition, item]) => (condition === 'types' || condition === 'typings' ? [] : targetsOf(item, star)));
  }
  return [];
}

const NO_EVIDENCE: PathEvidence = { targets: [], absent: [], dirs: [], configs: [] };

function finish(ev: Evidence, isGlob: boolean): Resolution {
  const targets = [...ev.targets].sort(compareStrings);
  const absent = [...ev.absent].filter((path) => !ev.targets.has(path)).sort(compareStrings);
  const dirs = [...ev.dirs].sort(compareStrings);
  const configs = [...ev.configs].sort(compareStrings);
  const packageNames = [...ev.packageNames].sort(compareStrings);
  const packageName = packageNames[0];
  // A workspace import that finds no file is unresolved, never external: its member's files decide.
  // So does an import of a name linked to a directory in the repository (M6, probe 5).
  const linkedDir = (ev.links ?? []).some((path) => !isOutsideRepository(path) && !TARBALL.test(path));
  const kind: ResolutionKind = isGlob
    ? ev.reason === undefined
      ? 'file'
      : 'unresolved'
    : targets.length > 0
      ? 'file'
      : packageName !== undefined && ev.workspace === undefined && !linkedDir && ev.reason === undefined
        ? 'external'
        : 'unresolved';
  return {
    kind,
    targets,
    absent,
    dirs,
    configs,
    globs: [...ev.globs].sort(([a], [b]) => compareStrings(a, b)).map(([key, glob]) => ({ key, ...glob })),
    ...(packageName === undefined ? {} : { packageName, packageNames }),
    ...(ev.workspace === undefined ? {} : { workspace: ev.workspace }),
    ...(ev.links === undefined ? {} : { links: ev.links }),
    ...(kind === 'unresolved' ? { reason: ev.reason ?? 'not found' } : ev.uncertain && ev.reason !== undefined ? { reason: ev.reason } : {}),
    ...(ev.uncertain ? { uncertain: true as const } : {}),
    hubs: [...ev.hubs].sort(compareStrings),
    // What a hub recorded is covered by the importer's edge to that hub.
    direct: {
      targets: targets.filter((path) => !ev.fromHubs.targets.has(path)),
      absent: absent.filter((path) => !ev.fromHubs.absent.has(path)),
      dirs: dirs.filter((path) => !ev.fromHubs.dirs.has(path)),
      configs: configs.filter((path) => !ev.fromHubs.configs.has(path)),
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A `file:` dependency on a packed tarball, not a directory. */
const TARBALL = /\.(?:tgz|tar\.gz|tar)$/;

/** A link path (`Resolution.links`) that leaves the repository: `../`-prefixed, or absolute. */
export function isOutsideRepository(path: string): boolean {
  return path === '..' || path.startsWith('../') || path.startsWith('/') || /^[A-Za-z]:/.test(path);
}

/**
 * The path a `file:`, `link:` or `portal:` specifier names from the declaring package's directory:
 * POSIX, relative to the repository root, `../`-prefixed outside it, as given when absolute; null
 * for any other specifier.
 */
function linkTarget(dir: string, spec: string): string | null {
  const match = /^(?:file|link|portal):(?:\/\/)?(.*)$/.exec(spec.trim());
  if (match === null) {
    return null;
  }
  const relative = match[1]!.replace(/\\/g, '/');
  if (relative.startsWith('/') || /^[A-Za-z]:/.test(relative)) {
    return relative;
  }
  const out: string[] = [];
  for (const segment of `${dir}/${relative}`.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..' && out.length > 0 && out[out.length - 1] !== '..') {
      out.pop();
    } else {
      out.push(segment);
    }
  }
  return out.join('/');
}

/** The fields of a package.json whose values are specifiers by dependency name. */
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;

/**
 * Every declared (name, specifier) pair of a package.json that may be a link: its dependency
 * fields, and for the root its `resolutions`, `overrides` and `pnpm.overrides`, whose keys are
 * selectors (`a>b`, `a/b`, `**\/b`, `b@1`) that name the overridden package last.
 */
function declaredLinks(json: Record<string, unknown> | null, root: boolean): [string, string][] {
  const out: [string, string][] = [];
  if (json === null) {
    return out;
  }
  for (const field of DEPENDENCY_FIELDS) {
    const deps = json[field];
    if (isRecord(deps)) {
      for (const [name, spec] of Object.entries(deps)) {
        if (typeof spec === 'string') {
          out.push([name, spec]);
        }
      }
    }
  }
  if (root) {
    const pnpm = json['pnpm'];
    const overrides = [json['resolutions'], json['overrides'], isRecord(pnpm) ? pnpm['overrides'] : undefined];
    const walk = (value: unknown, parent: string): void => {
      if (!isRecord(value)) {
        return;
      }
      for (const [key, spec] of Object.entries(value)) {
        const name = key === '.' ? parent : selectorName(key);
        if (typeof spec === 'string') {
          out.push([name, spec]);
        } else {
          walk(spec, name);
        }
      }
    };
    for (const value of overrides) {
      walk(value, '');
    }
  }
  return out;
}

/** The package an override's selector names last: `a>b@1` and `**\/a/@s/b` give `b` and `@s/b`. */
function selectorName(key: string): string {
  const last = key.split('>').pop()!.trim();
  const parts = last.split('/');
  const tail = parts.length >= 2 && parts[parts.length - 2]!.startsWith('@') ? `${parts[parts.length - 2]}/${parts[parts.length - 1]}` : parts[parts.length - 1]!;
  const at = tail.indexOf('@', 1);
  return at === -1 ? tail : tail.slice(0, at);
}

/** Drops a Vite query (`?raw`) or hash; a leading `#` is a subpath import, not a hash. */
function stripQuery(specifier: string): string {
  const query = specifier.search(/[?#]/);
  return query > 0 ? specifier.slice(0, query) : specifier;
}

function trimSlashes(pattern: string): string {
  return pattern.replace(/^\.\//, '').replace(/\/+$/, '');
}

/** The digest key for a pattern-based glob node, avoiding collisions on `|` in patterns (L2). */
export function globKey(patterns: readonly string[]): string {
  return createHash('sha256').update(canonicalJson(patterns)).digest('hex');
}

export function dirname(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
}

/** Joins and normalizes POSIX paths; null when the result would leave the repository. */
export function joinPath(dir: string, relative: string): string | null {
  const parts = dir === '' ? [] : dir.split('/');
  for (const segment of relative.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (parts.length === 0) {
        return null;
      }
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const MAX_GLOB_EXPANSIONS = 256;

function parseBraceGroup(
  pattern: string,
  open: number,
): { readonly close: number; readonly alts: readonly string[]; readonly hasNested: boolean; readonly hasMeta: boolean } | null {
  const alts: string[] = [];
  let depth = 1;
  let start = open + 1;
  let hasNested = false;
  let hasMeta = false;
  for (let j = open + 1; j < pattern.length; j++) {
    const c = pattern[j]!;
    if (c === '[') {
      hasMeta = true;
      const classClose = pattern.indexOf(']', j + 1);
      if (classClose !== -1) {
        j = classClose;
      }
      continue;
    }
    if (c === '{') {
      depth++;
      hasNested = true;
    } else if (c === '}') {
      depth--;
      if (depth === 0) {
        alts.push(pattern.slice(start, j));
        return { close: j, alts, hasNested, hasMeta };
      }
    } else if (c === ',' && depth === 1) {
      alts.push(pattern.slice(start, j));
      start = j + 1;
    } else if (c === '*' || c === '?') {
      hasMeta = true;
    }
  }
  return null;
}

function needsBraceExpansion(alts: readonly string[], hasNested: boolean, hasMeta: boolean, rest: string): boolean {
  if (hasNested || hasMeta) {
    return true;
  }
  const restHasParent = rest.includes('..');
  return alts.some(
    (alt) =>
      alt === '.' ||
      alt === '..' ||
      alt.startsWith('/') ||
      alt.startsWith('./') ||
      alt.startsWith('../') ||
      alt.includes('/./') ||
      alt.includes('/../') ||
      alt.endsWith('/.') ||
      alt.endsWith('/..') ||
      (restHasParent && alt.includes('/')),
  );
}

/**
 * Expands brace groups that the stored glob dialect cannot represent directly (nested `{...}`,
 * glob meta-characters inside `{...}`, or path-navigation segments). Simple `{a,b}` stays intact
 * so existing glob keys and hashes do not move. Returns null on unbalanced or oversized braces.
 */
function expandGlobBraces(pattern: string, force = false): string[] | null {
  if (!pattern.includes('{')) {
    return [pattern];
  }
  const parts: string[][] = [];
  let literal = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === '[') {
      const close = pattern.indexOf(']', i + 1);
      if (close === -1) {
        literal += pattern.slice(i);
        break;
      }
      literal += pattern.slice(i, close + 1);
      i = close;
      continue;
    }
    if (ch !== '{') {
      literal += ch;
      continue;
    }
    if (literal !== '') {
      parts.push([literal]);
      literal = '';
    }
    const group = parseBraceGroup(pattern, i);
    if (group === null) {
      return null;
    }
    if (force || needsBraceExpansion(group.alts, group.hasNested, group.hasMeta, pattern.slice(group.close + 1))) {
      const expanded: string[] = [];
      for (const alt of group.alts) {
        const sub = expandGlobBraces(alt, true);
        if (sub === null || expanded.length + sub.length > MAX_GLOB_EXPANSIONS) {
          return null;
        }
        expanded.push(...sub);
      }
      parts.push(expanded);
    } else {
      parts.push([pattern.slice(i, group.close + 1)]);
    }
    i = group.close;
  }
  if (literal !== '') {
    parts.push([literal]);
  }
  let acc = [''];
  for (const choices of parts) {
    if (acc.length * choices.length > MAX_GLOB_EXPANSIONS) {
      return null;
    }
    acc = acc.flatMap((prefix) => choices.map((choice) => prefix + choice));
  }
  return acc;
}

/** Rewrites POSIX `[!...]` glob negation to JS RegExp `[^/...]`, preserving `[!]` as literal `!`. */
function rewriteNegatedClasses(pattern: string): string {
  if (!pattern.includes('[!')) {
    return pattern;
  }
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] !== '[') {
      out += pattern[i]!;
      continue;
    }
    const close = pattern.indexOf(']', i + 1);
    if (close === -1) {
      out += pattern.slice(i);
      break;
    }
    const content = pattern.slice(i + 1, close);
    out += content.length > 1 && content.startsWith('!') ? `[^/${content.slice(1)}]` : pattern.slice(i, close + 1);
    i = close;
  }
  return out;
}
