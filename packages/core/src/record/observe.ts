// Turn file events and executed scripts into closure nodes, flags, and unexplained-load inputs (DECISIONS 64 item 6).
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { lockfileNodeKey } from '../lockfile/lockfile.ts';
import { projectOf } from '../lockfile/nested.ts';
import type { FileEvent } from './evidence.ts';
import { compareStrings } from './file.ts';
import { mapLocation, type Mapped, type MappingContext } from './map-path.ts';
import { isAbsolutePathForRoot, toRepoPath } from './path.ts';
import type { Flag, FlagKind } from './types.ts';

export interface ObserveContext extends MappingContext {
  /**
   * The git blob id of the working-tree entry at a repository path, in S's object format (for a symlink,
   * the blob id of its target text, as `git add` stores it); `null` when there is none (DECISIONS 64 item 5).
   */
  readonly worktreeOid: (path: string) => string | null;
  /** Whether git ignores the repository path; answers for directories as well as files (DECISIONS 64 item 5). */
  readonly ignored: (path: string) => boolean;
}

export interface Observed {
  readonly nodes: ReadonlySet<string>;
  readonly flags: readonly Flag[];
  /** Repository paths of the scripts that ran. */
  readonly ran: ReadonlySet<string>;
  /** Repository paths read through fs. */
  readonly fsRead: ReadonlySet<string>;
  /** Those that a call other than the runner's own read: a program's, or Node's when it loads a module. */
  readonly codeRead: ReadonlySet<string>;
  /** Reads outside the repository or in bookkeeping, normalized, for the run report. */
  readonly external: readonly string[];
}

const WINDOWS_PATH = /^(?:[a-zA-Z]:[/\\]|\\\\|\/\/)/;
const WINDOWS_DRIVE = /^([a-zA-Z]):(\/.*)?$/;
const FILE_SCHEME = /^file:/i;
// What a package manager writes about its own install, directly below a `node_modules` (DECISIONS 66 item 16).
const INSTALL_STATE = /(?:^|\/)node_modules\/(?:\.package-lock\.json|\.modules\.yaml|\.pnpm\/lock\.yaml|\.yarn-integrity|\.yarn-state\.yml)$/;

function normalizeExternal(location: string, windows: boolean): string {
  let raw = location;
  if (FILE_SCHEME.test(location)) {
    try {
      raw = fileURLToPath(location, { windows });
    } catch {
      return location;
    }
  }
  const useWindows = windows || WINDOWS_PATH.test(raw);
  const slash = useWindows ? raw.replaceAll('\\', '/') : raw;
  if (useWindows) {
    if (slash.startsWith('//')) {
      return `//${posix.normalize(slash.slice(2))}`;
    }
    const drive = WINDOWS_DRIVE.exec(slash);
    if (drive?.[2] !== undefined) {
      return `${drive[1]!.toUpperCase()}:${posix.normalize(drive[2])}`;
    }
  }
  return slash.startsWith('/') ? posix.normalize(slash) : slash;
}

/** A location outside the repository, normalized as the run report names it. */
export function externalPath(root: string, location: string): string {
  return normalizeExternal(location, WINDOWS_PATH.test(root));
}

function outputKey(root: string, location: string, windows: boolean, fold: boolean): string {
  const repo = toRepoPath(root, location);
  const key = repo !== null ? `r:${repo}` : `x:${normalizeExternal(location, windows)}`;
  return fold ? key.toLowerCase() : key;
}

/**
 * `events` without the repeats that `observe` cannot tell from the first: the same call with the same result, and the
 * same of `writers`' writes before it. Vite reads and stats the same files for each test file, thirty times on
 * average in vuejs/core, and every record goes through all of it.
 */
export function distinctEvents(root: string, events: readonly FileEvent[], writers: readonly FileEvent[]): FileEvent[] {
  const windows = WINDOWS_PATH.test(root);
  const writes = new Map<string, number[]>();
  for (const { op, path, real, t } of writers) {
    if (op === 'write' || op === 'remove') {
      for (const location of real === null ? [path] : [path, real]) {
        const key = outputKey(root, location, windows, true);
        writes.set(key, [...(writes.get(key) ?? []), t]);
      }
    }
  }
  // The times of the writes to a location or a folder above it: the ones that `observe` compares a read with.
  const timesOf = new Map<string, readonly number[]>();
  const writesBefore = (location: string | null, t: number): number => {
    if (location === null) {
      return 0;
    }
    let times = timesOf.get(location);
    if (times === undefined) {
      const key = outputKey(root, location, windows, true);
      const found: number[] = [];
      for (let end = key.length; end > 2; end = key.lastIndexOf('/', end - 1)) {
        found.push(...(writes.get(key.slice(0, end)) ?? []));
      }
      times = found;
      timesOf.set(location, times);
    }
    return times.filter((time) => time < t).length;
  };
  const seen = new Set<string>();
  return events.filter((event) => {
    if (event.op === 'write' || event.op === 'remove') {
      return true;
    }
    const key = JSON.stringify([{ ...event, t: 0 }, writesBefore(event.path, event.t), writesBefore(event.real, event.t)]);
    return !seen.has(key) && seen.add(key);
  });
}

