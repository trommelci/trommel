// The static impact graph of one snapshot (architecture §3.1, §3.2), as the map a plan starts from.
// On disk it is a SMAP file (../smap/smap.ts, docs/smap-format.md); `trommel graph` prints the same
// map as canonical JSON. Every module file is lexed from its git blob,
// every import resolved, and everything a resolution recorded becomes an edge, so a test depends
// on every file, absent path, directory listing, glob, config and package that could change what
// it loads. What cannot be decided is not dropped: it becomes a `u:` node, always treated as changed
// (DECISIONS 23).
//
// The map is a function of the tree, the config and the engine only (ADR-0003, DECISIONS 28). It
// holds nothing about the machine that built it, so one tree gives the same bytes on every OS and
// Node version; test/graph/golden.test.ts pins that.
//
// Probes shared by every importer of a path or a directory live in resolution hubs (ADR-0003,
// DECISIONS 32). A hub node `r:<path>` or `c:<dir>` links to the files and configs that exist, and
// its hash covers which of its candidates exist, so an absent candidate is no node at all. A plan
// recomputes the hub at the head to compare it.
import { createHash } from 'node:crypto';

import { canonicalJson } from '../canonical-json.ts';
import type { TreeIndex } from '../git/diff.ts';
import type { ObjectFormat } from '../git/git.ts';
import { jsxImportSources } from '../lex/pragma.ts';
import { dialectOf, lexImportsFromBytes, type ImportRecord, type LexResult } from '../lex/ts.ts';
import type { Lockfile, LockfileKind } from '../lockfile/lockfile.ts';
import { lockfileFromModel, type ResolvedModel } from '../lockfile/model.ts';
import { loadsFromNodeModules, nestedProjects, projectOf, type NestedProject } from '../lockfile/nested.ts';
import { detectLockfile, LOCKFILE_PATHS, npmLockfile, parseNpmLockfile, type Unparseable } from '../lockfile/npm.ts';
import { parsePnpmLockfile } from '../lockfile/pnpm.ts';
import { parseYarnBerryLockfile } from '../lockfile/yarn-berry.ts';
import { parseYarnClassicLockfile, type ClassicWorkspace } from '../lockfile/yarn-classic.ts';
import { matchGlobs } from '../resolve/glob.ts';
import { dirname, isOutsideRepository, Resolver, type Hub, type Resolution, type Vfs } from '../resolve/resolver.ts';
import { aliasRecords, type RunnerAlias } from './alias.ts';
import { DECLARED, STATIC } from './graph.ts';
import { loadedKind, stylesheetImports, unlexedCause } from './loaded.ts';

/** The version of this in-memory model and of its canonical JSON. The file format has its own number (../smap/container.ts). */
export const MAP_VERSION = 1;
/**
 * What builds the graph and how a plan reads it; a map built by another engine is invalid (L3).
 * `trommel-static-2` has no `e:` nodes: a plan no longer compares the environment (DECISIONS 28).
 * `trommel-static-3` has resolution hubs, whose hashes a plan recomputes (DECISIONS 32).
 * `trommel-static-4` reads pnpm and yarn lockfiles, whose maps have new `p:` nodes (DECISIONS 37).
 * `trommel-static-5` keys `g:glob:` nodes by the SHA-256 of canonical JSON of their pattern lists (L2).
 * `trommel-static-6` has a lockfile node that every entry and npm install location depends on, and
 * every name node, for phantom dependencies (DECISIONS 45); and it gives a bare import of a workspace
 * package the edge of the lockfile's lookup too, since a nearer installed copy can shadow the member
 * (DECISIONS 46). One bump covers both.
 */
export const ENGINE = 'trommel-static-6';

const MODULE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** `.d.ts`, `.d.mts`, `.d.cts` and arbitrary-extension declarations such as `.d.css.ts`. */
const DECLARATION = /\.d\.(?:[^/]*\.)?[cm]?ts$/;

/** A JavaScript or TypeScript module, declaration files included. Every one is a graph node. */
export function isModule(path: string): boolean {
  return MODULE.test(path);
}

/** A module that runs, so its imports are edges. Declaration files never run (DECISIONS 23). */
export function isLexed(path: string): boolean {
  return MODULE.test(path) && !DECLARATION.test(path);
}

export type LockfileState =
  | { readonly kind: 'parsed'; readonly lockfile: Lockfile }
  | { readonly kind: 'unparseable'; readonly paths: readonly string[]; readonly reason: string }
  | { readonly kind: 'none' };

/**
 * The root lockfile of a snapshot, behind the `Lockfile` interface when it can be read (spec
 * 2026-11-15-pnpm-yarn-lockfiles §8.2), else every lockfile present and why not.
 */
