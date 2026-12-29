// Turn a run's recorder evidence into a `trommel-records-1` file and a run report (DECISIONS 64, design §4).
import { posix } from 'node:path';

import { canonicalJson } from '../canonical-json.ts';
import { envHash } from '../environment.ts';
import { STATIC } from '../graph/graph.ts';
import { ENGINE, PairResolver, type PairResolution, type StaticAnalysis, type TrommelMap } from '../graph/static.ts';
import { isOutsideRepository, type Vfs } from '../resolve/resolver.ts';
import type { RunnerAlias } from '../graph/alias.ts';
import { runnerConfigDigest } from './config.ts';
import { closureOf, type ClosureContext, type DynamicGraph } from './closure.ts';
import { isLoadable, loadDeciders, missDeciders, missingEntry, outsideEntries, ownPackageDeciders, packagesByName } from './deciders.ts';
import type { NativeReader, ObservedResolution, ProjectEvidence, RunEvidence, Window } from './evidence.ts';
import { closureDigest, compareRecordsCanonical, compareStrings } from './file.ts';
import { mapLocation } from './map-path.ts';
import { distinctEvents, externalPath, observe, type ObserveContext, type Observed } from './observe.ts';
import { isAbsolutePathForRoot, isWindowsForm, toRepoPath } from './path.ts';
import { clearedCauses, judgeResolutions, unexplainedLoads, type Judged } from './resolution.ts';
import { EvidenceError, scopeEvidence, type Held } from './scope.ts';
import {
  RECORDER,
  RECORDS_FORMAT,
  type Flag,
  type RecordsFile,
  type ReportedAlias,
  type ReportedConfig,
  type TestRecord,
  type Unrecorded,
} from './types.ts';

export interface BuildContext extends ObserveContext {
  readonly analysis: StaticAnalysis;
  readonly vfs: Vfs;
  readonly aliases: readonly RunnerAlias[];
  readonly snapshot: { readonly commit: string; readonly tree: string };
  /** SHA-256 of the trommel.config.json bytes, or null. */
  readonly config: string | null;
}

export interface RunReport {
  readonly tests: readonly {
    readonly test: string;
    readonly project: string;
    readonly closure: number;
    readonly dynamicOnly: number;
    readonly flags: readonly Flag[];
  }[];
  readonly unrecorded: readonly Unrecorded[];
  readonly external: readonly string[];
}

/** The importer a root-level package name is resolved from: a bare import made at the repository root. */
const ROOT_IMPORTER = 'package.json';

const HASH = /^[0-9a-f]{64}$/;

interface ProjectConfig {
  readonly stored: ReportedConfig;
  readonly digest: string;
  /** Absolute locations of the files the configuration names, as the recorder reported them. */
  readonly locations: readonly string[];
  /** Package names the configuration names (an environment or a runner that is no path). */
  readonly packages: readonly string[];
}

interface ConfigNodes {
  readonly nodes: ReadonlySet<string>;
  readonly edges: ReadonlyMap<string, ReadonlySet<string>>;
  readonly hashes: ReadonlyMap<string, string | null>;
  readonly flags: readonly Flag[];
}

function flagKey(flag: Flag): string {
  return `${flag[0]}\0${flag[1]}`;
}

function sortedFlags(flags: Iterable<Flag>): Flag[] {
  const unique = new Map<string, Flag>();
  for (const flag of flags) {
    unique.set(flagKey(flag), flag);
  }
  return [...unique.values()].sort((a, b) => compareStrings(a[0], b[0]) || compareStrings(a[1], b[1]));
}

function addEdge(edges: Map<string, Set<string>>, from: string, to: string): void {
  if (from === to) {
    return;
  }
  const out = edges.get(from) ?? new Set<string>();
  out.add(to);
  edges.set(from, out);
}

function setHash(hashes: Map<string, string | null>, key: string, hash: string | null): void {
  if (hashes.has(key) && hashes.get(key) !== hash) {
    throw new EvidenceError(`two observed resolutions hash node ${JSON.stringify(key)} differently`);
  }
  hashes.set(key, hash);
}