/**
 * Observe file events (`read`, `stat`, `list`, `write`, `remove`) and executed script locations
 * against snapshot `S` and working-tree checks (DECISIONS 64 item 6).
 */
export function observe(
  events: readonly FileEvent[],
  scripts: readonly string[],
  ctx: ObserveContext,
  others: readonly FileEvent[] = [],
): Observed {
  const windows = WINDOWS_PATH.test(ctx.root);
  const nodes = new Set<string>();
  const ran = new Set<string>();
  const fsRead = new Set<string>();
  const codeRead = new Set<string>();
  const external = new Set<string>();
  const flagMap = new Map<string, Flag>();

  const addFlag = (kind: FlagKind, detail: string): void => {
    flagMap.set(`${kind}\0${detail}`, [kind, detail]);
  };

  // Another test's writes and removals are matched without regard to case (DECISIONS 64 item 6): on
  // Windows and macOS `FIXTURES` and `fixtures` are one directory. Only a record's own writes need the
  // exact path to undo an output, so folding the case can only add flags.
  const collectWrites = (source: readonly FileEvent[], fold: boolean): Map<string, number[]> => {
    const writes = new Map<string, number[]>();
    const add = (loc: string, t: number): void => {
      const key = outputKey(ctx.root, loc, windows, fold);
      const list = writes.get(key) ?? [];
      list.push(t);
      writes.set(key, list);
    };
    for (const event of source) {
      if (event.op === 'write' || event.op === 'remove') {
        add(event.path, event.t);
        if (event.real !== null) {
          add(event.real, event.t);
        }
      }
    }
    return writes;
  };

  const ownWrites = collectWrites(events, false);
  const otherWrites = collectWrites(others, true);

  const latestBefore = (
    writes: ReadonlyMap<string, readonly number[]>,
    loc: string | null,
    beforeT: number,
    fold: boolean,
  ): number | undefined => {
    if (loc === null) {
      return undefined;
    }
    // A write, removal or rename onto an ancestor directory counts as one of the path (DECISIONS 64 item 6).
    const key = outputKey(ctx.root, loc, windows, fold);
    let best: number | undefined;
    let end = key.length;
    while (end > 2) {
      const times = writes.get(key.slice(0, end));
      if (times !== undefined) {
        for (const t of times) {
          if (t < beforeT && (best === undefined || t > best)) {
            best = t;
          }
        }
      }
      end = key.lastIndexOf('/', end - 1);
    }
    return best;
  };

  const maxDefined = (a: number | undefined, b: number | undefined): number | undefined =>
    a === undefined ? b : b === undefined ? a : Math.max(a, b);

  const flagOtherWrite = (
    loc: string,
    mapped: { readonly repoPath: string | null; readonly nodes: readonly string[]; readonly unmapped?: string },
    op: FileEvent['op'],
  ): void => {
    if (mapped.unmapped !== undefined) {
      const existsInS = ctx.index.entry(mapped.unmapped) !== undefined;
      addFlag(existsInS ? 'modified-read' : 'untracked-read', mapped.unmapped);
      return;
    }
    if (mapped.repoPath !== null) {
      if (op === 'list' || (op === 'stat' && ctx.index.listing(mapped.repoPath) !== null)) {
        const existsInS = ctx.index.listing(mapped.repoPath) !== null;
        addFlag(existsInS ? 'modified-read' : 'untracked-read', `d:${mapped.repoPath}`);
      } else {
        const existsInS = ctx.index.entry(mapped.repoPath) !== undefined;
        addFlag(existsInS ? 'modified-read' : 'untracked-read', mapped.repoPath);
      }
      return;
    }
    if (mapped.nodes.length > 0) {
      const rel = toRepoPath(ctx.root, loc);
      if (rel !== null && rel !== '') {
        addFlag(ctx.index.entry(rel) !== undefined ? 'modified-read' : 'untracked-read', rel);
      }
    }
  };

  const checkSymlinkPath = (repoPath: string, asDirNode: boolean): void => {
    const entry = ctx.index.entry(repoPath);
    if (entry === undefined) {
      addFlag('untracked-read', repoPath);
      return;
    }
    if (entry.type === 'tree') {
      addFlag('modified-read', asDirNode ? `d:${repoPath}` : repoPath);
      return;
    }
    if (entry.mode === '120000') {
      if (ctx.worktreeOid(repoPath) !== entry.oid) {
        addFlag('modified-read', repoPath);
      }
      return;
    }
    addFlag('modified-read', repoPath);
  };

  const checkFile = (repoPath: string, found: 'file' | 'dir' | null, viaSymlink: boolean): void => {
    if (viaSymlink) {
      checkSymlinkPath(repoPath, false);
      return;
    }
    const entry = ctx.index.entry(repoPath);
    if (entry === undefined || entry.type === 'tree') {
      if (found !== null) {
        addFlag('untracked-read', repoPath);
      }
      return;
    }
    if (found !== 'file') {
      addFlag('modified-read', repoPath);
      return;
    }
    if (ctx.worktreeOid(repoPath) !== entry.oid) {
      addFlag('modified-read', repoPath);
    }
  };

  const checkStatTarget = (repoPath: string, found: 'file' | 'dir' | null, viaSymlink: boolean): void => {
    if (ctx.index.listing(repoPath) !== null) {
      nodes.add(`d:${repoPath}`);
      if (viaSymlink || found !== 'dir') {
        addFlag('modified-read', `d:${repoPath}`);
      }
      return;
    }
    nodes.add(`f:${repoPath}`);
    if (viaSymlink) {
      checkSymlinkPath(repoPath, false);
      return;
    }
    const entry = ctx.index.entry(repoPath);
    if (entry === undefined) {
      if (found !== null) {
        addFlag('untracked-read', repoPath);
      }
      return;
    }
    if (found === null || (entry.mode !== '120000' && found === 'dir')) {
      addFlag('modified-read', repoPath);
      return;
    }
    if (ctx.worktreeOid(repoPath) !== entry.oid) {
      addFlag('modified-read', repoPath);
    }
  };

  const checkListing = (dir: string, event: FileEvent): void => {
    const sListing = ctx.index.listing(dir);
    if (event.found === null) {
      if (sListing !== null) {
        addFlag('modified-read', `d:${dir}`);
      }
      return;
    }
    if (sListing === null) {
      addFlag('untracked-read', `d:${dir}`);
      return;
    }
    const sNames = new Set(sListing.map(([name]) => name));
    const seen = new Set(event.names ?? []);
    for (const name of seen) {
      // Every checkout holds `.git` at its root, so no test can depend on its being listed (DECISIONS 66 item 13).
      if (dir === '' && name === '.git') {
        continue;
      }
      const childPath = dir === '' ? name : `${dir}/${name}`;
      if (!sNames.has(name) && !ctx.ignored(childPath)) {
        addFlag('untracked-read', `d:${dir}`);
        break;
      }
    }
    for (const name of sNames) {
      if (!seen.has(name)) {
        addFlag('modified-read', `d:${dir}`);
        break;
      }
    }
  };

  const endpointFromMapped = (
    location: string,
    mapped: Mapped,
    recordExternal: boolean,
  ): { readonly repoPath: string | null; readonly nodes: readonly string[]; readonly unmapped?: string } => {
    if (mapped.kind === 'none') {
      if (recordExternal && (mapped.why === 'outside' || mapped.why === 'bookkeeping')) {
        external.add(normalizeExternal(location, windows));
      }
      return { repoPath: null, nodes: [] };
    }
    if (mapped.kind === 'unmapped') {
      return { repoPath: null, nodes: [], unmapped: mapped.detail };
    }
    const first = mapped.nodes[0];
    return {
      repoPath: first?.startsWith('f:') ? first.slice(2) : null,
      nodes: mapped.nodes,
    };
  };

  const handleUnmapped = (detail: string, location: string, op: FileEvent['op'], found: 'file' | 'dir' | null): void => {
    if (found !== null || !isAbsolutePathForRoot(ctx.root, location)) {
      // A relative location with a `node_modules` segment is no place under the root, so it names no package.
      addFlag('untracked-read', detail);
      return;
    }
    if (!detail.split('/').includes('node_modules')) {
      // A relative path or a bare name maps to no lockfile node, so nothing could tell a later change.
      addFlag('untracked-read', detail);
      return;
    }
    dependOnInstall(detail, op);
  };

  /** A path below `node_modules` that the lockfile decides: flagged only if S holds it or no lockfile is parsed. */
  const dependOnInstall = (detail: string, op: FileEvent['op']): void => {
    nodes.add(`${op === 'list' ? 'd:' : 'f:'}${detail}`);
    if (ctx.index.entry(detail) !== undefined) {
      addFlag('modified-read', op === 'list' ? `d:${detail}` : detail);
    }
    const nested = projectOf(detail, ctx.nested);
    if (nested !== null) {
      for (const lock of nested.lockfiles) {
        nodes.add(`f:${lock}`);
      }
      return;
    }
    if (ctx.lockfile.kind === 'parsed') {
      nodes.add(lockfileNodeKey(ctx.lockfile.lockfile.kind));
      return;
    }
    addFlag('untracked-read', detail);
  };

  /** Nothing is at the path: a file, a link or a folder that comes to be there changes one of the two. */
  const dependOnAbsence = (path: string): void => {
    nodes.add(`f:${path}`);
    nodes.add(`d:${path}`);
  };

  const addMissAncestors = (rawLoc: string | null, loc: Mapped | null): void => {
    if (rawLoc === null || loc === null || loc.kind === 'none') {
      return;
    }
    const rel = toRepoPath(ctx.root, rawLoc);
    if (rel === null || rel === '') {
      return;
    }
    let slash = rel.lastIndexOf('/');
    while (slash > 0) {
      nodes.add(`f:${rel.slice(0, slash)}`);
      slash = rel.lastIndexOf('/', slash - 1);
    }
  };

  // The repository path of a location that shows only that an install is there, or null (DECISIONS 66 item 16):
  // a `node_modules` folder S does not list, found by a `stat`, or one of the package manager's state files.
  const installState = (location: string, event: FileEvent): string | null => {
    const rel = toRepoPath(ctx.root, location);
    if (rel === null) {
      return null;
    }
    if (event.op === 'stat' && event.found === 'dir') {
      return rel.split('/').at(-1) === 'node_modules' && ctx.index.listing(rel) === null ? rel : null;
    }
    const isFile = (event.op === 'read' || event.op === 'stat') && event.found === 'file';
    return isFile && INSTALL_STATE.test(rel) ? rel : null;
  };

  /**
   * What a write or a removal needed (DECISIONS 66 item 19): that nothing was at the path, or that S's entry
   * was, and that a write's folder was there.
   */
  const dependOnTarget = (event: FileEvent): void => {
    for (const location of [event.path, event.real]) {
      const mapped = location === null ? null : mapLocation(location, 'read', ctx);
      const path = mapped?.kind === 'nodes' && mapped.nodes[0]?.startsWith('f:') === true ? mapped.nodes[0].slice(2) : null;
      if (path === null) {
        continue;
      }
      const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')));
      if (event.op === 'write' && folder !== '' && ctx.index.entry(folder)?.type === 'tree') {
        nodes.add(`d:${folder}`);
      }
      if (event.created === true) {
        dependOnAbsence(path);
      } else if (event.op === 'remove') {
        const entry = ctx.index.entry(path);
        if (entry !== undefined) {
          nodes.add(entry.type === 'tree' ? `d:${path}` : `f:${path}`);
        }
      }
    }
  };

  for (const event of events) {
    if (event.op === 'write' || event.op === 'remove') {
      dependOnTarget(event);
      continue;
    }
    // A read is the record's own output only where it lands (DECISIONS 66): an own write covers its `real`,
    // or its `path` when `real` is null. Matching `path` too would let a symlink the test made hide every
    // read through it from the fixture it points at. A write through a link still covers its target,
    // because own writes are indexed under both keys.
    const ownT = latestBefore(ownWrites, event.real ?? event.path, event.t, false);
    const otherPathT = latestBefore(otherWrites, event.path, event.t, true);
    const otherRealT = latestBefore(otherWrites, event.real, event.t, true);
    const otherT = maxDefined(otherPathT, otherRealT);
    if (ownT !== undefined && (otherT === undefined || ownT > otherT)) {
      continue;
    }
    const pathLoc = mapLocation(event.path, 'read', ctx);
    const realLoc = event.real === null ? null : mapLocation(event.real, 'read', ctx);
    const realInside = realLoc !== null && realLoc.kind !== 'none';
    let pathMapped = endpointFromMapped(event.path, pathLoc, !realInside);
    let realMapped = realLoc === null ? { repoPath: null, nodes: [] } : endpointFromMapped(event.real!, realLoc, true);

    if (otherPathT !== undefined && (ownT === undefined || otherPathT >= ownT)) {
      if (pathLoc.kind === 'none' && realInside && event.real !== null) {
        flagOtherWrite(event.real, realMapped, event.op);
      } else {
        flagOtherWrite(event.path, pathMapped, event.op);
      }
    }
    if (otherRealT !== undefined && event.real !== null && (ownT === undefined || otherRealT >= ownT)) {
      flagOtherWrite(event.real, realMapped, event.op);
    }

    // This comes after the output rule, so another test's write of the path is still flagged. A location the
    // lockfile decides is then left out of the checks below. A real path outside the root is judged as before.
    if (realInside) {
      const pathState = installState(event.path, event);
      if (pathState !== null) {
        dependOnInstall(pathState, event.op);
        addMissAncestors(event.path, pathLoc);
        pathMapped = { repoPath: null, nodes: [] };
      }
      const realState = installState(event.real!, event);
      if (realState !== null) {
        dependOnInstall(realState, event.op);
        addMissAncestors(event.real, realLoc);
        realMapped = { repoPath: null, nodes: [] };
      }
    }

    if (pathMapped.unmapped !== undefined) {
      handleUnmapped(pathMapped.unmapped, event.path, event.op, event.found);
    }
    if (realMapped.unmapped !== undefined) {
      handleUnmapped(realMapped.unmapped, event.real!, event.op, event.found);
    }

    if (event.found === null) {
      addMissAncestors(event.path, pathLoc);
      addMissAncestors(event.real, realLoc);
    }

    const repoPath = pathMapped.repoPath;
    const realRepo = realMapped.repoPath;
    const realRel = event.real === null ? null : toRepoPath(ctx.root, event.real);
    const isSymlink = repoPath !== null && event.real !== null && realRel !== repoPath;

    if (event.found === null) {
      for (const path of [repoPath, realRepo]) {
        if (path !== null) {
          dependOnAbsence(path);
        }
      }
    }

    if (event.op === 'read') {
      for (const node of pathMapped.nodes) {
        nodes.add(node);
      }
      for (const node of realMapped.nodes) {
        nodes.add(node);
      }
      for (const path of event.found === null ? [] : [repoPath, realRepo]) {
        if (path !== null) {
          fsRead.add(path);
          if (event.by !== 'runner') {
            codeRead.add(path);
          }
        }
      }
      if (repoPath !== null) {
        checkFile(repoPath, event.found, isSymlink);
      }
      if (realRepo !== null && realRepo !== repoPath) {
        checkFile(realRepo, event.found, false);
      }
      continue;
    }

    if (event.op === 'stat') {
      for (const node of [...pathMapped.nodes, ...realMapped.nodes]) {
        if (!node.startsWith('f:')) {
          nodes.add(node);
        }
      }
      if (repoPath !== null) {
        checkStatTarget(repoPath, event.found, isSymlink);
      }
      if (realRepo !== null && realRepo !== repoPath) {
        checkStatTarget(realRepo, event.found, false);
      }
      continue;
    }

    // event.op === 'list'
    // What Vitest's search finds in a folder git ignores only decides which test files run, and a test file
    // found there is flagged itself (DECISIONS 66 item 20).
    if (
      event.by === 'runner' &&
      event.found === 'dir' &&
      repoPath !== null &&
      !isSymlink &&
      ctx.index.listing(repoPath) === null &&
      ctx.ignored(repoPath)
    ) {
      continue;
    }
    for (const node of [...pathMapped.nodes, ...realMapped.nodes]) {
      if (!node.startsWith('f:')) {
        nodes.add(node);
      }
    }
    if (repoPath !== null) {
      nodes.add(`d:${repoPath}`);
      if (isSymlink) {
        checkSymlinkPath(repoPath, true);
        if (realRepo !== null) {
          nodes.add(`d:${realRepo}`);
          checkListing(realRepo, event);
        }
      } else {
        checkListing(repoPath, event);
      }
    } else if (realRepo !== null) {
      nodes.add(`d:${realRepo}`);
      checkListing(realRepo, event);
    }
  }

  for (const script of scripts) {
    const mapped = mapLocation(script, 'run', ctx);
    if (mapped.kind === 'none') {
      if (mapped.why === 'outside' || mapped.why === 'bookkeeping') {
        external.add(normalizeExternal(script, windows));
      }
      continue;
    }
    if (mapped.kind === 'unmapped') {
      addFlag('unmapped-script', mapped.detail);
      continue;
    }
    for (const node of mapped.nodes) {
      nodes.add(node);
      if (node.startsWith('f:')) {
        const repoPath = node.slice(2);
        ran.add(repoPath);
        checkFile(repoPath, 'file', false);
      }
    }
  }

  return {
    nodes,
    flags: [...flagMap.values()].sort((a, b) => compareStrings(a[0], b[0]) || compareStrings(a[1], b[1])),
    ran,
    fsRead,
    codeRead,
    external: [...external].sort(compareStrings),
  };
}