export function readLockfile(vfs: Vfs): LockfileState {
  const present = LOCKFILE_PATHS.filter((path) => vfs.kind(path) === 'file' || vfs.kind(path) === 'symlink').sort(compareStrings);
  const detected = detectLockfile(new Set(present));
  if (detected.kind === 'none') {
    return { kind: 'none' };
  }
  if (detected.kind === 'unparseable') {
    return { kind: 'unparseable', paths: present, reason: detected.reason };
  }
  const { path } = detected;
  const text = vfs.read(path) ?? '';
  const read = (kind: 'pnpm' | 'yarn-berry' | 'yarn-classic', model: ResolvedModel | Unparseable): LockfileState =>
    'kind' in model ? { kind: 'unparseable', paths: present, reason: model.reason } : { kind: 'parsed', lockfile: lockfileFromModel(kind, path, model) };
  switch (detected.kind) {
    case 'npm': {
      const parsed = parseNpmLockfile(text);
      return parsed.kind === 'npm' ? { kind: 'parsed', lockfile: npmLockfile(parsed, path) } : { kind: 'unparseable', paths: present, reason: parsed.reason };
    }
    case 'pnpm':
      return read('pnpm', parsePnpmLockfile(text));
    case 'yarn': {
      if (!text.includes(CLASSIC_HEADER)) {
        return read('yarn-berry', parseYarnBerryLockfile(text));
      }
      const workspace = classicWorkspace(vfs);
      return typeof workspace === 'string' ? { kind: 'unparseable', paths: present, reason: workspace } : read('yarn-classic', parseYarnClassicLockfile(text, workspace));
    }
  }
}

/** The line classic yarn writes at the top of its lockfile; a yarn.lock without it is Berry's. */
const CLASSIC_HEADER = '# yarn lockfile v1';
const DECLARATION_FIELDS: readonly string[] = ['dependencies', 'devDependencies', 'optionalDependencies'];

/**
 * What classic yarn's lockfile does not say (spec §6.4): the root and every workspace member as
 * importers, each with the names its own package.json declares, and the workspace packages by name.
 * A package.json that cannot be read is the reason the lockfile is unparseable: its declarations
 * decide what a file loads, and nothing is guessed.
 */
function classicWorkspace(vfs: Vfs): ClassicWorkspace | string {
  const workspaces = new Resolver(vfs).workspaces();
  const importers = new Map<string, ReadonlyMap<string, string>>();
  for (const dir of ['', ...workspaces.members]) {
    if (importers.has(dir)) {
      continue;
    }
    const path = dir === '' ? 'package.json' : `${dir}/package.json`;
    const declared = declarations(vfs.read(path));
    if (declared === null) {
      return `${path} cannot be read`;
    }
    importers.set(dir, declared);
  }
  return { importers, packages: workspaces.byName };
}