/** The evidence's native readers, checked: a list that cannot be read must not pass for an empty one. */
function nativeReaders(value: unknown, where: string): readonly NativeReader[] {
  if (!Array.isArray(value)) {
    throw new EvidenceError(`${where} has no list of native readers`);
  }
  for (const item of value as unknown[]) {
    const entry = typeof item === 'object' && item !== null ? (item as Partial<Record<keyof NativeReader, unknown>>) : null;
    if (typeof entry?.reader !== 'string' || entry.reader === '' || typeof entry.allowed !== 'boolean') {
      throw new EvidenceError(`${where} has a native reader that is no { reader, allowed }`);
    }
  }
  return value as readonly NativeReader[];
}

/**
 * The recorder's own files (DECISIONS 66 item 18): its entries, and what the static map reaches from them
 * through files that hold no uncertainty cause. Only files of the repository count.
 */
function recorderFiles(root: string, entries: unknown, map: TrommelMap): ReadonlySet<string> {
  if (!Array.isArray(entries) || !entries.every((entry) => typeof entry === 'string' && entry !== '')) {
    throw new EvidenceError('the run has no list of recorder entries');
  }
  const found = new Set<string>();
  for (const entry of entries as readonly string[]) {
    const rel = toRepoPath(root, entry);
    if (rel !== null) {
      found.add(rel);
    }
  }
  // An import points at its resolution's node, which points at the file, so every node is walked.
  // A set is walked in insertion order, what is added during the walk included.
  const nodes = new Set<string>([...found].map((path) => `f:${path}`));
  for (const node of nodes) {
    if (node.startsWith('f:')) {
      const path = node.slice(2);
      found.add(path);
      if (map.uncertain[`u:${path}`] !== undefined) {
        continue;
      }
    }
    for (const [to, provenance] of Object.entries(map.edges[node] ?? {})) {
      if ((provenance & STATIC) !== 0) {
        nodes.add(to);
      }
    }
  }
  return found;
}

/** A `native-read` detail: a name as it is, an addon's path as the repository's, or its file name outside it. */
function nativeDetail(root: string, reader: string): string {
  if (!isAbsolutePathForRoot(root, reader)) {
    return reader;
  }
  return toRepoPath(root, reader) ?? reader.slice(Math.max(reader.lastIndexOf('/'), reader.lastIndexOf('\\')) + 1);
}

/** A reported path made repository-relative: `null` when it lies outside the repository. */
function relativeOf(root: string, location: string): string | null {
  const rel = toRepoPath(root, location);
  return rel === null ? null : rel === '' ? '.' : rel;
}

function storedConfig(root: string, project: ProjectEvidence): ReportedConfig {
  const reported = project.reported;
  let outside = reported.outside;
  const path = (location: string): string | null => {
    if (!isAbsolutePathForRoot(root, location)) {
      return location;
    }
    const rel = relativeOf(root, location);
    if (rel === null) {
      outside++;
    }
    return rel;
  };
  const list = (items: readonly string[]): string[] =>
    items.map(path).filter((item): item is string => item !== null);
  const alias = (item: ReportedAlias): ReportedAlias => {
    if (!isAbsolutePathForRoot(root, item.replacement)) {
      return item;
    }
    const rel = relativeOf(root, item.replacement);
    if (rel === null) {
      outside++;
      return item;
    }
    return { ...item, replacement: rel === '.' ? '.' : `./${rel}` };
  };
  const configFile = reported.configFile === null ? null : path(reported.configFile);
  const configImports = list(reported.configImports);
  const setupFiles = list(reported.setupFiles);
  const globalSetup = list(reported.globalSetup);
  const environment = path(reported.environment) ?? '';
  const runner = reported.runner === null ? null : path(reported.runner);
  const aliases = reported.alias.map(alias);
  return { ...reported, configFile, configImports, setupFiles, globalSetup, environment, runner, alias: aliases, outside };
}

function projectConfig(root: string, rootOptions: RunEvidence['rootOptions'], project: ProjectEvidence): ProjectConfig {
  const reported = project.reported;
  const locations: string[] = [];
  const packages: string[] = [];
  const named = (value: string): void => {
    if (isAbsolutePathForRoot(root, value)) {
      locations.push(value);
    } else if (value !== 'node' && value !== '') {
      packages.push(value);
    }
  };
  for (const value of [reported.configFile, ...reported.configImports, ...reported.setupFiles, ...reported.globalSetup]) {
    if (value !== null) {
      // A location that is no absolute path breaks the contract; the mapping flags it.
      locations.push(value);
    }
  }
  named(reported.environment);
  if (reported.runner !== null) {
    named(reported.runner);
  }
  return {
    stored: storedConfig(root, project),
    digest: runnerConfigDigest(rootOptions, project.options),
    locations,
    packages: [...new Set(packages)].sort(compareStrings),
  };
}

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