/** The string-valued entries of a package.json's three dependency fields, a later field winning; null if it cannot be read. */
function declarations(text: string | null): Map<string, string> | null {
  let json: unknown;
  try {
    json = JSON.parse(text ?? '');
  } catch {
    return null;
  }
  if (!isRecord(json)) {
    return null;
  }
  const declared = new Map<string, string>();
  for (const field of DECLARATION_FIELDS) {
    const value = json[field];
    if (value === undefined) {
      continue;
    }
    if (!isRecord(value)) {
      return null;
    }
    for (const [name, range] of Object.entries(value)) {
      if (typeof range === 'string') {
        declared.set(name, range);
      }
    }
  }
  return declared;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type MapLockfile =
  | { readonly kind: LockfileKind; readonly path: string }
  | { readonly kind: 'unparseable'; readonly paths: readonly string[]; readonly reason: string }
  | { readonly kind: 'none' };

export interface TrommelMap {
  readonly version: number;
  readonly engine: string;
  readonly objectFormat: ObjectFormat;
  readonly rootTree: string;
  /** Paths that are not valid UTF-8; non-zero makes every plan from this map run everything. */
  readonly undecodable: number;
  /** The blob id of trommel.config.json, or null without one. */
  readonly config: string | null;
  readonly lockfile: MapLockfile;
  /** Every `ls-tree -r -t` entry as [mode, oid, path], sorted by path: the base of the next diff. */
  readonly snapshot: readonly (readonly [string, string, string])[];
  /** Node key → hash; null is ⊥, a path or package that does not exist. */
  readonly nodes: Readonly<Record<string, string | null>>;
  /** Adjacency: dependent → { dependency → provenance bits }. */
  readonly edges: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** The patterns behind each pattern-based g: node; `g:workspaces` is recomputed by the resolver. */
  readonly globs: Readonly<Record<string, readonly string[]>>;
  readonly tests: readonly string[];
  /** `u:` node → why the file is uncertain. */
  readonly uncertain: Readonly<Record<string, readonly string[]>>;
}

/** Why a file became uncertain (`DECISIONS 63`), in the order of `map.uncertain[key]`. */
export type CauseKind =
  | 'lexer'
  | 'non-literal'
  | 'unlexed'
  | 'resolution'
  | 'nested-lockfile'
  | 'jsx-runtime'
  | 'alias'
  | 'stylesheet'
  | 'symlink';

/** Cause kinds that dynamic observation can clear when a test covers the file (`DECISIONS 63`). */
export const CLEARABLE: ReadonlySet<CauseKind> = new Set(['lexer', 'non-literal', 'unlexed']);

export interface StaticAnalysis {
  readonly map: TrommelMap;
  /** Parallel to `map.uncertain[key]`: one kind for every cause. */
  readonly causeKinds: Readonly<Record<string, readonly CauseKind[]>>;
}

export interface DeclaredRule {
  readonly match: string;
  readonly affects: string;
  /**
   * What the tests depend on (DECISIONS 67): by default, which files match and what they hold;
   * with `names`, only which files match; with `required`, both, and the tests are uncertain when
   * nothing matches.
   */
  readonly on?: 'names' | 'required';
}

export interface StaticInput {
  readonly objectFormat: ObjectFormat;
  readonly index: TreeIndex;
  /** The same snapshot as `index`, for the resolver. */
  readonly vfs: Vfs;
  /** Blob bytes of every file `isLexed` or `isStylesheet` accepts. */
  readonly sources: ReadonlyMap<string, Uint8Array>;
  readonly tests: readonly string[];
  /** `inputs.global` patterns: every test depends on what they match. */
  readonly global?: readonly string[];
  readonly declared?: readonly DeclaredRule[];
  readonly config?: string | null;
  /** The runner aliases that trommel.config.json declares (DECISIONS 49). */
  readonly aliases?: readonly RunnerAlias[];
}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** The hash of an `f:` node: the blob id, prefixed by the mode unless it is a regular file. */
export function fileHash(index: TreeIndex, path: string): string | null {
  const entry = index.entry(path);
  if (entry === undefined || entry.type === 'tree') {
    return null;
  }
  return entry.mode === '100644' ? entry.oid : `${entry.mode}:${entry.oid}`;
}

/** The hash of a `d:` node: SHA-256 of the sorted names and kinds; null for a missing directory. */
export function listingHash(index: TreeIndex, dir: string): string | null {
  const listing = index.listing(dir);
  return listing === null ? null : sha256(canonicalJson(listing));
}

/** The hash of a `g:` node: SHA-256 of the sorted matches. */
export function globHash(matches: readonly string[]): string {
  return sha256(canonicalJson([...matches].sort(compareStrings)));
}

/**
 * The hash of an `r:` or `c:` hub: SHA-256 of what it recorded, each probed directory with its
 * listing. Which candidates exist is in it, and what an existing one holds is left to the hub's
 * edges, so editing a target or a config changes that file's node and not the hub.
 */
export function hubHash(index: TreeIndex, hub: Hub): string {
  return sha256(
    canonicalJson({
      absent: hub.absent,
      configs: hub.configs,
      dirs: hub.dirs.map((dir) => [dir, listingHash(index, dir)]),
      hubs: hub.hubs,
      reason: hub.reason ?? null,
      targets: hub.targets,
      uncertain: hub.uncertain === true,
    }),
  );
}

/** Whether `key` names a resolution hub. */
export function isHub(key: string): boolean {
  return key.startsWith('r:') || key.startsWith('c:');
}

/**
 * A hub that only found its own path as an existing file adds nothing that file's node does not
 * already hold: the file's hash changes whenever the path stops being exactly that file.
 */
function isExactFile(hub: Hub): boolean {
  return (
    hub.key.startsWith('r:') &&
    hub.targets.length === 1 &&
    hub.targets[0] === hub.key.slice(2) &&
    hub.absent.length === 0 &&
    hub.dirs.length === 0 &&
    hub.configs.length === 0 &&
    hub.hubs.length === 0 &&
    hub.reason === undefined &&
    hub.uncertain !== true
  );
}

class MapBuilder {
  readonly nodes = new Map<string, string | null>();
  readonly edges = new Map<string, Map<string, number>>();
  readonly globs = new Map<string, readonly string[]>();
  readonly causes = new Map<string, { readonly text: string; readonly kind: CauseKind }[]>();
  /** The node each hub key links to: the hub, or the file of an exact one. */
  private readonly linked = new Map<string, string>();
  private readonly index: TreeIndex;
  private readonly resolver: Resolver;

  constructor(index: TreeIndex, resolver: Resolver) {
    this.index = index;
    this.resolver = resolver;
  }

  /** The node to link to for a hub, added with its edges the first time. */
  hub(key: string): string {
    const known = this.linked.get(key);
    if (known !== undefined) {
      return known;
    }
    const hub = this.resolver.hub(key);
    if (isExactFile(hub)) {
      const file = this.file(hub.targets[0]!);
      this.linked.set(key, file);
      return file;
    }
    this.linked.set(key, key); // before the sub-hubs, which may lead back here
    this.node(key, hubHash(this.index, hub));
    for (const path of [...hub.targets, ...hub.configs]) {
      this.edge(key, this.file(path), STATIC);
    }
    for (const sub of hub.hubs) {
      this.edge(key, this.hub(sub), STATIC);
    }
    return key;
  }

  node(key: string, hash: string | null): string {
    if (!this.nodes.has(key)) {
      this.nodes.set(key, hash);
    }
    return key;
  }

  file(path: string): string {
    return this.node(`f:${path}`, fileHash(this.index, path));
  }

  dir(path: string): string {
    return this.node(`d:${path}`, listingHash(this.index, path));
  }

  glob(key: string, matches: readonly string[], patterns?: readonly string[]): string {
    if (patterns !== undefined) {
      this.globs.set(key, patterns);
    }
    return this.node(key, globHash(matches));
  }

  edge(from: string, to: string, provenance: number): void {
    let out = this.edges.get(from);
    if (out === undefined) {
      out = new Map();
      this.edges.set(from, out);
    }
    out.set(to, (out.get(to) ?? 0) | provenance);
  }

  uncertain(path: string, cause: string, kind: CauseKind): void {
    const list = this.causes.get(path) ?? [];
    list.push({ text: cause, kind });
    this.causes.set(path, list);
  }
}

export function buildStaticMap(input: StaticInput): TrommelMap {
  return analyzeStatic(input).map;
}

export function analyzeStatic(input: StaticInput): StaticAnalysis {
  const { index, vfs } = input;
  const lockfile = readLockfile(vfs);
  const resolver = new Resolver(vfs, lockfile.kind === 'parsed' ? lockfile.lockfile.links?.() : undefined);
  const b = new MapBuilder(index, resolver);
  const files = vfs.files();

  // The lockfile's nodes and their edges, whatever its format (spec 2026-11-15-pnpm-yarn-lockfiles
  // §8.2), the lockfile node and every name node included (DECISIONS 45). Hashed nodes first, then
  // the ⊥ nodes, so a missing dependency can never shadow an installed one.
  if (lockfile.kind === 'parsed') {
    const { nodes } = lockfile.lockfile;
    for (const [key, hash] of nodes) {
      if (hash !== null) {
        b.node(key, hash);
      }
    }
    for (const [key, hash] of nodes) {
      if (hash === null) {
        b.node(key, null);
      }
    }
    for (const key of nodes.keys()) {
      for (const dependency of lockfile.lockfile.dependencies(key)) {
        b.edge(key, dependency, STATIC);
      }
    }
  }

  for (const path of files) {
    if (isModule(path)) {
      b.file(path);
    }
  }
  const loaded = new Set<string>(); // what imports load, for addLoaded (DECISIONS 48)
  for (const path of files) {
    if (!isLexed(path)) {
      continue;
    }
    const bytes = input.sources.get(path);
    if (bytes === undefined) {
      throw new Error(`static graph: no source bytes for ${path}`);
    }
    const from = b.file(path);
    b.edge(from, b.hub(`c:${dirname(path)}`), STATIC); // the file's own configs
    const lexed = lexImportsFromBytes(bytes, dialectOf(path));
    for (const diagnostic of lexed.diagnostics) {
      b.uncertain(path, `line ${diagnostic.line}: lexer ${diagnostic.code}`, 'lexer');
    }
    for (const record of lexed.imports) {
      if (record.typeOnly === true) {
        continue; // `import type` and `export type` are erased in every configuration
      }
      const resolution = resolver.resolve({
        from: path,
        specifier: record.specifier,
        kind: record.kind,
        patterns: record.patterns ?? null,
        ...(record.base === undefined ? {} : { base: record.base }),
      });
      addResolution(b, from, path, record, resolution, lockfile, 'module');
      if (record.kind !== 'url') {
        resolution.targets.forEach((target) => loaded.add(target));
      }
      addAliased(b, from, path, record, input.aliases ?? [], resolver, lockfile, loaded); // DECISIONS 49
    }
    addJsxRuntime(b, resolver, path, bytes, lexed, lockfile);
  }
  addLoaded(b, input, resolver, lockfile, loaded);
  addNestedProjects(b, input, resolver, files);

  const globalKey = input.global !== undefined && input.global.length > 0 ? b.glob('g:inputs.global', matchGlobs(files, input.global), input.global) : null;
  if (globalKey !== null) {
    for (const match of matchGlobs(files, input.global!)) {
      b.edge(globalKey, b.file(match), DECLARED);
    }
  }
  const declared = (input.declared ?? []).map((rule) => {
    const matches = matchGlobs(files, [rule.match]);
    const names = rule.on === 'names';
    const key = b.glob(`g:${names ? 'names' : 'declared'}:${rule.match}`, matches, [rule.match]);
    for (const match of names ? [] : matches) {
      b.edge(key, b.file(match), DECLARED);
    }
    return { key, affects: rule.affects, missing: rule.on === 'required' && matches.length === 0 ? rule.match : null };
  });
  const tests = [...new Set(input.tests)].sort(compareStrings);
  for (const test of tests) {
    const from = b.file(test);
    if (globalKey !== null) {
      b.edge(from, globalKey, DECLARED);
    }
    for (const rule of declared) {
      if (matchGlobs([test], [rule.affects]).length > 0) {
        b.edge(from, rule.key, DECLARED);
        if (rule.missing !== null) {
          b.uncertain(test, `${rule.missing} is declared as a config of this test, and it does not exist`, 'resolution');
        }
      }
    }
  }

  const uncertain: Record<string, string[]> = {};
  const causeKinds: Record<string, CauseKind[]> = {};
  for (const [path, causes] of b.causes) {
    const texts = causes.map((cause) => cause.text);
    const key = b.node(`u:${path}`, sha256(canonicalJson(texts)));
    b.edge(`f:${path}`, key, STATIC);
    uncertain[key] = texts;
    causeKinds[key] = causes.map((cause) => cause.kind);
  }

  return {
    map: {
      version: MAP_VERSION,
      engine: ENGINE,
      objectFormat: input.objectFormat,
      rootTree: index.rootOid,
      undecodable: index.undecodable,
      config: input.config ?? null,
      lockfile: lockfile.kind === 'parsed' ? { kind: lockfile.lockfile.kind, path: lockfile.lockfile.path } : lockfile,
      snapshot: index.entries().map((entry) => [entry.mode, entry.oid, entry.path] as const),
      nodes: Object.fromEntries(b.nodes),
      edges: Object.fromEntries([...b.edges].map(([from, out]) => [from, Object.fromEntries(out)])),
      globs: Object.fromEntries(b.globs),
      tests,
      uncertain,
    },
    causeKinds,
  };
}

export interface PairResolution {
  /** Repository files the pair may load, sorted. */
  readonly targets: readonly string[];
  /** Package names the pair may load from node_modules, sorted. */
  readonly packages: readonly string[];
  readonly builtin: boolean;
  /** The probes as the map would hold them: node → hash, and edges from `f:<importer>` down. */
  readonly nodes: Readonly<Record<string, string | null>>;
  readonly edges: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** Why the map's own resolution of this pair is uncertain; empty when it is certain. Sorted. */
  readonly causes: readonly string[];
}

/** Resolves an observed `(importer, specifier)` pair with the map's own resolver, aliases and lockfile. */
export class PairResolver {
  private readonly index: TreeIndex;
  private readonly lockfile: LockfileState;
  private readonly resolver: Resolver;
  private readonly aliases: readonly RunnerAlias[];
  private readonly nested: readonly NestedProject[];

  constructor(input: Pick<StaticInput, 'index' | 'vfs' | 'aliases'>) {
    this.index = input.index;
    this.lockfile = readLockfile(input.vfs);
    this.resolver = new Resolver(input.vfs, this.lockfile.kind === 'parsed' ? this.lockfile.lockfile.links?.() : undefined);
    this.aliases = input.aliases ?? [];
    this.nested = nestedProjects(input.vfs.files(), this.resolver.workspaces().members);
  }

  /**
   * What decides that no installed package has a Node module's name: in a browser-like environment Vite looks for one
   * before it answers for the module itself (DECISIONS 68). A cause or a target says that there may be one.
   */
  resolveMissing(importer: string, name: string): PairResolution {
    // `util/` names the package, never the module.
    const pair = this.resolve(importer, name.startsWith('node:') ? name : `${name}/`, 'static');
    const missing = this.lockfile.kind === 'parsed' ? `line 0: ${name.split('/')[0]!} is not in ${this.lockfile.lockfile.path}` : null;
    return { ...pair, packages: [], builtin: false, causes: pair.causes.filter((cause) => cause !== missing) };
  }

  resolve(importer: string, specifier: string, kind: 'static' | 'require'): PairResolution {
    const b = new MapBuilder(this.index, this.resolver);
    const from = `f:${importer}`;
    const base: ImportRecord = { kind, specifier, line: 0, start: 0, end: 0 };
    const targets = new Set<string>();
    const packages = new Set<string>();
    const causes = new Set<string>();
    let builtin = false;

    const add = (record: ImportRecord): Resolution => {
      const resolution = this.resolver.resolve({
        from: importer,
        specifier: record.specifier,
        kind: record.kind,
        patterns: record.patterns ?? null,
        ...(record.base === undefined ? {} : { base: record.base }),
      });
      addResolution(b, from, importer, record, resolution, this.lockfile, 'module');
      for (const target of resolution.targets) {
        targets.add(target);
      }
      const names = resolution.packageNames ?? (resolution.packageName === undefined ? [] : [resolution.packageName]);
      for (const name of names) {
        packages.add(name);
      }
      if (resolution.kind === 'builtin') {
        builtin = true;
      }
      return resolution;
    };

    const baseResolution = add(base);
    // The runner looks at its aliases before any package. So where one leads to a file, that no package has the name
    // as it is written leaves nothing open.
    const ofBase = baseResolution.kind === 'external' ? (b.causes.get(importer) ?? []).map((cause) => cause.text) : [];
    let aliased = false;
    for (const item of this.aliases.length === 0 ? [] : aliasRecords(base, importer, this.aliases)) {
      if ('cause' in item) {
        causes.add(item.cause);
      } else {
        aliased = add(item).targets.length > 0 || aliased;
      }
    }
    for (const cause of b.causes.get(importer) ?? []) {
      if (!aliased || !ofBase.includes(cause.text)) {
        causes.add(cause.text);
      }
    }

    const project = projectOf(importer, this.nested);
    if (project !== null) {
      if (loadsFromNodeModules(specifier) && baseResolution.kind !== 'builtin') {
        causes.add(`line 0: ${specifier}: ${project.dir} has its own lockfile`);
        for (const lock of project.lockfiles) {
          b.edge(from, b.file(lock), STATIC);
        }
      } else {
        const pkgKeys = [...(b.edges.get(from)?.keys() ?? [])].filter((key) => key.startsWith('p:')).sort(compareStrings);
        if (pkgKeys.length > 0) {
          for (const key of pkgKeys) {
            causes.add(`${key}: ${project.dir} has its own lockfile`);
          }
          for (const lock of project.lockfiles) {
            b.edge(from, b.file(lock), STATIC);
          }
        }
      }
    }

    return {
      targets: [...targets].sort(compareStrings),
      packages: [...packages].sort(compareStrings),
      builtin,
      nodes: Object.fromEntries(b.nodes),
      edges: Object.fromEntries([...b.edges].map(([node, out]) => [node, Object.fromEntries(out)])),
      causes: [...causes].sort(compareStrings),
    };
  }
}

/**
 * Nested project lockfiles (DECISIONS 47): below a directory that holds its own lockfile and is no
 * workspace member, a bare import loads from that project's install, which the map does not read. So
 * each such import makes its file uncertain, and the file depends on the project's lockfiles, so a
 * change to them reaches its tests. The edges the import got from the root lockfile stay: they
 * cost nothing, and an uncertain file always runs. Only the files below a project are lexed again.
 * An import the engine adds or follows (entries 44, 48, 49) is judged by its edges to root lockfile packages.
 */
function addNestedProjects(b: MapBuilder, input: StaticInput, resolver: Resolver, files: readonly string[]): void {
  const projects = nestedProjects(files, resolver.workspaces().members);
  if (projects.length === 0) {
    return;
  }
  for (const path of files) {
    const project = projectOf(path, projects);
    if (project === null) {
      continue;
    }
    const causes: string[] = [];
    for (const record of isLexed(path) ? lexImportsFromBytes(input.sources.get(path)!, dialectOf(path)).imports : []) {
      const { specifier } = record;
      if (record.typeOnly === true || specifier === null || record.kind === 'url' || record.kind === 'glob' || !loadsFromNodeModules(specifier)) {
        continue;
      }
      if (resolver.resolve({ from: path, specifier, kind: record.kind, patterns: null }).kind === 'builtin') {
        continue;
      }
      causes.push(`line ${record.line}: ${specifier}: ${project.dir} has its own lockfile`);
    }
    // An import the engine adds or follows is no record of the file's own: the JSX automatic runtime's
    // (DECISIONS 44), a loaded stylesheet's (DECISIONS 48) or a runner alias's (DECISIONS 49). Its edge
    // to a package of the root lockfile says that the root's install gave it, which this project's may not.
    if (causes.length === 0) {
      const packages = [...(b.edges.get(`f:${path}`)?.keys() ?? [])].filter((key) => key.startsWith('p:')).sort(compareStrings);
      causes.push(...packages.map((key) => `${key}: ${project.dir} has its own lockfile`));
    }
    for (const cause of causes) {
      b.uncertain(path, cause, 'nested-lockfile');
    }
    for (const lock of causes.length > 0 ? project.lockfiles : []) {
      b.edge(`f:${path}`, b.file(lock), STATIC);
    }
  }
}

function addResolution(
  b: MapBuilder,
  from: string,
  path: string,
  record: ImportRecord,
  resolution: Resolution,
  lockfile: LockfileState,
  origin: 'module' | 'stylesheet',
): void {
  for (const key of resolution.hubs) {
    b.edge(from, b.hub(key), STATIC);
  }
  const { direct } = resolution;
  for (const file of [...direct.targets, ...direct.absent, ...direct.configs]) {
    b.edge(from, b.file(file), STATIC);
  }
  for (const dir of direct.dirs) {
    b.edge(from, b.dir(dir), STATIC);
  }
  for (const glob of resolution.globs) {
    const key = glob.patterns === undefined ? `g:${glob.key}` : `g:glob:${glob.key}`;
    b.edge(from, b.glob(key, glob.matches, glob.patterns), STATIC);
  }

  const label = record.specifier ?? `a ${record.kind} import with a non-literal specifier`;
  const where = `line ${record.line}`;
  const causeKind: CauseKind =
    origin === 'stylesheet' ? 'stylesheet' : record.specifier === null && record.kind !== 'glob' ? 'non-literal' : 'resolution';
  if (resolution.kind === 'unresolved') {
    b.uncertain(path, `${where}: ${label} is unresolved (${resolution.reason ?? 'unknown'})`, causeKind);
  } else if (resolution.uncertain === true) {
    b.uncertain(
      path,
      resolution.reason === undefined
        ? `${where}: ${label} depends on a config that cannot be read`
        : `${where}: ${label} is uncertain (${resolution.reason})`,
      causeKind,
    );
  }
  const names = resolution.packageNames ?? (resolution.packageName === undefined ? [] : [resolution.packageName]);
  if (names.length === 0) {
    return;
  }
  for (const link of resolution.links ?? []) {
    if (isOutsideRepository(link)) {
      // Its files are not in the tree, so no edge can reach them (M6, probe 5).
      b.uncertain(path, `${where}: ${names.join(', ')} is linked outside the repository (${link})`, causeKind);
    }
  }
  // A bare specifier may load from node_modules even when tsconfig paths also found a file, or a
  // workspace package of that name: a nearer installed copy can shadow its link (M6, probe 6).
  const onlyPackage = resolution.kind === 'external';
  if (lockfile.kind === 'parsed') {
    const lock = lockfile.lockfile;
    for (const name of names) {
      const key = lock.locate(name, dirname(path));
      if (key !== null) {
        // A key the map does not have yet is a name node (spec §6.4, case 2), which the lockfile gives
        // on demand. Its edges go to entries, and every entry is in the map already.
        if (!b.nodes.has(key)) {
          b.node(key, lock.hash(key) ?? null);
          for (const dependency of lock.dependencies(key)) {
            b.edge(key, dependency, STATIC);
          }
        }
        b.edge(from, key, STATIC);
        continue;
      }
      b.edge(from, b.node(`p:npm:node_modules/${name}`, null), STATIC);
      if (onlyPackage) {
        b.uncertain(path, `${where}: ${name} is not in ${lockfile.lockfile.path}`, causeKind);
      }
    }
  } else if (lockfile.kind === 'unparseable') {
    for (const lock of lockfile.paths) {
      b.edge(from, b.file(lock), STATIC);
    }
  } else if (onlyPackage || resolution.workspace !== undefined || resolution.links !== undefined) {
    // With no lockfile, which copy of a workspace or linked name is nearest is unknowable (M6, probes 5, 6).
    for (const name of names) {
      b.uncertain(path, `${where}: ${name}: there is no lockfile`, causeKind);
    }
  }
}

/** The modules the JSX automatic runtime imports from its source: for production, and for development. */
const JSX_RUNTIMES = ['jsx-runtime', 'jsx-dev-runtime'];
/** A file that may hold JSX by its extension alone. A `.js`, `.mjs` or `.cjs` file holds it where the lexer saw it. */
const JSX_FILE = /\.[jt]sx$/i;
const JSX_CAUSE = 'JSX automatic runtime: ';

/**
 * The imports the JSX automatic runtime adds to a file (DECISIONS 44): `<source>/jsx-runtime` and
 * `<source>/jsx-dev-runtime`, each resolved and linked as if the file had written it, so an
 * unresolved one makes the file uncertain. The sources are every one a `@jsxImportSource` pragma
 * may name, and, unless a leading pragma is certain, the one the file's tsconfig chain names, else
 * `react`. Whatever tsconfig `jsx` or an `@jsxRuntime` pragma says: a runner's transformer may choose
 * the automatic runtime on its own.
 */
function addJsxRuntime(b: MapBuilder, resolver: Resolver, path: string, bytes: Uint8Array, lexed: LexResult, lockfile: LockfileState): void {
  if (!JSX_FILE.test(path) && lexed.jsx === undefined) {
    return;
  }
  const from = `f:${path}`;
  const line = lexed.jsx ?? 1;
  const pragmas = jsxImportSources(new TextDecoder('utf-8').decode(bytes));
  const sources = [...pragmas.sources];
  if (!pragmas.certain) {
    const configured = resolver.jsxImportSource(dirname(path));
    if (configured.uncertain) {
      b.uncertain(path, `line ${line}: ${JSX_CAUSE}the import source depends on a tsconfig that cannot be read`, 'jsx-runtime');
    }
    sources.push({ source: configured.source ?? 'react', line });
  }
  const seen = new Set<string>();
  for (const { source, line } of sources) {
    for (const runtime of JSX_RUNTIMES) {
      const specifier = `${source.replace(/\/+$/, '')}/${runtime}`; // `../` names `../jsx-runtime`
      if (seen.has(specifier)) {
        continue;
      }
      seen.add(specifier);
      const record: ImportRecord = { kind: 'static', specifier, line, start: 0, end: 0 };
      const before = b.causes.get(path)?.length ?? 0;
      addResolution(b, from, path, record, resolver.resolve({ from: path, specifier, kind: 'static' }), lockfile, 'module');
      // Say which causes the runtime's imports gave, once each: both modules share a package.
      const added = (b.causes.get(path) ?? []).splice(before).map((cause) => cause.text.replace(/^line \d+: /, (head) => `${head}${JSX_CAUSE}`));
      for (const cause of added) {
        if (!(b.causes.get(path) ?? []).some((entry) => entry.text === cause)) {
          b.uncertain(path, cause, 'jsx-runtime');
        }
      }
    }
  }
}

/**
 * What the runner aliases make of a record (DECISIONS 49), resolved on top of its own resolution:
 * every matching alias adds its edges, and a rewrite that names nothing makes the importer uncertain.
 */
function addAliased(b: MapBuilder, from: string, path: string, record: ImportRecord, aliases: readonly RunnerAlias[], resolver: Resolver, lockfile: LockfileState, loaded: Set<string>): void {
  for (const item of aliases.length === 0 && record.kind !== 'glob' ? [] : aliasRecords(record, path, aliases)) {
    if ('cause' in item) {
      b.uncertain(path, `line ${record.line}: ${item.cause}`, 'alias');
      continue;
    }
    const resolution = resolver.resolve({ from: path, specifier: item.specifier, kind: item.kind, patterns: item.patterns ?? null, ...(item.base === undefined ? {} : { base: item.base }) });
    addResolution(b, from, path, item, resolution, lockfile, 'module');
    resolution.targets.forEach((target) => loaded.add(target));
  }
}

/**
 * The files that imports load and the engine does not lex (DECISIONS 48), once each. Data is a
 * dependency by its bytes alone. A stylesheet is scanned, and what it loads is followed in turn. Any
 * other file, or a symlink to one, may run code whose imports are unknown: it is uncertain, and
 * every importer reaches its `u:` node.
 */
function addLoaded(b: MapBuilder, input: StaticInput, resolver: Resolver, lockfile: LockfileState, loaded: ReadonlySet<string>): void {
  const queue = [...loaded].sort(compareStrings);
  const queued = new Set(queue);
  for (const path of queue) {
    // A for-of over an array visits what is pushed during it, so what a stylesheet loads is followed.
    const kind = isModule(path) ? null : loadedKind(path); // a module is lexed, or a declaration, which never runs
    if (kind === null || kind === 'data') {
      continue;
    }
    if (kind === 'code' || input.vfs.kind(path) !== 'file') {
      b.uncertain(path, unlexedCause(path), kind === 'code' && input.vfs.kind(path) === 'file' ? 'unlexed' : 'symlink');
      continue;
    }
    const bytes = input.sources.get(path);
    if (bytes === undefined) {
      throw new Error(`static graph: no source bytes for ${path}`);
    }
    const from = b.file(path);
    for (const item of stylesheetImports(path, bytes, resolver, input.vfs)) {
      if ('cause' in item) {
        b.uncertain(path, item.cause, 'stylesheet');
        continue;
      }
      addResolution(b, from, path, item.record, item.resolution, lockfile, 'stylesheet');
      for (const target of item.loads ? item.resolution.targets : []) {
        if (!queued.has(target)) {
          queued.add(target);
          queue.push(target);
        }
      }
    }
  }
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