/**
 * Build the records file of a run (DECISIONS 64). Throws `EvidenceError` when the evidence breaks the
 * recorder's contract; the caller then writes no records.
 */
export function buildRecords(run: RunEvidence, ctx: BuildContext): { readonly file: RecordsFile; readonly report: RunReport } {
  // The evidence's own root and bookkeeping decide how its paths map.
  const mapCtx: ObserveContext = { ...ctx, root: run.root, bookkeeping: unique([...ctx.bookkeeping, ...run.bookkeeping]) };
  const { map, causeKinds } = ctx.analysis;
  const closureCtx: ClosureContext = { map, index: ctx.index, lockfile: ctx.lockfile };
  const ownFiles = recorderFiles(run.root, run.recorderEntries, map);

  // 1. Scopes.
  const { held, unrecorded } = scopeEvidence(run);
  const runNatives = nativeReaders(run.natives, 'the run');
  for (const window of run.windows) {
    nativeReaders(window.natives, `a window of worker ${JSON.stringify(window.worker)}`);
  }

  // 2. Resolutions: one pass over the run's pairs and every window's.
  const pairs = new PairResolver({ index: ctx.index, vfs: ctx.vfs, aliases: ctx.aliases });
  const judged: Judged = judgeResolutions(
    [...run.resolutions, ...run.windows.flatMap((window) => window.resolutions)],
    pairs,
    mapCtx,
    unique(run.projects.flatMap(({ extensions }) => extensions ?? [])).sort(compareStrings),
  );
  const pairHashes = new Map<string, string | null>();
  const pairEdges = new Map<string, Set<string>>();
  for (const resolved of judged.agree.values()) {
    for (const res of resolved) {
      addPair(res, pairHashes, pairEdges);
    }
  }

  // 3. The transformed set, and the module edges from each transformed file to what it depends on.
  const external = new Set<string>();
  const transformed = new Set<string>();
  const moduleEdges = new Map<string, Set<string>>();
  const moduleFlags = new Map<string, Flag[]>();
  // A transformed module that maps to no node has no source for its dependencies' edges; a record that
  // ran it is flagged instead (DECISIONS 64 item 3). Keyed as a script's location is.
  const loneModules = new Map<string, string>();
  const scriptKey = (location: string): { readonly key: string; readonly detail: string } | null => {
    const mapped = mapLocation(location, 'run', mapCtx);
    if (mapped.kind === 'unmapped') {
      const detail = mapped.detail.startsWith('/@id/__x00__') ? `\0${mapped.detail.slice('/@id/__x00__'.length)}` : mapped.detail;
      return { key: `u:${detail.startsWith('/@id/') ? detail.slice('/@id/'.length) : detail}`, detail: mapped.detail };
    }
    if (mapped.kind === 'none') {
      const detail = externalPath(run.root, location);
      return { key: `x:${detail}`, detail };
    }
    return null;
  };
  for (const module of run.transformed) {
    const own = mapLocation(module.file, 'run', mapCtx);
    if (own.kind !== 'nodes') {
      if (module.deps.length > 0) {
        const lone = scriptKey(module.file);
        if (lone !== null) {
          loneModules.set(lone.key, lone.detail);
        }
      }
      continue;
    }
    for (const key of own.nodes) {
      if (key.startsWith('f:')) {
        transformed.add(key.slice(2));
      }
    }
    const deps = observe([], module.deps, mapCtx);
    for (const item of deps.external) {
      external.add(item);
    }
    // Every node the module maps to is an edge source, a package node included.
    for (const from of own.nodes) {
      for (const node of deps.nodes) {
        addEdge(moduleEdges, from, node);
      }
      if (deps.flags.length > 0) {
        moduleFlags.set(from, sortedFlags([...(moduleFlags.get(from) ?? []), ...deps.flags]));
      }
    }
  }

  // 4. Each project's stored configuration and digest, and what the configuration names.
  const configs = new Map<string, ProjectConfig>();
  for (const project of run.projects) {
    configs.set(project.name, projectConfig(run.root, run.rootOptions, project));
  }
  const configNodes = new Map<string, ConfigNodes>();
  const configNodesOf = (name: string): ConfigNodes => {
    const cached = configNodes.get(name);
    if (cached !== undefined) {
      return cached;
    }
    const config = configs.get(name)!;
    const nodes = new Set<string>();
    const edges = new Map<string, Set<string>>();
    const hashes = new Map<string, string | null>();
    const flags: Flag[] = [];
    const seen = observe([], config.locations, mapCtx);
    for (const node of seen.nodes) {
      nodes.add(node);
    }
    flags.push(...seen.flags);
    for (const item of seen.external) {
      external.add(item);
    }
    for (const pkg of config.packages) {
      if (ctx.lockfile.kind !== 'parsed') {
        flags.push(['untracked-read', pkg]);
        continue;
      }
      const res = pairs.resolve(ROOT_IMPORTER, pkg, 'static');
      const owners = Object.keys(res.edges[`f:${ROOT_IMPORTER}`] ?? {}).filter((key) => key.startsWith('p:'));
      if (res.causes.length > 0 || owners.length === 0) {
        flags.push(['untracked-read', pkg]);
      }
      for (const owner of owners) {
        nodes.add(owner);
      }
      for (const [key, hash] of Object.entries(res.nodes)) {
        setHash(hashes, key, hash);
      }
      for (const [from, out] of Object.entries(res.edges)) {
        if (from !== `f:${ROOT_IMPORTER}`) {
          for (const to of Object.keys(out)) {
            addEdge(edges, from, to);
          }
        }
      }
    }
    const result = { nodes, edges, hashes, flags: sortedFlags(flags) };
    configNodes.set(name, result);
    return result;
  };

  // The main process reads (and stats) the source of every module Vite transforms, and such a read of module M's
  // own source is M itself (design §4.4), which reaches a record through its scripts and the map's edges. Only
  // Vite's and Vitest's own calls are: the recorder marks them `by: 'runner'`, and every other call, a plugin's
  // among them, stays run scope, because its caller can put what it read into any module (DECISIONS 66 item 15).
  // While the main process has written under the root outside bookkeeping, those reads stay run scope:
  // a file a transform wrote could carry M into a test that reads it (DECISIONS 64 items 3 and 6).
  // A directory write strictly above a bookkeeping path (`mkdir(..., { recursive: true })` creating
  // `node_modules` for `node_modules/.vite`) does not taint transformed sources, but only while no event of
  // the run, in any process, found an entry strictly below that directory outside bookkeeping, other than
  // another directory the exception covers: `rename` and `cp` log one directory write and can bring files
  // with them, and an allowed child's writes are invisible to the hooks (DECISIONS 66 item 12).
  const bookkeepingDirs = unique([...ctx.bookkeeping, ...run.bookkeeping])
    .map((prefix) => toRepoPath(run.root, prefix))
    .filter((rel): rel is string => rel !== null && rel !== '');
  const isAncestorDirWrite = (event: RunEvidence['files'][number], location: string): boolean => {
    if (event.op !== 'write' || event.found !== 'dir') {
      return false;
    }
    const rel = toRepoPath(run.root, location);
    if (rel === null || rel === '' || ctx.index.entry(rel) !== undefined || ctx.index.children(rel).size > 0) {
      return false;
    }
    return bookkeepingDirs.some((bk) => bk.startsWith(`${rel}/`));
  };
  const allEvents = [...run.files, ...run.windows.flatMap((window) => window.files)];
  const isBookkeepingPath = (rel: string): boolean => bookkeepingDirs.some((bk) => rel === bk || rel.startsWith(`${bk}/`));
  const foundBelow = (event: RunEvidence['files'][number], dirRel: string): boolean =>
    event.found !== null &&
    [event.path, event.real].some((location) => {
      if (location === null) {
        return false;
      }
      const rel = toRepoPath(run.root, location);
      return (
        rel !== null &&
        rel.toLowerCase().startsWith(`${dirRel.toLowerCase()}/`) &&
        !isBookkeepingPath(rel) &&
        !(isAncestorDirWrite(event, location) && event.path === location)
      );
    });
  const isBookkeepingAncestorDir = (event: RunEvidence['files'][number], location: string): boolean => {
    if (!isAncestorDirWrite(event, location)) {
      return false;
    }
    const rel = toRepoPath(run.root, location)!;
    return !allEvents.some((other) => foundBelow(other, rel));
  };
  const mainWroteUnderRoot = run.files.some(
    (event) =>
      (event.op === 'write' || event.op === 'remove') &&
      [event.path, event.real].some(
        (location) => location !== null && !isBookkeepingAncestorDir(event, location) && mapLocation(location, 'read', mapCtx).kind !== 'none',
      ),
  );
  const isTransformedSource = (location: string | null): boolean => {
    if (location === null) {
      return false;
    }
    const mapped = mapLocation(location, 'read', mapCtx);
    return (
      mapped.kind === 'nodes' &&
      mapped.nodes.length === 1 &&
      mapped.nodes[0]!.startsWith('f:') &&
      transformed.has(mapped.nodes[0]!.slice(2))
    );
  };
  // A read also stays run scope when any process wrote or removed its path, or an ancestor of it, before the
  // read (the source it saw is then not S's), matched without regard to case (DECISIONS 64 item 3).
  const foldPath = (location: string): string => location.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const writeTimes = new Map<string, number[]>();
  for (const event of [...run.files, ...run.windows.flatMap((window) => window.files)]) {
    if (event.op === 'write' || event.op === 'remove') {
      for (const location of [event.path, event.real]) {
        if (location !== null) {
          const key = foldPath(location);
          const list = writeTimes.get(key) ?? [];
          list.push(event.t);
          writeTimes.set(key, list);
        }
      }
    }
  }
  const writtenBefore = (location: string, t: number): boolean => {
    let key = foldPath(location);
    while (key.length > 0) {
      if ((writeTimes.get(key) ?? []).some((time) => time < t)) {
        return true;
      }
      key = key.slice(0, Math.max(0, key.lastIndexOf('/')));
    }
    return false;
  };
  // A module no window of the run ran runs only in the main process (globalSetup and its imports): its read
  // acts for every test and stays run scope (DECISIONS 64 item 3).
  const everyScript = run.windows.flatMap((window) => window.scripts);
  const windowRan = observe([], everyScript, mapCtx).ran;
  const ranInWindow = (location: string | null): boolean => {
    if (location === null) {
      return false;
    }
    const mapped = mapLocation(location, 'read', mapCtx);
    return mapped.kind === 'nodes' && mapped.nodes.length === 1 && windowRan.has(mapped.nodes[0]!.slice(2));
  };
  // Vitest makes `node_modules` for its own files where there is none, and no test depends on that.
  const runFiles = run.files.map((event) => {
    if (event.created !== true || !isBookkeepingAncestorDir(event, event.path)) {
      return event;
    }
    const { op, path, real, found, t } = event;
    return { op, path, real, found, t };
  });
  const kept = mainWroteUnderRoot
    ? runFiles
    : runFiles.filter(
        (event) =>
          !(
            (event.op === 'read' || event.op === 'stat') &&
            event.by === 'runner' &&
            event.found === 'file' &&
            isTransformedSource(event.path) &&
            isTransformedSource(event.real) &&
            ranInWindow(event.real) &&
            !writtenBefore(event.path, event.t) &&
            !(event.real !== null && writtenBefore(event.real, event.t))
          ),
      );
  const mainFiles = distinctEvents(run.root, kept, allEvents);

  // Where a resolution led, apart by whether a repository file asked for it: the static resolver judges those, and
  // any other importer, a package among them, leaves no probe (DECISIONS 67).
  interface Targets {
    readonly own: ReadonlySet<string>;
    readonly other: ReadonlySet<string>;
    /** What would change the resolutions of `other` that found nothing. */
    readonly missed: ReadonlySet<string>;
  }
  let packages: ReturnType<typeof packagesByName> | null = null;
  const onWindows = isWindowsForm(run.root);
  const missOf = ({ importer, specifier: asked }: ObservedResolution): readonly string[] => {
    // Node on Windows takes `.\x` for a relative path, as it does `./x`.
    const specifier = onWindows ? asked.replaceAll('\\', '/') : asked;
    let name = specifier;
    let path: string | null = null;
    if (isAbsolutePathForRoot(run.root, specifier)) {
      path = toRepoPath(run.root, specifier);
      if (path === null) {
        return [];
      }
    } else if (/^\.\.?(?:\/|$)/.test(specifier)) {
      const from = toRepoPath(run.root, importer);
      path = from === null ? null : posix.join(posix.dirname(from), specifier);
      if (path === null || isOutsideRepository(path)) {
        return [];
      }
    }
    if (specifier.startsWith('#')) {
      const from = toRepoPath(run.root, importer);
      return from === null || /(?:^|\/)node_modules\//.test(from) ? [] : ownPackageDeciders(from, ctx.vfs);
    }
    const modules = path === null ? null : /^(?:.*\/)?node_modules\/(.*)$/.exec(path);
    if (modules !== null) {
      name = modules[1]!;
      path = null;
    }
    packages ??= packagesByName(ctx.vfs, ctx.lockfile.kind === 'parsed' ? ctx.lockfile.lockfile.links?.() : undefined);
    return missDeciders(name, path, ctx.vfs, packages);
  };
  const targetsOf = (resolutions: readonly ObservedResolution[]): Targets => {
    const own = new Set<string>();
    const other = new Set<string>();
    const missed = new Set<string>();
    const importers = new Map<string, boolean>();
    for (const resolution of resolutions) {
      const { importer, target, via } = resolution;
      let isOwn = importers.get(importer);
      if (isOwn === undefined) {
        const from = mapLocation(importer, 'run', mapCtx);
        isOwn = from.kind === 'nodes' && from.nodes.some((node) => node.startsWith('f:'));
        importers.set(importer, isOwn);
      }
      if (target === null) {
        for (const node of isOwn && via !== 'import' ? [] : missOf(resolution)) {
          missed.add(node);
        }
        continue;
      }
      const mapped = mapLocation(target, 'run', mapCtx);
      for (const node of mapped.kind === 'nodes' ? mapped.nodes : []) {
        if (node.startsWith('f:')) {
          const path = node.slice(2);
          // An import that found a file Node loads is not judged, whoever made it.
          (isOwn && !(via === 'import' && isLoadable(path)) ? own : other).add(path);
        }
      }
    }
    return { own, other, missed };
  };
  const runTargets = targetsOf(run.resolutions);

  /**
   * The repository paths that Node was asked from. The pairs of each hang from its node, so a record needs it even
   * when it never ran: `createRequire(process.cwd() + '/noop.js')` names no file at all.
   */
  const askedFrom = (resolutions: readonly ObservedResolution[]): readonly string[] =>
    unique(resolutions.filter(({ via }) => via !== 'vite').map(({ importer }) => importer)).flatMap((importer) => {
      const mapped = mapLocation(importer, 'run', mapCtx);
      return mapped.kind === 'nodes' ? mapped.nodes.filter((node) => node.startsWith('f:') && !ownFiles.has(node.slice(2))) : [];
    });
  const askedInMain = askedFrom(run.resolutions);
  let outside: readonly string[] | null = null;
  const entries = new Map<string, readonly string[]>();

  // The files that each repository file's own resolutions led to, for every window (design §4.4).
  const resolvedBy = new Map<string, Set<string>>();
  for (const { importer, target } of [...run.resolutions, ...run.windows.flatMap((window) => window.resolutions)]) {
    const from = target === null ? null : toRepoPath(run.root, importer);
    const mapped = target === null || from === null ? null : mapLocation(target, 'run', mapCtx);
    for (const node of mapped?.kind === 'nodes' ? mapped.nodes : []) {
      if (node.startsWith('f:')) {
        resolvedBy.set(from!, (resolvedBy.get(from!) ?? new Set<string>()).add(node.slice(2)));
      }
    }
  }

  /**
   * What chose the files that a record loaded by name (DECISIONS 67). Node says who asked for a `require`, and not
   * who imported an ES module: its read of the file is all there is to see. So each read of a file that Node can
   * load counts, whoever else imports that file, except the runner's own.
   */
  const decidersOf = (windows: readonly Window[], observed: Observed): ReadonlySet<string> => {
    const targets = [runTargets, targetsOf(windows.flatMap((window) => window.resolutions))];
    const named = new Set<string>(targets.flatMap(({ other }) => [...other]));
    for (const path of observed.codeRead) {
      if (isLoadable(path)) {
        named.add(path);
      }
    }
    for (const path of observed.ran) {
      if (isLoadable(path) && !transformed.has(path) && !targets.some(({ own }) => own.has(path))) {
        named.add(path);
      }
    }
    const deciders = new Set<string>(targets.flatMap(({ missed }) => [...missed]));
    for (const path of named) {
      if (!ownFiles.has(path)) {
        for (const node of loadDeciders(path)) {
          deciders.add(node);
        }
      }
    }
    if (deciders.size > 0) {
      outside ??= outsideEntries(ctx.vfs);
      for (const node of outside) {
        deciders.add(node);
      }
    }
    for (const node of [...deciders]) {
      if (/^f:(?:.*\/)?package\.json$/.test(node)) {
        const path = node.slice(2);
        const missing = entries.get(path) ?? missingEntry(path, ctx.vfs);
        entries.set(path, missing);
        for (const filler of missing) {
          deciders.add(filler);
        }
      }
    }
    return deciders;
  };

  // 5. One record for each held test.
  const records: TestRecord[] = [];
  const reportTests: { test: string; project: string; closure: number; dynamicOnly: number; flags: readonly Flag[] }[] = [];
  const storedConfigs: Record<string, ReportedConfig> = {};
  const unattributedFlags: Flag[] = judged.unattributed.map((pair) => ['resolution-mismatch', `${pair.importer} ${pair.specifier}`]);

  for (const item of held) {
    const record = buildRecord(item);
    records.push(record.record);
    reportTests.push({
      test: item.test,
      project: item.project,
      closure: record.record.closure.length,
      dynamicOnly: record.record.sources.dynamic,
      flags: record.record.flags,
    });
    for (const entry of record.external) {
      external.add(entry);
    }
  }

  function buildRecord(item: Held): { record: TestRecord; external: readonly string[] } {
    const project = configs.get(item.project)!;
    const stored = storedConfigs[project.digest];
    if (stored !== undefined && canonicalJson(stored) !== canonicalJson(project.stored)) {
      throw new EvidenceError(`two projects share runner-config digest ${project.digest} with different configurations`);
    }
    storedConfigs[project.digest] = project.stored;

    const windows = item.windows;
    const heldSet = new Set<Window>(windows);
    const windowFiles = windows.flatMap((window) => window.files);
    const windowScripts = windows.flatMap((window) => window.scripts);
    const otherWrites = run.windows
      .filter((window) => !heldSet.has(window))
      .flatMap((window) => window.files.filter((event) => event.op === 'write' || event.op === 'remove'));

    const observed: Observed = observe([...mainFiles, ...windowFiles], windowScripts, mapCtx, otherWrites);
    // What the windows themselves read through fs: not the main process's reads, which include the
    // source of every module being transformed (design §4.4). The main process's writes still make
    // outputs, so a window's read of one does not explain a load.
    const windowOnly = observe(
      [...run.files.filter((event) => event.op === 'write' || event.op === 'remove'), ...windowFiles],
      [],
      mapCtx,
      otherWrites,
    );

    const projectNames = unique([item.project, ...windows.map((window) => window.project)]).sort(compareStrings);
    const nodes = new Set<string>([
      ...observed.nodes,
      ...askedInMain,
      ...askedFrom(windows.flatMap((window) => window.resolutions)),
      ...decidersOf(windows, observed),
    ]);
    const flags: Flag[] = [...observed.flags];
    const dynamicEdges = new Map<string, Set<string>>();
    const dynamicHashes = new Map<string, string | null>(pairHashes);
    const testKey = `f:${item.test}`;
    const explained = new Set<string>([item.test, ...ownFiles]);
    for (const window of windows) {
      for (const file of window.testFiles) {
        const rel = toRepoPath(run.root, file);
        if (rel !== null) {
          explained.add(rel);
        }
      }
    }
    for (const name of projectNames) {
      const cfg = configNodesOf(name);
      for (const node of cfg.nodes) {
        nodes.add(node);
      }
      flags.push(...cfg.flags);
      for (const [key, hash] of cfg.hashes) {
        setHash(dynamicHashes, key, hash);
      }
      for (const [from, out] of cfg.edges) {
        for (const to of out) {
          addEdge(dynamicEdges, from, to);
        }
      }
      for (const location of configs.get(name)!.locations) {
        const rel = toRepoPath(run.root, location);
        if (rel !== null) {
          explained.add(rel);
        }
      }
    }
    for (const node of nodes) {
      addEdge(dynamicEdges, testKey, node);
    }
    for (const [from, out] of moduleEdges) {
      for (const to of out) {
        addEdge(dynamicEdges, from, to);
      }
    }
    for (const [from, out] of pairEdges) {
      for (const to of out) {
        addEdge(dynamicEdges, from, to);
      }
    }

    // A transformed module with dependencies and no node: the records that ran it are flagged.
    for (const script of windowScripts) {
      const lone = scriptKey(script);
      const detail = lone === null ? undefined : loneModules.get(lone.key);
      if (detail !== undefined) {
        flags.push(['unmapped-script', detail]);
      }
    }

    // The run's start-up and its children.
    if (!run.preload) {
      flags.push(['preload-missing', '']);
    }
    for (const child of [...run.children, ...windows.flatMap((window) => window.children)]) {
      if (!child.allowed) {
        flags.push(['subprocess', child.command]);
      }
    }
    for (const native of [...runNatives, ...windows.flatMap((window) => window.natives)]) {
      if (!native.allowed) {
        flags.push(['native-read', nativeDetail(run.root, native.reader)]);
      }
    }

    // A pair that differs flags every record that ran its importer; one with no placeable importer
    // flags them all (coarse: it cannot be tied to a scope).
    flags.push(...unattributedFlags);
    for (const [importer, differing] of judged.differ) {
      // An importer no window ran is a module of the main process (a globalSetup file): it acts for every test.
      if (observed.ran.has(importer) || !windowRan.has(importer)) {
        for (const pair of differing) {
          flags.push(['resolution-mismatch', `${importer} ${pair.specifier}`]);
        }
      }
    }

    // Unexplained loads, with an explanation per record (design §4.4).
    for (const path of windowOnly.fsRead) {
      explained.add(path);
    }
    for (const path of observed.ran) {
      for (const target of resolvedBy.get(path) ?? []) {
        explained.add(target);
      }
    }
    for (const path of unexplainedLoads(observed.ran, explained)) {
      flags.push(['unexplained-load', path]);
    }

    let reach: ReturnType<typeof closureOf>;
    try {
      const dynamic: DynamicGraph = { nodes: dynamicHashes, edges: dynamicEdges };
      reach = closureOf(item.test, dynamic, closureCtx);
    } catch (error) {
      throw new EvidenceError(error instanceof Error ? error.message : String(error));
    }
    const keys = new Set(reach.closure.map(([key]) => key));
    for (const [from, moduleFlag] of moduleFlags) {
      if (keys.has(from)) {
        flags.push(...moduleFlag);
      }
    }

    const discharged = clearedCauses(keys, {
      uncertain: map.uncertain,
      causeKinds,
      ran: observed.ran,
      transformed,
      judged,
      enabled: run.clearing,
    });

    const first = windows[0]!;
    const baseline = canonicalJson(first.environment);
    for (const window of windows) {
      if (canonicalJson(window.environment) !== baseline) {
        throw new EvidenceError(
          `windows of ${JSON.stringify(item.test)} in project ${JSON.stringify(item.project)} disagree on the environment`,
        );
      }
    }
    // A value is a hash or null, so a raw value never reaches a records file (DECISIONS 64 item 2).
    for (const [name, value] of Object.entries(first.environment)) {
      if (value !== null && !HASH.test(value)) {
        throw new EvidenceError(
          `environment ${JSON.stringify(name)} of ${JSON.stringify(item.test)} in project ${JSON.stringify(item.project)} is not a hash`,
        );
      }
    }
    const environment = {
      ...first.environment,
      runner: envHash(run.runner),
      'runner-config': project.digest,
    };

    const record: TestRecord = {
      test: item.test,
      project: item.project,
      snapshot: ctx.snapshot,
      config: ctx.config,
      engine: ENGINE,
      recorder: RECORDER,
      time: run.startedAt,
      environment,
      closure: reach.closure,
      digest: closureDigest(reach.closure),
      discharged,
      flags: sortedFlags(flags),
      sources: reach.sources,
      envRead: unique(windows.flatMap((window) => window.envRead)).sort(compareStrings),
    };
    return { record, external: [...observed.external] };
  }

  records.sort(compareRecordsCanonical);
  reportTests.sort((a, b) => compareStrings(a.test, b.test) || compareStrings(a.project, b.project));
  const sortedConfigs: Record<string, ReportedConfig> = {};
  for (const key of Object.keys(storedConfigs).sort(compareStrings)) {
    sortedConfigs[key] = storedConfigs[key]!;
  }

  return {
    file: { format: RECORDS_FORMAT, configs: sortedConfigs, records, unrecorded },
    report: { tests: reportTests, unrecorded, external: [...external].sort(compareStrings) },
  };
}

function addPair(res: PairResolution, hashes: Map<string, string | null>, edges: Map<string, Set<string>>): void {
  for (const [key, hash] of Object.entries(res.nodes)) {
    setHash(hashes, key, hash);
  }
  for (const [from, out] of Object.entries(res.edges)) {
    for (const to of Object.keys(out)) {
      addEdge(edges, from, to);
    }
  }
}
