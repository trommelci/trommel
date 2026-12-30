import { AsyncLocalStorage } from 'node:async_hooks';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { createRequire, registerHooks, syncBuiltinESMExports, type ResolveFnOutput, type ResolveHookContext } from 'node:module';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { setImmediate } from 'node:timers';
import { fileURLToPath, pathToFileURL } from 'node:url';
import util from 'node:util';

import type { ChildStart, FileEvent, FileOp, NativeReader, ObservedResolution } from '@trommel/core';

import { esbuildRequests, isEsbuildService, watchRolldown, type BundlerBuild, type RequestReader } from './bundlers.ts';
import { ENV, RECORDER_STATE, type Captured, type RecorderState } from './payload.ts';
import type { TsconfigLookup } from './tsconfigs.ts';

export interface HookOptions {
  readonly role: 'main' | 'worker';
  readonly allowedChild: (file: string, args: readonly string[]) => boolean;
  readonly first?: boolean;
  readonly root?: string;
  /** The process ran code before these hooks: a worker whose environment left the preload out. */
  readonly late?: boolean;
  /** Vitest 3 runs on `vite-node`, so a `stat` of its counts as the runner's. */
  readonly viteNodeStats?: boolean;
}

export interface DirectCaller {
  readonly package: string | null;
  readonly functionName: string | null;
  readonly methodName: string | null;
}

type Fn = (...args: never[]) => unknown;
type ObjectMap = Record<string, unknown>;

interface BuiltinModule {
  _resolveFilename?: (
    request: string,
    parent: { filename?: string } | null | undefined,
    isMain: boolean,
    options?: unknown,
  ) => string;
  isBuiltin(id: string): boolean;
  register?: Fn;
}

type FileHandleObj = Record<string, unknown>;

const require = createRequire(import.meta.url);
const fs = require('node:fs') as typeof import('node:fs');
const fsPromises = require('node:fs/promises') as typeof import('node:fs/promises');
const childProcess = require('node:child_process') as typeof import('node:child_process');
const workerThreads = require('node:worker_threads') as typeof import('node:worker_threads');
const ModuleClass = require('node:module') as unknown as BuiltinModule;

// A test may replace any of these for its own code, with fake timers, a spy or a stubbed global. The recorder
// keeps what Node gave it at the start, and never calls the test's.
const hrtime = process.hrtime.bigint.bind(process.hrtime);
const workingDirectory = process.cwd.bind(process);
const WINDOWS = process.platform === 'win32';

/** `path.resolve` from the directory the process is in, which is where Node opens a relative path. */
function absolute(path: string): string {
  return resolve(workingDirectory(), path);
}

/** A URL as Node's `fs` tells one: by its shape, whichever `URL` class made it. */
function isUrl(value: unknown): value is URL {
  return (
    isObjectRecord(value) &&
    typeof value['href'] === 'string' &&
    value['href'] !== '' &&
    typeof value['protocol'] === 'string' &&
    value['protocol'] !== '' &&
    value['auth'] === undefined &&
    value['path'] === undefined
  );
}

const WIN_PATH_PREFIX =
  /^(?:(?:\\\\[?.]\\|\/\/[?.]\/)(?:UNC[/\\]+[^/\\]+[/\\]+[^/\\]+|[a-zA-Z]:)?|(?:\\\\|\/\/)[^/\\]+[/\\]+[^/\\]+|[a-zA-Z]:)/i;
const INTERNAL_BINDINGS: ReadonlySet<string> = new Set(['fs', 'fs_event_wrap', 'process_wrap', 'spawn_sync']);
const WIN_INVALID_CHARS = /[<>"|?*]/;

function isLoggablePath(absPath: string): boolean {
  if (!WINDOWS) {
    return true;
  }
  const match = WIN_PATH_PREFIX.exec(absPath);
  const rest = match === null ? absPath : absPath.slice(match[0].length);
  for (const segment of rest.split(/[/\\]/)) {
    if (segment.endsWith(':') || WIN_INVALID_CHARS.test(segment)) {
      return false;
    }
  }
  return true;
}

/** Monotonic timestamp in milliseconds (`process.hrtime.bigint() / 1e6`) matching `FileEvent.t`. */
export function nowHr(): number {
  return Number(hrtime()) / 1e6;
}

function foundWith(statSyncFn: typeof fs.statSync, realPath: string): 'file' | 'dir' | null {
  try {
    const st = statSyncFn(realPath, { throwIfNoEntry: false });
    if (st === undefined) {
      return null;
    }
    return st.isDirectory() ? 'dir' : 'file';
  } catch {
    return null;
  }
}

/** Build an unmarked `read` `FileEvent` (without `by: 'runner'`) for an absolute path at timestamp `t`. */
export function unmarkedReadEvent(
  absPath: string,
  t: number,
  rawFs: typeof import('node:fs') = recorderState()?.raw ?? fs,
): FileEvent | null {
  if (!isLoggablePath(absPath)) {
    return null;
  }
  const real = realPathWith(rawFs.realpathSync.native, absPath);
  const found = foundWith(rawFs.statSync, real);
  return { op: 'read', path: absPath, real, found, t };
}

function asString(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (isUrl(value)) {
    return value.href;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

function resolvePathInput(arg: unknown): string | null {
  if (typeof arg === 'string') {
    return absolute(arg);
  }
  if (util.types.isUint8Array(arg)) {
    return absolute(Buffer.from(arg.buffer, arg.byteOffset, arg.byteLength).toString('utf8'));
  }
  if (isUrl(arg) && arg.protocol === 'file:') {
    try {
      return absolute(fileURLToPath(arg));
    } catch {
      return null;
    }
  }
  return null;
}

function firstCommandWord(cmd: string): string {
  const trimmed = cmd.trimStart();
  if (trimmed.length === 0) {
    return '';
  }
  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    const end = trimmed.indexOf(quote, 1);
    return end === -1 ? trimmed.slice(1) : trimmed.slice(1, end);
  }
  const match = /^\S+/.exec(trimmed);
  return match ? match[0] : '';
}

function commandBasename(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/');
  const slash = normalized.lastIndexOf('/');
  const base = slash === -1 ? normalized : normalized.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

function errCodeOf(err: unknown): string | null {
  if (typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return null;
}

function realPathWith(realpathNative: (path: string) => string, absPath: string): string {
  try {
    return realpathNative(absPath);
  } catch (err: unknown) {
    const code = errCodeOf(err);
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      return absPath;
    }
    const tail: string[] = [];
    let cur = absPath;
    for (;;) {
      const parent = dirname(cur);
      if (parent === cur) {
        return absPath;
      }
      tail.push(basename(cur));
      cur = parent;
      try {
        const resolved = realpathNative(cur);
        return join(resolved, ...tail.reverse());
      } catch (ancestorErr: unknown) {
        const ancestorCode = errCodeOf(ancestorErr);
        if (ancestorCode !== 'ENOENT' && ancestorCode !== 'ENOTDIR') {
          return absPath;
        }
      }
    }
  }
}

/** A path as this platform compares it: forward slashes, one case on Windows, no trailing slash. */
export function normalizePrefix(absPath: string): string {
  let norm = absPath.replaceAll('\\', '/');
  if (WINDOWS) {
    if (/^\/\/[?.]\/UNC\//i.test(norm)) {
      norm = `//${norm.slice('//?/UNC/'.length)}`;
    } else if (/^\/\/[?.]\//.test(norm)) {
      norm = norm.slice('//?/'.length);
    }
    norm = norm.toLowerCase();
  }
  return norm.length > 1 && norm.endsWith('/') ? norm.slice(0, -1) : norm;
}

function isUnderPrefix(absPath: string, normPrefix: string): boolean {
  const norm = normalizePrefix(absPath);
  if (norm === normPrefix) {
    return true;
  }
  const base = normPrefix.endsWith('/') ? normPrefix : `${normPrefix}/`;
  return norm.startsWith(base);
}

function packageOfRealPath(realFile: string): string | null {
  const norm = realFile.replaceAll('\\', '/');
  const marker = '/node_modules/';
  const idx = norm.lastIndexOf(marker);
  if (idx < 0) {
    return null;
  }
  const rest = norm.slice(idx + marker.length);
  const slash1 = rest.indexOf('/');
  if (slash1 <= 0) {
    return null;
  }
  const first = rest.slice(0, slash1);
  // A config bundled under node_modules/.vite-temp/ or store metadata is not a package.
  if (first.startsWith('.')) {
    return null;
  }
  if (first.startsWith('@')) {
    const slash2 = rest.indexOf('/', slash1 + 1);
    if (slash2 <= slash1 + 1) {
      return null;
    }
    return rest.slice(0, slash2);
  }
  return first;
}

// The addons the main process may load: Rollup's parses the text it is given, `fsevents` reports changes and
// reads nothing, and Rolldown's reads files only where its builds are seen (DECISIONS 66 item 17).
const MAIN_ADDONS = /^(?:@rollup\/rollup-[^/]*|fsevents|@rolldown\/binding-[^/]*)$/;

// Built-ins that open files in native code. A process that loaded one keeps it in `moduleLoadList`; the
// recorder looks there and never loads one, which would print its warning (DECISIONS 66 item 17).
const NATIVE_BUILTINS = ['sqlite', 'wasi', 'ffi'] as const;

function loadedBuiltins(): NativeReader[] {
  const loaded: unknown = Reflect.get(process, 'moduleLoadList');
  if (!Array.isArray(loaded)) {
    return [{ reader: 'process.moduleLoadList', allowed: false }];
  }
  return NATIVE_BUILTINS.filter((name) => loaded.includes(`NativeModule ${name}`)).map((name) => ({
    reader: `node:${name}`,
    allowed: false,
  }));
}

function captureCallSites(): readonly NodeJS.CallSite[] {
  const prevPrepare: unknown = Reflect.get(Error, 'prepareStackTrace');
  const prevLimit = Error.stackTraceLimit;
  try {
    Error.stackTraceLimit = 60;
    Error.prepareStackTrace = (_err, stackSites) => stackSites;
    const target: { stack?: unknown } = {};
    Error.captureStackTrace(target, captureCallSites);
    const stack = target.stack;
    return Array.isArray(stack) ? (stack as NodeJS.CallSite[]) : [];
  } catch {
    return [];
  } finally {
    try {
      Reflect.set(Error, 'prepareStackTrace', prevPrepare);
    } finally {
      Error.stackTraceLimit = prevLimit;
    }
  }
}

const RECORDER_DIR = dirname(fileURLToPath(import.meta.url));
let cachedRecorderDirNorm: string | null = null;

function recorderDirNorm(realpathNative: (path: string) => string): string {
  cachedRecorderDirNorm ??= normalizePrefix(realPathWith(realpathNative, RECORDER_DIR));
  return cachedRecorderDirNorm;
}

/**
 * Inspect V8 call sites to identify the nearest frame outside Node, V8 builtins, and the recorder.
 * Never skips evaluated code (`eval`, `new Function`, `vm`), stops at the first asynchronous frame,
 * and returns `null` when uncertain. The frames of the package `skip` are passed over.
 */
export function directCaller(
  realpathNative: (path: string) => string = recorderState()?.raw.realpathSync.native ?? fs.realpathSync.native,
  realPathCache?: Map<string, string>,
  skip?: string,
): DirectCaller | null {
  const sites = captureCallSites();
  const recDir = recorderDirNorm(realpathNative);
  for (const site of sites) {
    // An asynchronous frame is no direct caller: V8 appends the function that awaits a promise, so
    // `promise.then(readFile)` would pass for that function's own call. Ask this before all else.
    if (site.isAsync()) {
      return null;
    }
    if (site.isEval()) {
      return null;
    }
    const rawFile = site.getFileName() as string | null | undefined;
    if (rawFile === null || rawFile === undefined) {
      if (site.isNative() || site.getTypeName() !== null) {
        continue;
      }
      return null;
    }
    if (rawFile === '') {
      return null;
    }
    if (rawFile.startsWith('node:')) {
      continue;
    }
    let filePath: string;
    if (rawFile.startsWith('file:')) {
      try {
        filePath = fileURLToPath(rawFile);
      } catch {
        return null;
      }
    } else {
      filePath = rawFile;
    }
    if (!isAbsolute(filePath)) {
      return null;
    }
    let realFile: string;
    if (realPathCache !== undefined) {
      const cached = realPathCache.get(filePath);
      if (cached !== undefined) {
        realFile = cached;
      } else {
        realFile = realPathWith(realpathNative, filePath);
        realPathCache.set(filePath, realFile);
      }
    } else {
      realFile = realPathWith(realpathNative, filePath);
    }
    if (isUnderPrefix(realFile, recDir)) {
      continue;
    }
    const name = packageOfRealPath(realFile);
    if (name !== null && name === skip) {
      continue;
    }
    return {
      package: name,
      functionName: site.getFunctionName(),
      methodName: site.getMethodName(),
    };
  }
  return null;
}

/** Is this Vite's `loadAndTransform`, which reads a module's file when no plugin loaded it? */
export function isViteLoadAndTransform(caller: DirectCaller | null): boolean {
  return (
    caller?.package === 'vite' &&
    (caller.functionName === 'loadAndTransform' || caller.methodName === 'loadAndTransform')
  );
}

function isRunnerCaller(op: 'read' | 'stat', caller: DirectCaller | null, viteNodeStats: boolean): boolean {
  const pkg = caller?.package ?? null;
  if (pkg === null) {
    return false;
  }
  if (pkg === 'vitest') {
    return true;
  }
  // A plugin can run a `vite-node` server of its own, so no read of `vite-node` is the runner's.
  if (pkg === 'vite-node') {
    return op === 'stat' && viteNodeStats;
  }
  if (pkg === 'vite') {
    return op === 'stat' || isViteLoadAndTransform(caller);
  }
  return false;
}

function isObjectRecord(value: unknown): value is ObjectMap {
  return typeof value === 'object' && value !== null;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return isObjectRecord(value) && typeof value['then'] === 'function';
}

/** The place of the callback in a call's arguments, or -1. Node takes the first function after the path. */
function callbackIndex(args: readonly unknown[]): number {
  return args.findIndex((arg, index) => index > 0 && typeof arg === 'function');
}

type Callback = (this: unknown, ...cbArgs: unknown[]) => unknown;

function globResultPath(item: unknown, cwd: string): string | null {
  if (typeof item === 'string') {
    return resolve(cwd, item);
  }
  if (isObjectRecord(item) && typeof item['name'] === 'string') {
    const parent = typeof item['parentPath'] === 'string' ? item['parentPath'] : typeof item['path'] === 'string' ? item['path'] : cwd;
    return resolve(parent, item['name']);
  }
  return null;
}

function isGlobMagicPart(part: string): boolean {
  return /[*?[\]{}]|[!+@?]\(/.test(part);
}

function hasGlobMagic(pattern: string): boolean {
  return pattern.replaceAll('\\', '/').split('/').some(isGlobMagicPart);
}

function staticGlobPrefix(pattern: string, cwd: string): string {
  const parts = pattern.replaceAll('\\', '/').split('/');
  const prefix: string[] = [];
  for (const part of parts) {
    if (isGlobMagicPart(part)) {
      break;
    }
    prefix.push(part);
  }
  if (prefix.length === 0) {
    return cwd;
  }
  const joined = prefix.join('/');
  // A leading slash split produced an initial empty segment, so rejoin into an absolute POSIX path.
  if (joined === '' && pattern.replaceAll('\\', '/').startsWith('/')) {
    return '/';
  }
  // A Windows drive letter alone (e.g. "C:") must end with "/" so resolve does not use drive-relative cwd.
  if (/^[a-zA-Z]:$/.test(joined)) {
    return `${joined}/`;
  }
  return resolve(cwd, joined);
}

/** Return the active recorder state installed on this thread, or null if hooks are not installed. */
export function recorderState(): RecorderState | null {
  const state = Reflect.get(process, RECORDER_STATE) as RecorderState | undefined;
  return state ?? null;
}

/**
 * Install fs, child_process, worker_threads, Module._resolveFilename, ES module resolution, and env hooks on this thread.
 * Idempotent per thread: later calls return the first installed state.
 */
export function installHooks(options: HookOptions): RecorderState {
  const existing = recorderState();
  if (existing !== null) {
    return existing;
  }

  const rawRealpathNative = fs.realpathSync.native;
  const rawRealpathSync = fs.realpathSync;
  const rawRealpathAsync = fs.realpath;
  const rawRealpathAsyncNative = fs.realpath.native;
  const rawStatSync = fs.statSync;
  const rawLstatSync = fs.lstatSync;
  const rawReaddirSync = fs.readdirSync;

  const rawFs = {
    ...fs,
    realpathSync: Object.assign(
      (...args: Parameters<typeof fs.realpathSync>) => rawRealpathSync.apply(fs, args),
      { native: rawRealpathNative },
    ),
    realpath: Object.assign(
      (...args: Parameters<typeof fs.realpath>) => {
        rawRealpathAsync.apply(fs, args);
      },
      { native: rawRealpathAsyncNative },
    ),
    promises: { ...fsPromises },
  } as typeof import('node:fs');

  const fileEvents: FileEvent[] = [];
  const resolutions: ObservedResolution[] = [];
  const children: ChildStart[] = [];
  const envRead = new Set<string>();
  // Never emptied: what a process or thread loaded stays, so each later window holds it too.
  const natives = new Map<string, NativeReader>();
  const addNative = (reader: string, allowed: boolean): void => {
    natives.set(`${allowed ? '+' : '-'}${reader}`, { reader, allowed });
  };

  const builds: BundlerBuild[] = [];
  const addBuild = (tool: BundlerBuild['tool'], entries: readonly string[] | null): void => {
    builds.push({ tool, entries });
  };
  const serviceInputs: RequestReader[] = [];
  const tsconfigs = new Map<string, TsconfigLookup>();
  const addTsconfig = (path: string, named: boolean): void => {
    const t = nowHr();
    tsconfigs.set(`${named ? '=' : '^'}${path}`, { path, named, t });
    // A cache keeps the file it was made for, and any later lookup may use that cache.
    for (const [key, lookup] of tsconfigs) {
      if (lookup.named) {
        tsconfigs.set(key, { ...lookup, t });
      }
    }
  };

  let depth = 0;
  const suppressed = new AsyncLocalStorage<boolean>();
  const isActive = (): boolean => depth === 0 && suppressed.getStore() !== true;

  const runSuppressed = <T>(fn: () => T): T => {
    depth++;
    try {
      return suppressed.run(true, fn);
    } finally {
      depth--;
    }
  };

  const wrapOptionFn = (args: unknown[], optIdx: number, prop: string): unknown[] => {
    const opts = args[optIdx];
    if (!isObjectRecord(opts) || typeof opts[prop] !== 'function') {
      return args;
    }
    const snap = AsyncLocalStorage.snapshot();
    const userFn = opts[prop] as Fn;
    const nextArgs = [...args];
    nextArgs[optIdx] = {
      ...opts,
      [prop]: function (this: unknown, ...fnArgs: unknown[]): unknown {
        return snap(() => {
          const savedDepth = depth;
          depth = 0;
          try {
            return userFn.apply(this, fnArgs as never[]);
          } finally {
            depth = savedDepth;
          }
        });
      },
    };
    return nextArgs;
  };

  const realPathCache = new Map<string, string>();
  const realPathOf = (absPath: string): string => realPathWith(rawRealpathNative, absPath);

  const rawRoot = options.root ?? process.env[ENV.root];
  const rawRootPrefix = rawRoot !== undefined && rawRoot !== '' ? normalizePrefix(resolve(rawRoot)) : null;
  const realRootPrefix =
    rawRoot !== undefined && rawRoot !== ''
      ? normalizePrefix(realPathOf(resolve(rawRoot)))
      : null;

  const isEventUnderRoot = (absPath: string, real: string): boolean => {
    if (realRootPrefix === null) {
      return true;
    }
    return (
      isUnderPrefix(real, realRootPrefix) ||
      isUnderPrefix(absPath, realRootPrefix) ||
      (rawRootPrefix !== null && isUnderPrefix(absPath, rawRootPrefix))
    );
  };

  const entryRealPathOf = (absPath: string): string => {
    const parent = dirname(absPath);
    if (parent === absPath) {
      return realPathOf(absPath);
    }
    return join(realPathOf(parent), basename(absPath));
  };

  const foundOf = (realPath: string): 'file' | 'dir' | null => foundWith(rawStatSync, realPath);

  const namesOf = (realPath: string, found: 'file' | 'dir' | null): readonly string[] | undefined => {
    if (found !== 'dir') {
      return undefined;
    }
    try {
      return rawReaddirSync(realPath);
    } catch {
      return undefined;
    }
  };

  // The reads `loadAndTransform` is about to make in a server the recorder wrapped, one token each.
  const loadReads = new Map<string, Set<symbol>>();

  const takeLoadRead = (absPath: string): boolean => {
    const tokens = loadReads.get(normalizePrefix(absPath));
    const [token] = tokens ?? [];
    return token !== undefined && tokens!.delete(token);
  };

  const expectLoadRead = (file: string): void => {
    const key = normalizePrefix(resolve(file));
    const token = Symbol(key);
    let tokens = loadReads.get(key);
    if (tokens === undefined) {
      tokens = new Set();
      loadReads.set(key, tokens);
    }
    tokens.add(token);
    // Vite reads in the microtask that follows `load`. A token it did not use, when it denies the
    // file or skips it, must not be left for another server's read.
    setImmediate(() => {
      tokens.delete(token);
      if (tokens.size === 0 && loadReads.get(key) === tokens) {
        loadReads.delete(key);
      }
    });
  };

  const isRunnerEvent = (op: 'read' | 'stat', absPath: string): boolean => {
    const caller = directCaller(rawRealpathNative, realPathCache);
    // A plugin or a `globalSetup` file can start a server of its own, and Vite then reads for it.
    if (op === 'read' && isViteLoadAndTransform(caller)) {
      return takeLoadRead(absPath);
    }
    return isRunnerCaller(op, caller, options.viteNodeStats === true);
  };

  const searching = new AsyncLocalStorage<true>();

  const recordFile = (op: FileOp, absPath: string, t: number, entryOnly = false, created = false): void => {
    if (!isLoggablePath(absPath)) {
      return;
    }
    const real = entryOnly ? entryRealPathOf(absPath) : realPathOf(absPath);
    const found = foundOf(real);
    if (op === 'list') {
      const names = namesOf(real, found);
      const bySearch = searching.getStore() === true;
      fileEvents.push({ op, path: absPath, real, found, ...(names === undefined ? {} : { names }), t, ...(bySearch ? { by: 'runner' } : {}) });
      return;
    }
    const byRunner =
      options.role === 'main' &&
      (op === 'read' || op === 'stat') &&
      isEventUnderRoot(absPath, real) &&
      isRunnerEvent(op, absPath);
    fileEvents.push({ op, path: absPath, real, found, t, ...(byRunner ? { by: 'runner' } : {}), ...(created ? { created } : {}) });
  };

  const existsRaw = (absPath: string): boolean => {
    try {
      return rawLstatSync(absPath, { throwIfNoEntry: false }) !== undefined;
    } catch {
      return false;
    }
  };

  const recordListTree = (absDir: string, t: number, visited: Set<string>): void => {
    if (!isLoggablePath(absDir)) {
      return;
    }
    const real = realPathOf(absDir);
    if (visited.has(real)) {
      return;
    }
    visited.add(real);
    const found = foundOf(real);
    const names = namesOf(real, found);
    fileEvents.push(names === undefined ? { op: 'list', path: absDir, real, found, t } : { op: 'list', path: absDir, real, found, names, t });
    if (found !== 'dir' || names === undefined) {
      return;
    }
    for (const name of names) {
      const childPath = join(absDir, name);
      try {
        const st = rawStatSync(childPath, { throwIfNoEntry: false });
        if (st?.isDirectory()) {
          recordListTree(childPath, t, visited);
        }
      } catch {
        // ignore unreadable entries during tree walk
      }
    }
  };

  const recordCpWalk = (absSrc: string, t: number, dereference: boolean, visited: Set<string>): void => {
    if (!isLoggablePath(absSrc)) {
      return;
    }
    const statFn = dereference ? rawStatSync : rawLstatSync;
    let st: ReturnType<typeof rawLstatSync> | undefined;
    try {
      st = statFn(absSrc, { throwIfNoEntry: false });
    } catch {
      st = undefined;
    }
    if (st === undefined) {
      recordFile('read', absSrc, t);
      return;
    }
    if (!st.isDirectory()) {
      recordFile('read', absSrc, t);
      return;
    }
    const real = realPathOf(absSrc);
    if (visited.has(real)) {
      return;
    }
    visited.add(real);
    const names = namesOf(real, 'dir');
    fileEvents.push(names === undefined ? { op: 'list', path: absSrc, real, found: 'dir', t } : { op: 'list', path: absSrc, real, found: 'dir', names, t });
    if (names === undefined) {
      return;
    }
    for (const name of names) {
      const childPath = join(absSrc, name);
      let childSt: ReturnType<typeof rawLstatSync> | undefined;
      try {
        childSt = statFn(childPath, { throwIfNoEntry: false });
      } catch {
        childSt = undefined;
      }
      if (childSt?.isDirectory()) {
        recordCpWalk(childPath, t, dereference, visited);
      } else {
        recordFile('read', childPath, t);
      }
    }
  };

  /** Why a call that writes or removes failed: what was at its path or was not, or that its folder was not. */
  const noteFailure = (absPath: string | null): void => {
    if (absPath !== null) {
      const t = nowHr();
      recordFile('stat', dirname(absPath), t);
      recordFile('stat', absPath, t);
    }
  };

  const isFolder = (absPath: string, statFn: typeof rawStatSync): boolean => {
    try {
      return statFn(absPath, { throwIfNoEntry: false })?.isDirectory() === true;
    } catch {
      return false;
    }
  };

  /** Do these flags of an `open` fail where the path is taken? */
  const isExclusive = (flags: unknown): boolean =>
    typeof flags === 'number' ? (flags & fs.constants.O_EXCL) !== 0 : typeof flags === 'string' && flags.includes('x');

  const flagOf = (writeOptions: unknown): unknown => (isObjectRecord(writeOptions) ? (writeOptions['flag'] ?? undefined) : undefined);

  const classifyOpenFlags = (flags: unknown, defaultMode: 'r' | 'w'): 'read' | 'write' | 'readwrite' => {
    if (flags === undefined) {
      return defaultMode === 'r' ? 'read' : 'write';
    }
    if (typeof flags === 'number') {
      const { O_RDONLY, O_WRONLY, O_RDWR, O_APPEND, O_TRUNC } = fs.constants;
      const acc = flags & (O_RDONLY | O_WRONLY | O_RDWR);
      if (acc === O_RDONLY) {
        return 'read';
      }
      if ((flags & O_APPEND) !== 0) {
        return 'readwrite';
      }
      if ((flags & O_TRUNC) !== 0) {
        return 'write';
      }
      return 'readwrite';
    }
    if (typeof flags === 'string') {
      if (flags === 'r' || flags === 'rs' || flags === 'sr') {
        return 'read';
      }
      if (flags === 'w' || flags === 'wx' || flags === 'xw' || flags === 'w+' || flags === 'wx+' || flags === 'xw+') {
        return 'write';
      }
      return 'readwrite';
    }
    return 'readwrite';
  };

  const copyFunctionProperties = (orig: Fn, wrapped: Fn): void => {
    for (const key of Reflect.ownKeys(orig)) {
      if (key === 'prototype' || key === util.promisify.custom) {
        continue;
      }
      const desc = Object.getOwnPropertyDescriptor(orig, key);
      if (!desc) {
        continue;
      }
      try {
        Object.defineProperty(wrapped, key, key === 'length' || key === 'name' ? desc : { ...desc, configurable: true });
      } catch {
        // ignore non-redefinable properties
      }
    }
  };

  const copyProps = (
    orig: Fn,
    wrapped: Fn,
    onPromisifyBefore?: (args: readonly unknown[]) => void,
    customUseDepth = false,
  ): void => {
    copyFunctionProperties(orig, wrapped);
    const origCustom = Reflect.get(orig, util.promisify.custom) as Fn | undefined;
    if (typeof origCustom === 'function') {
      const wrappedCustom = function (this: unknown, ...args: unknown[]): unknown {
        const active = isActive();
        if (onPromisifyBefore !== undefined && active) {
          onPromisifyBefore(args);
        }
        if (!active || customUseDepth) {
          depth++;
          try {
            return origCustom.apply(this, args as never[]);
          } finally {
            depth--;
          }
        }
        return runSuppressed(() => origCustom.apply(this, args as never[]));
      };
      copyFunctionProperties(origCustom, wrappedCustom);
      try {
        Object.defineProperty(wrapped, util.promisify.custom, {
          value: wrappedCustom,
          configurable: true,
          writable: true,
        });
      } catch {
        // ignore
      }
    }
  };

  const invokeAsyncWithSuppressed = (
    orig: Fn,
    thisArg: unknown,
    args: unknown[],
    mode: 'cb' | 'promise',
    onSuccess?: (result: unknown) => void,
    onFailure?: () => void,
  ): unknown => {
    if (mode === 'cb') {
      const snap = AsyncLocalStorage.snapshot();
      const index = callbackIndex(args);
      if (index >= 0) {
        const cb = args[index] as Callback;
        const callArgs = [...args];
        callArgs[index] = function (this: unknown, ...cbArgs: unknown[]): unknown {
          if (cbArgs[0] == null) {
            onSuccess?.(cbArgs[1]);
          } else {
            onFailure?.();
          }
          return snap(() => cb.apply(this, cbArgs));
        };
        return runSuppressed(() => orig.apply(thisArg, callArgs as never[]));
      }
      return runSuppressed(() => orig.apply(thisArg, args as never[]));
    }
    const promise = runSuppressed(() => orig.apply(thisArg, args as never[]));
    if ((onSuccess !== undefined || onFailure !== undefined) && isPromiseLike(promise)) {
      return promise.then(
        (result) => {
          onSuccess?.(result);
          return result;
        },
        (error: unknown) => {
          onFailure?.();
          throw error;
        },
      );
    }
    return promise;
  };

  interface SyncWrapperHooks<S> {
    readonly before?: (args: unknown[]) => S;
    readonly transformArgs?: (args: unknown[], state: S) => unknown[];
    readonly after?: (args: unknown[], result: unknown, state: S) => void;
    readonly failed?: (state: S) => void;
  }

  const installSyncWrapper = <S = undefined>(
    target: ObjectMap,
    prop: string,
    hooks: SyncWrapperHooks<S>,
  ): void => {
    const orig = target[prop];
    if (typeof orig !== 'function') {
      return;
    }
    const origFn = orig as Fn;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      if (!isActive()) {
        depth++;
        try {
          return origFn.apply(this, args as never[]);
        } finally {
          depth--;
        }
      }
      const state = hooks.before?.(args) as S;
      const callArgs = hooks.transformArgs ? hooks.transformArgs(args, state) : args;
      let result: unknown;
      depth++;
      try {
        result = origFn.apply(this, callArgs as never[]);
      } catch (error: unknown) {
        hooks.failed?.(state);
        throw error;
      } finally {
        depth--;
      }
      hooks.after?.(args, result, state);
      return result;
    };
    copyProps(origFn, wrapped);
    target[prop] = wrapped;
  };

  const installAsyncWrapper = (
    target: ObjectMap,
    prop: string,
    handler: (args: unknown[], orig: Fn, thisArg: unknown) => unknown,
    onPromisifyBefore?: (args: readonly unknown[]) => void,
  ): void => {
    const orig = target[prop];
    if (typeof orig !== 'function') {
      return;
    }
    const origFn = orig as Fn;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      if (!isActive()) {
        depth++;
        try {
          return origFn.apply(this, args as never[]);
        } finally {
          depth--;
        }
      }
      return handler(args, origFn, this);
    };
    copyProps(origFn, wrapped, onPromisifyBefore);
    target[prop] = wrapped;
  };

  const wrapSimpleBefore = (
    target: ObjectMap,
    prop: string,
    op: FileOp,
    mode: 'sync' | 'cb' | 'promise',
    byPathModule = false,
  ): void => {
    // Node's own `realpath` in JavaScript asks `path.resolve`, so a test's `process.cwd` decides there. Asking
    // it once here, and handing on the answer, makes both see the same path.
    const prepare = (args: unknown[]): unknown[] =>
      byPathModule && typeof args[0] === 'string' ? [resolve(args[0]), ...args.slice(1)] : args;
    const recordBefore = (args: readonly unknown[]): void => {
      const abs = resolvePathInput(args[0]);
      if (abs === null) {
        return;
      }
      const t = nowHr();
      if (
        op === 'list' &&
        (prop.startsWith('readdir') || prop.startsWith('opendir')) &&
        isObjectRecord(args[1]) &&
        Boolean(args[1]['recursive'])
      ) {
        recordListTree(abs, t, new Set());
      } else {
        recordFile(op, abs, t);
      }
    };
    if (mode === 'sync') {
      installSyncWrapper(target, prop, {
        before: (args) => {
          const prepared = prepare(args);
          recordBefore(prepared);
          return prepared;
        },
        transformArgs: (_args, prepared) => prepared,
      });
      return;
    }
    installAsyncWrapper(
      target,
      prop,
      (args, orig, thisArg) => {
        const prepared = prepare(args);
        recordBefore(prepared);
        return invokeAsyncWithSuppressed(orig, thisArg, prepared, mode);
      },
      recordBefore,
    );
  };

  const wrapPathMutation = (
    target: ObjectMap,
    prop: string,
    mode: 'sync' | 'cb' | 'promise',
    readArgIdx: number | null,
    writeArgIdx: number,
    entryOnly = false,
    /** Whether the call keeps what the path held, and whether it fails where the path is taken. */
    kind: (args: readonly unknown[]) => { readonly keeps?: boolean; readonly exclusive?: boolean } = () => ({}),
  ): void => {
    interface Target {
      readonly path: string | null;
      readonly exclusive: boolean;
    }
    const before = (args: readonly unknown[]): Target => {
      const { keeps = false, exclusive = false } = kind(args);
      const readPath = readArgIdx === null ? null : resolvePathInput(args[readArgIdx]);
      if (readPath !== null) {
        recordFile('read', readPath, nowHr());
      }
      const path = resolvePathInput(args[writeArgIdx]);
      if (path !== null && keeps && path !== readPath) {
        recordFile('read', path, nowHr());
      }
      return { path, exclusive };
    };
    const done = ({ path, exclusive }: Target): void => {
      if (path !== null) {
        recordFile('write', path, nowHr(), entryOnly, exclusive);
      }
    };
    const failed = ({ path }: Target): void => {
      noteFailure(path);
    };
    if (mode === 'sync') {
      installSyncWrapper(target, prop, {
        before,
        after: (_args, _result, state) => {
          done(state);
        },
        failed,
      });
      return;
    }
    installAsyncWrapper(target, prop, (args, orig, thisArg) => {
      const state = before(args);
      return invokeAsyncWithSuppressed(
        orig,
        thisArg,
        args,
        mode,
        () => {
          done(state);
        },
        () => {
          failed(state);
        },
      );
    });
  };

  const wrapTruncate = (target: ObjectMap, prop: string, mode: 'sync' | 'cb' | 'promise'): void => {
    const before = (args: readonly unknown[]): string | null => {
      const abs = resolvePathInput(args[0]);
      const len = typeof args[1] === 'number' ? args[1] : 0;
      if (abs !== null) {
        // It fails where there is no file.
        recordFile(len > 0 ? 'read' : 'stat', abs, nowHr());
      }
      return abs;
    };
    if (mode === 'sync') {
      installSyncWrapper(target, prop, {
        before,
        after: (_args, _result, abs) => {
          if (abs !== null) {
            recordFile('write', abs, nowHr());
          }
        },
      });
      return;
    }
    installAsyncWrapper(target, prop, (args, orig, thisArg) => {
      const abs = before(args);
      return invokeAsyncWithSuppressed(
        orig,
        thisArg,
        args,
        mode,
        abs === null
          ? undefined
          : () => {
              recordFile('write', abs, nowHr());
            },
      );
    });
  };

  const wrapOpen = (target: ObjectMap, prop: string, mode: 'sync' | 'cb' | 'promise', attachHandle: boolean): void => {
    interface Opened {
      readonly abs: string | null;
      readonly openKind: 'read' | 'write' | 'readwrite';
      readonly exclusive: boolean;
    }
    const failed = ({ abs, openKind }: Opened): void => {
      noteFailure(openKind === 'read' ? null : abs);
    };
    const before = (args: readonly unknown[]): Opened => {
      const abs = resolvePathInput(args[0]);
      const flags = typeof args[1] === 'string' || typeof args[1] === 'number' ? args[1] : undefined;
      const openKind = classifyOpenFlags(flags, 'r');
      if (abs !== null && openKind !== 'write') {
        recordFile('read', abs, nowHr());
      }
      return { abs, openKind, exclusive: openKind !== 'read' && isExclusive(flags) };
    };
    if (mode === 'sync') {
      installSyncWrapper(target, prop, {
        before,
        after: (_args, result, state) => {
          if (state.abs !== null && state.openKind !== 'read') {
            recordFile('write', state.abs, nowHr(), false, state.exclusive);
          }
          if (attachHandle && state.abs !== null && isObjectRecord(result)) {
            wrapFileHandle(result, state.abs);
          }
        },
        failed,
      });
      return;
    }
    installAsyncWrapper(target, prop, (args, orig, thisArg) => {
      const state = before(args);
      const { abs, openKind, exclusive } = state;
      return invokeAsyncWithSuppressed(
        orig,
        thisArg,
        args,
        mode,
        (result) => {
          if (abs !== null && openKind !== 'read') {
            recordFile('write', abs, nowHr(), false, exclusive);
          }
          if (attachHandle && abs !== null && isObjectRecord(result)) {
            wrapFileHandle(result, abs);
          }
        },
        () => {
          failed(state);
        },
      );
    });
  };

  interface CpWrite {
    readonly path: string;
    /** A folder where nothing was, so all that lies below it afterwards is the copy's. */
    readonly created: boolean;
  }

  /** What copying `src` to `dst` writes: a folder that is already there keeps its other files. */
  const planCpWrites = (
    src: string,
    dst: string,
    statFn: typeof rawStatSync,
    writes: CpWrite[],
    visited: Set<string>,
  ): void => {
    const missing = !existsRaw(dst);
    const folder = isFolder(src, statFn);
    if (missing || !folder) {
      writes.push({ path: dst, created: missing && folder });
      return;
    }
    const real = realPathOf(src);
    if (visited.has(real)) {
      return;
    }
    visited.add(real);
    for (const name of namesOf(real, 'dir') ?? []) {
      planCpWrites(join(src, name), join(dst, name), statFn, writes, visited);
    }
  };

  const wrapCp = (target: ObjectMap, prop: string, mode: 'sync' | 'cb' | 'promise'): void => {
    const before = (args: readonly unknown[]): readonly CpWrite[] => {
      const src = resolvePathInput(args[0]);
      const dst = resolvePathInput(args[1]);
      const cpOptions = isObjectRecord(args[2]) ? args[2] : {};
      const dereference = Boolean(cpOptions['dereference']);
      const writes: CpWrite[] = [];
      if (src !== null) {
        recordCpWalk(src, nowHr(), dereference, new Set());
        if (dst !== null) {
          planCpWrites(src, dst, dereference ? rawStatSync : rawLstatSync, writes, new Set());
        }
      }
      // These may leave out what they find there, so what a path held before can stay.
      const excl = typeof cpOptions['mode'] === 'number' && (cpOptions['mode'] & fs.constants.COPYFILE_EXCL) !== 0;
      if (cpOptions['force'] === false || Boolean(cpOptions['errorOnExist']) || typeof cpOptions['filter'] === 'function' || excl) {
        for (const write of writes) {
          if (!write.created) {
            recordFile('read', write.path, nowHr());
          }
        }
      }
      return writes;
    };
    const failed = (writes: readonly CpWrite[]): void => {
      for (const { path } of writes) {
        noteFailure(path);
      }
    };
    const after = (writes: readonly CpWrite[]): void => {
      const t = nowHr();
      for (const write of writes) {
        recordFile('write', write.path, t, true, write.created);
      }
    };
    if (mode === 'sync') {
      installSyncWrapper(target, prop, {
        before,
        transformArgs: (args) => wrapOptionFn(args, 2, 'filter'),
        after: (_args, _result, writes) => {
          after(writes);
        },
        failed,
      });
      return;
    }
    installAsyncWrapper(target, prop, (args, orig, thisArg) => {
      const writes = before(args);
      const callArgs = wrapOptionFn(args, 2, 'filter');
      return invokeAsyncWithSuppressed(
        orig,
        thisArg,
        callArgs,
        mode,
        () => {
          after(writes);
        },
        () => {
          failed(writes);
        },
      );
    });
  };

  const wrapRename = (target: ObjectMap, prop: string, mode: 'sync' | 'cb' | 'promise'): void => {
    interface Renamed {
      readonly src: string | null;
      readonly dst: string | null;
      readonly created: boolean;
    }
    const before = (args: readonly unknown[]): Renamed => {
      const src = resolvePathInput(args[0]);
      const dst = resolvePathInput(args[1]);
      if (src !== null) {
        recordFile('read', src, nowHr());
      }
      return { src, dst, created: src !== null && dst !== null && isFolder(src, rawLstatSync) && !existsRaw(dst) };
    };
    const after = (state: Renamed): void => {
      const t = nowHr();
      if (state.src !== null) {
        recordFile('remove', state.src, t);
      }
      if (state.dst !== null) {
        recordFile('write', state.dst, t, true, state.created);
      }
    };
    if (mode === 'sync') {
      installSyncWrapper(target, prop, {
        before,
        after: (_args, _result, state) => {
          after(state);
        },
        failed: (state) => {
          noteFailure(state.dst);
        },
      });
      return;
    }
    installAsyncWrapper(target, prop, (args, orig, thisArg) => {
      const state = before(args);
      return invokeAsyncWithSuppressed(
        orig,
        thisArg,
        args,
        mode,
        () => {
          after(state);
        },
        () => {
          noteFailure(state.dst);
        },
      );
    });
  };

  const wrapMkdir = (target: ObjectMap, prop: string, mode: 'sync' | 'cb' | 'promise'): void => {
    const before = (args: readonly unknown[]): string[] => {
      const abs = resolvePathInput(args[0]);
      const recursive = isObjectRecord(args[1]) && Boolean(args[1]['recursive']);
      const toCreate: string[] = [];
      if (abs !== null) {
        try {
          if (rawLstatSync(abs, { throwIfNoEntry: false }) === undefined) {
            if (!recursive) {
              toCreate.push(abs);
            } else {
              let cur = abs;
              for (;;) {
                toCreate.push(cur);
                const parent = dirname(cur);
                if (parent === cur) {
                  break;
                }
                if (rawLstatSync(parent, { throwIfNoEntry: false }) !== undefined) {
                  break;
                }
                cur = parent;
              }
              toCreate.reverse();
            }
          }
        } catch {
          // if probing fails, let orig throw or handle normally
        }
      }
      return toCreate;
    };
    const after = (toCreate: readonly string[]): void => {
      if (toCreate.length === 0) {
        return;
      }
      const t = nowHr();
      for (const dir of toCreate) {
        recordFile('write', dir, t, false, true);
      }
    };
    const failed = (args: readonly unknown[]): void => {
      noteFailure(resolvePathInput(args[0]));
    };
    if (mode === 'sync') {
      installSyncWrapper(target, prop, {
        before: (args) => ({ args, toCreate: before(args) }),
        after: (_args, _result, state) => {
          after(state.toCreate);
        },
        failed: (state) => {
          failed(state.args);
        },
      });
      return;
    }
    installAsyncWrapper(target, prop, (args, orig, thisArg) => {
      const toCreate = before(args);
      return invokeAsyncWithSuppressed(
        orig,
        thisArg,
        args,
        mode,
        () => {
          after(toCreate);
        },
        () => {
          failed(args);
        },
      );
    });
  };

  const wrapMkdtemp = (target: ObjectMap, prop: string, mode: 'sync' | 'cb' | 'promise'): void => {
    const onCreated = (result: unknown): void => {
      const created = resolvePathInput(result);
      if (created !== null) {
        recordFile('write', created, nowHr());
      }
    };
    if (mode === 'sync') {
      installSyncWrapper(target, prop, {
        after: (_args, result) => {
          onCreated(result);
        },
      });
      return;
    }
    installAsyncWrapper(target, prop, (args, orig, thisArg) =>
      invokeAsyncWithSuppressed(orig, thisArg, args, mode, onCreated),
    );
  };

  const wrapRemove = (target: ObjectMap, prop: string, mode: 'sync' | 'cb' | 'promise'): void => {
    const before = (args: readonly unknown[]): { readonly abs: string | null; readonly existed: boolean } => {
      const abs = resolvePathInput(args[0]);
      return { abs, existed: abs !== null && existsRaw(abs) };
    };
    const failed = (state: { readonly abs: string | null }): void => {
      noteFailure(state.abs);
    };
    if (mode === 'sync') {
      installSyncWrapper(target, prop, {
        before,
        after: (_args, _result, state) => {
          if (state.abs !== null && state.existed) {
            recordFile('remove', state.abs, nowHr());
          }
        },
        failed,
      });
      return;
    }
    installAsyncWrapper(target, prop, (args, orig, thisArg) => {
      const state = before(args);
      return invokeAsyncWithSuppressed(
        orig,
        thisArg,
        args,
        mode,
        () => {
          if (state.abs !== null && state.existed) {
            recordFile('remove', state.abs, nowHr());
          }
        },
        () => {
          failed(state);
        },
      );
    });
  };

  const attachWriteStreamHook = (stream: unknown, abs: string): void => {
    if (isObjectRecord(stream) && typeof stream['once'] === 'function') {
      (stream['once'] as (ev: string, fn: () => void) => void)('open', () => {
        recordFile('write', abs, nowHr());
      });
    }
  };

  const wrapGlob = (target: ObjectMap, prop: string, mode: 'sync' | 'cb' | 'promise'): void => {
    const orig = target[prop];
    if (typeof orig !== 'function') {
      return;
    }
    const origFn = orig as Fn;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      if (!isActive()) {
        depth++;
        try {
          return origFn.apply(this, args as never[]);
        } finally {
          depth--;
        }
      }
      const opts = isObjectRecord(args[1]) ? args[1] : undefined;
      // Node's glob asks `process.cwd` itself, a test's own if it set one.
      const cwd = (opts ? resolvePathInput(opts['cwd']) : null) ?? process.cwd();
      const patterns = typeof args[0] === 'string' ? [args[0]] : Array.isArray(args[0]) ? args[0].filter((x): x is string => typeof x === 'string') : [];
      const tBefore = nowHr();
      const visited = new Set<string>();
      for (const pattern of patterns) {
        recordListTree(staticGlobPrefix(pattern, cwd), tBefore, visited);
        if (!hasGlobMagic(pattern)) {
          recordFile('stat', resolve(cwd, pattern), tBefore);
        }
      }
      const recordMatches = (matches: unknown): void => {
        if (!Array.isArray(matches)) {
          return;
        }
        for (const item of matches) {
          const p = globResultPath(item, cwd);
          if (p !== null) {
            recordFile('stat', p, tBefore);
          }
        }
      };

      const callArgs = wrapOptionFn(args, 1, 'exclude');
      if (mode === 'sync') {
        let res: unknown;
        depth++;
        try {
          res = origFn.apply(this, callArgs as never[]);
        } finally {
          depth--;
        }
        recordMatches(res);
        return res;
      }
      if (mode === 'cb') {
        const snap = AsyncLocalStorage.snapshot();
        const index = callbackIndex(callArgs);
        if (index >= 0) {
          const cb = callArgs[index] as Callback;
          const cbCallArgs = [...callArgs];
          cbCallArgs[index] = function (this: unknown, ...cbArgs: unknown[]): unknown {
            if (cbArgs[0] == null) {
              recordMatches(cbArgs[1]);
            }
            return snap(() => cb.apply(this, cbArgs));
          };
          return runSuppressed(() => origFn.apply(this, cbCallArgs as never[]));
        }
        return runSuppressed(() => origFn.apply(this, callArgs as never[]));
      }
      // Async iterator returned by fs.promises.glob
      const iter = runSuppressed(() => origFn.apply(this, callArgs as never[])) as AsyncIterableIterator<unknown>;
      if (isObjectRecord(iter) && typeof iter.next === 'function') {
        const origNext = iter.next.bind(iter);
        iter.next = (...nextArgs: unknown[]): Promise<IteratorResult<unknown>> =>
          runSuppressed(() => (origNext as (...a: unknown[]) => Promise<IteratorResult<unknown>>)(...nextArgs)).then(
            (step) => {
              if (!step.done) {
                const p = globResultPath(step.value, cwd);
                if (p !== null) {
                  recordFile('stat', p, tBefore);
                }
              }
              return step;
            },
          );
      }
      return iter;
    };
    copyProps(origFn, wrapped);
    target[prop] = wrapped;
  };

  function wrapFileHandle(handle: FileHandleObj, absPath: string): void {
    const defineHandleMethod = (method: string, orig: Fn, wrapper: Fn): void => {
      copyFunctionProperties(orig, wrapper);
      if (wrapper.name !== method) {
        try {
          Object.defineProperty(wrapper, 'name', { value: method, configurable: true });
        } catch {
          // ignore
        }
      }
      Object.defineProperty(handle, method, {
        value: wrapper,
        configurable: true,
        writable: true,
        enumerable: false,
      });
    };
    const wrapHandleRead = (method: string, op: FileOp, useStore = true): void => {
      const orig = handle[method];
      if (typeof orig !== 'function') {
        return;
      }
      const origFn = orig as Fn;
      defineHandleMethod(method, origFn, function (this: unknown, ...args: unknown[]): unknown {
        const active = isActive();
        if (active) {
          recordFile(op, absPath, nowHr());
        }
        if (!active || !useStore) {
          depth++;
          try {
            return origFn.apply(this, args as never[]);
          } finally {
            depth--;
          }
        }
        return runSuppressed(() => origFn.apply(this, args as never[]));
      });
    };
    const wrapHandleWrite = (method: string, readBefore: (args: readonly unknown[]) => boolean): void => {
      const orig = handle[method];
      if (typeof orig !== 'function') {
        return;
      }
      const origFn = orig as Fn;
      defineHandleMethod(method, origFn, function (this: unknown, ...args: unknown[]): unknown {
        const active = isActive();
        if (!active) {
          depth++;
          try {
            return origFn.apply(this, args as never[]);
          } finally {
            depth--;
          }
        }
        if (readBefore(args)) {
          recordFile('read', absPath, nowHr());
        }
        const res = runSuppressed(() => origFn.apply(this, args as never[]));
        if (isPromiseLike(res)) {
          return res.then((val) => {
            recordFile('write', absPath, nowHr());
            return val;
          });
        }
        return res;
      });
    };

    for (const m of ['readFile', 'read', 'readv']) {
      wrapHandleRead(m, 'read');
    }
    for (const m of ['readLines', 'createReadStream', 'readableWebStream']) {
      wrapHandleRead(m, 'read', false);
    }
    wrapHandleRead('stat', 'stat');
    wrapHandleWrite('writeFile', () => false);
    wrapHandleWrite('appendFile', () => true);
    wrapHandleWrite('write', () => true);
    wrapHandleWrite('writev', () => true);
    wrapHandleWrite('truncate', (args) => typeof args[0] === 'number' && args[0] > 0);

    const origCws = handle['createWriteStream'];
    if (typeof origCws === 'function') {
      const origCwsFn = origCws as Fn;
      defineHandleMethod('createWriteStream', origCwsFn, function (this: unknown, ...args: unknown[]): unknown {
        const active = isActive();
        if (!active) {
          depth++;
          try {
            return origCwsFn.apply(this, args as never[]);
          } finally {
            depth--;
          }
        }
        const flags = isObjectRecord(args[0]) ? args[0]['flags'] : undefined;
        if (classifyOpenFlags(flags, 'w') !== 'write') {
          recordFile('read', absPath, nowHr());
        }
        let stream: unknown;
        depth++;
        try {
          stream = origCwsFn.apply(this, args as never[]);
        } finally {
          depth--;
        }
        attachWriteStreamHook(stream, absPath);
        return stream;
      });
    }
  }

  // Patch fs sync, callback, and fs.promises methods uniformly.
  const fsObj = fs as unknown as ObjectMap;
  const fspObj = fsPromises as unknown as ObjectMap;

  const READ_BASES = ['readFile'] as const;
  const STAT_BASES = ['stat', 'lstat', 'access', 'realpath', 'readlink'] as const;
  const LIST_BASES = ['readdir', 'opendir'] as const;

  for (const base of READ_BASES) {
    wrapSimpleBefore(fsObj, `${base}Sync`, 'read', 'sync');
    wrapSimpleBefore(fsObj, base, 'read', 'cb');
    wrapSimpleBefore(fspObj, base, 'read', 'promise');
  }
  wrapSimpleBefore(fsObj, 'openAsBlob', 'read', 'promise');
  for (const base of STAT_BASES) {
    wrapSimpleBefore(fsObj, `${base}Sync`, 'stat', 'sync', base === 'realpath');
    wrapSimpleBefore(fsObj, base, 'stat', 'cb', base === 'realpath');
    wrapSimpleBefore(fspObj, base, 'stat', 'promise');
  }
  // These fail where there is nothing, and what they tell or change belongs to the path.
  for (const base of ['chmod', 'chown', 'lchmod', 'lchown', 'utimes', 'lutimes', 'statfs']) {
    wrapSimpleBefore(fsObj, `${base}Sync`, 'stat', 'sync');
    wrapSimpleBefore(fsObj, base, 'stat', 'cb');
    wrapSimpleBefore(fspObj, base, 'stat', 'promise');
  }
  wrapSimpleBefore(fsObj, 'watch', 'stat', 'sync');
  wrapSimpleBefore(fsObj, 'watchFile', 'stat', 'sync');
  wrapSimpleBefore(fspObj, 'watch', 'stat', 'sync');
  // Wrap .native on the wrapped realpath/realpathSync functions without mutating rawRealpathSync.
  wrapSimpleBefore(fs.realpathSync as unknown as ObjectMap, 'native', 'stat', 'sync');
  wrapSimpleBefore(fs.realpath as unknown as ObjectMap, 'native', 'stat', 'cb');
  wrapSimpleBefore(fsObj, 'existsSync', 'stat', 'sync');
  wrapSimpleBefore(fsObj, 'exists', 'stat', 'cb');

  for (const base of LIST_BASES) {
    wrapSimpleBefore(fsObj, `${base}Sync`, 'list', 'sync');
    wrapSimpleBefore(fsObj, base, 'list', 'cb');
    wrapSimpleBefore(fspObj, base, 'list', 'promise');
  }

  wrapOpen(fsObj, 'openSync', 'sync', false);
  wrapOpen(fsObj, 'open', 'cb', false);
  wrapOpen(fspObj, 'open', 'promise', true);

  // A stream made from a path opens it with `fs.open`, wrapped above, so streams need no hook of their own.

  const wrapBoth = (
    name: string,
    fn: (target: ObjectMap, prop: string, mode: 'sync' | 'cb' | 'promise') => void,
  ): void => {
    fn(fsObj, `${name}Sync`, 'sync');
    fn(fsObj, name, 'cb');
    fn(fspObj, name, 'promise');
  };

  wrapBoth('writeFile', (t, p, m) => {
    wrapPathMutation(t, p, m, null, 0, false, (args) => {
      const flag = flagOf(args[2]);
      return { keeps: classifyOpenFlags(flag, 'w') !== 'write', exclusive: isExclusive(flag) };
    });
  });
  wrapBoth('appendFile', (t, p, m) => {
    wrapPathMutation(t, p, m, 0, 0, false, (args) => ({ exclusive: isExclusive(flagOf(args[2])) }));
  });
  wrapBoth('truncate', wrapTruncate);
  wrapBoth('copyFile', (t, p, m) => {
    wrapPathMutation(t, p, m, 0, 1, false, (args) => ({
      exclusive: typeof args[2] === 'number' && (args[2] & fs.constants.COPYFILE_EXCL) !== 0,
    }));
  });
  wrapBoth('cp', wrapCp);
  wrapBoth('rename', wrapRename);
  wrapBoth('link', (t, p, m) => {
    wrapPathMutation(t, p, m, 0, 1, true, () => ({ exclusive: true }));
  });
  wrapBoth('symlink', (t, p, m) => {
    wrapPathMutation(t, p, m, null, 1, true, () => ({ exclusive: true }));
  });
  wrapBoth('mkdir', wrapMkdir);
  wrapBoth('mkdtemp', wrapMkdtemp);
  wrapBoth('rm', wrapRemove);
  wrapBoth('rmdir', wrapRemove);
  wrapBoth('unlink', wrapRemove);

  wrapGlob(fsObj, 'globSync', 'sync');
  wrapGlob(fsObj, 'glob', 'cb');
  wrapGlob(fspObj, 'glob', 'promise');

  // Node reads an env file in native code, `.env` in the working directory when it is given none.
  installSyncWrapper(process as unknown as ObjectMap, 'loadEnvFile', {
    before: (args) => {
      const abs = resolvePathInput(args[0] ?? '.env');
      if (abs !== null) {
        recordFile('read', abs, nowHr());
      }
    },
  });

  // A native addon opens files itself. Every load counts, whatever code is running.
  const processObj = process as unknown as ObjectMap;
  const origDlopen = processObj['dlopen'] as Fn;
  const dlopen = function (this: unknown, ...args: unknown[]): unknown {
    if (typeof args[1] !== 'string') {
      // Node turns any other value into a path itself; asking again could give another one.
      addNative('process.dlopen', false);
    } else {
      const real = realPathOf(absolute(args[1])).replace(/^\\\\\?\\(?=[a-zA-Z]:)/, '');
      const name = packageOfRealPath(real);
      addNative(name ?? real, options.role === 'main' && name !== null && MAIN_ADDONS.test(name));
    }
    const result = origDlopen.apply(this, args as never[]);
    // A worker that loaded the addon is flagged already.
    if (options.role === 'main' && typeof args[1] === 'string') {
      const loaded = isObjectRecord(args[0]) ? args[0]['exports'] : undefined;
      const binding = packageOfRealPath(realPathOf(absolute(args[1])))?.startsWith('@rolldown/binding-') === true;
      if (binding || (isObjectRecord(loaded) && 'BindingBundler' in loaded)) {
        watchRolldown(loaded, {
          onBuild: (entries) => {
            addBuild('rolldown', entries);
          },
          onTsconfig: addTsconfig,
          byVite: () => directCaller(rawRealpathNative, undefined, 'rolldown')?.package === 'vite',
        });
      }
    }
    return result;
  };
  copyProps(origDlopen, dlopen);
  processObj['dlopen'] = dlopen;

  // Node's internal bindings, with which old packages read files or start children past every hook.
  const origBinding = processObj['binding'];
  if (typeof origBinding === 'function') {
    const binding = function (this: unknown, ...args: unknown[]): unknown {
      if (typeof args[0] !== 'string' || INTERNAL_BINDINGS.has(args[0])) {
        addNative('process.binding', false);
      }
      return (origBinding as Fn).apply(this, args as never[]);
    };
    copyProps(origBinding as Fn, binding);
    processObj['binding'] = binding;
  }

  // A loader given to `module.register` runs on a thread of Node's own, where nothing is hooked.
  const origRegister = ModuleClass.register;
  if (typeof origRegister === 'function') {
    const register = function (this: unknown, ...args: unknown[]): unknown {
      addNative('module.register', false);
      return origRegister.apply(this, args as never[]);
    };
    copyProps(origRegister, register);
    ModuleClass.register = register;
  }

  if (options.late === true) {
    addNative('worker-start', false);
  }

  // Patch child_process functions.
  const recordChildStart = (
    method: 'spawn' | 'spawnSync' | 'exec' | 'execSync' | 'execFile' | 'execFileSync' | 'fork',
    args: readonly unknown[],
  ): void => {
    const isExec = method === 'exec' || method === 'execSync';
    const isFork = method === 'fork';
    const rawFile = args[0];
    const fileStr = isExec
      ? asString(rawFile)
      : isUrl(rawFile) && rawFile.protocol === 'file:'
        ? fileURLToPath(rawFile)
        : asString(rawFile);
    const cmdArgs = !isExec && Array.isArray(args[1]) ? args[1].map(String) : [];
    const command = isFork
      ? commandBasename(process.execPath)
      : isExec
        ? commandBasename(firstCommandWord(fileStr))
        : commandBasename(fileStr);
    const allowed = options.allowedChild(fileStr, cmdArgs);
    children.push({ command, allowed });
  };

  // What the main process asks an esbuild service to do, read on the way into its stdin.
  const serviceReader = (): RequestReader => {
    const reader = esbuildRequests(
      (entries) => {
        addBuild('esbuild', entries);
      },
      (path) => {
        recordFile('read', path, nowHr());
      },
    );
    serviceInputs.push(reader);
    return reader;
  };
  const bytesOf = (chunk: unknown, encoding: unknown): Uint8Array | null => {
    if (typeof chunk === 'string') {
      return Buffer.from(chunk, typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8');
    }
    return chunk instanceof Uint8Array ? chunk : null;
  };
  const tapInput = (stdin: ObjectMap, reader: RequestReader): void => {
    for (const method of ['write', 'end']) {
      const orig = stdin[method] as Fn;
      stdin[method] = function (this: unknown, ...args: unknown[]): unknown {
        const bytes = bytesOf(args[0], args[1]);
        if (bytes !== null) {
          reader.write(bytes);
        }
        return orig.apply(this, args as never[]);
      };
    }
  };
  const watchService = (args: readonly unknown[], result: unknown): void => {
    const file = isUrl(args[0]) ? fileURLToPath(args[0]) : asString(args[0]);
    if (options.role !== 'main' || !isEsbuildService(file, Array.isArray(args[1]) ? args[1].map(String) : [])) {
      return;
    }
    if (isObjectRecord(result) && isObjectRecord(result['stdin'])) {
      tapInput(result['stdin'], serviceReader());
      return;
    }
    // A sync call takes all of stdin at once, as its `input` option.
    const input = args.find((arg) => isObjectRecord(arg) && 'input' in arg) as ObjectMap | undefined;
    const bytes = input === undefined ? null : bytesOf(input['input'], input['encoding']);
    if (bytes === null) {
      addBuild('esbuild', null);
    } else {
      serviceReader().write(bytes);
    }
  };

  const cpObj = childProcess as unknown as ObjectMap;
  for (const method of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'] as const) {
    const orig = cpObj[method];
    if (typeof orig !== 'function') {
      continue;
    }
    const origFn = orig as Fn;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      const active = isActive();
      if (active) {
        recordChildStart(method, args);
      }
      let result: unknown;
      depth++;
      try {
        result = origFn.apply(this, args as never[]);
      } finally {
        depth--;
      }
      if (active) {
        watchService(args, result);
      }
      return result;
    };
    copyProps(origFn, wrapped, (args) => {
      recordChildStart(method, args);
      // The promisified form gives no chance to read what a service is sent.
      if (options.role === 'main' && isEsbuildService(asString(args[0]), Array.isArray(args[1]) ? args[1].map(String) : [])) {
        addBuild('esbuild', null);
      }
    }, true);
    try {
      cpObj[method] = wrapped;
    } catch {
      // ignore if non-writable
    }
  }

  // The functions above start their child through this method; code can also call it itself.
  const childPrototype = childProcess.ChildProcess.prototype as unknown as ObjectMap;
  const origChildSpawn = childPrototype['spawn'];
  if (typeof origChildSpawn === 'function') {
    const spawnChild = function (this: unknown, ...args: unknown[]): unknown {
      if (isActive()) {
        const file = isObjectRecord(args[0]) ? asString(args[0]['file']) : '';
        children.push({ command: commandBasename(file), allowed: false });
      }
      return (origChildSpawn as Fn).apply(this, args as never[]);
    };
    copyProps(origChildSpawn as Fn, spawnChild);
    childPrototype['spawn'] = spawnChild;
  }

  // Patch worker_threads.Worker.
  const OrigWorker = workerThreads.Worker;
  const WrappedWorker = new Proxy(OrigWorker, {
    construct(Target, argsList: unknown[], newTarget) {
      if (isActive()) {
        const arg0 = argsList[0];
        const fileStr =
          isUrl(arg0) && arg0.protocol === 'file:'
            ? fileURLToPath(arg0)
            : asString(arg0);
        const allowed = options.role === 'main' ? options.allowedChild(fileStr, []) : false;
        children.push({ command: 'worker_threads', allowed });
      }
      depth++;
      try {
        return Reflect.construct(Target, argsList, newTarget) as object;
      } finally {
        depth--;
      }
    },
  });
  try {
    (workerThreads as unknown as ObjectMap)['Worker'] = WrappedWorker;
  } catch {
    // ignore
  }

  // Patch Module._resolveFilename.
  const origResolveFilename = ModuleClass._resolveFilename;
  if (typeof origResolveFilename === 'function') {
    ModuleClass._resolveFilename = function (
      this: unknown,
      request: string,
      parent: { filename?: string } | null | undefined,
      isMain: boolean,
      resolveOptions?: unknown,
    ): string {
      const parentFile = parent && typeof parent.filename === 'string' && parent.filename !== '' ? parent.filename : null;
      if (!isActive() || parentFile === null) {
        depth++;
        try {
          return origResolveFilename.call(this, request, parent, isMain, resolveOptions);
        } finally {
          depth--;
        }
      }
      const importer = realPathOf(absolute(parentFile));
      try {
        let resolved: string;
        depth++;
        try {
          resolved = origResolveFilename.call(this, request, parent, isMain, resolveOptions);
        } finally {
          depth--;
        }
        const target = ModuleClass.isBuiltin(resolved) ? resolved : realPathOf(absolute(resolved));
        resolutions.push({ importer, specifier: request, target, via: 'require' });
        return resolved;
      } catch (err: unknown) {
        // With `paths`, a relative request starts at each of them, and not at the importer.
        const paths: unknown = isObjectRecord(resolveOptions) ? resolveOptions['paths'] : undefined;
        const bases = Array.isArray(paths) && /^\.\.?(?:[/\\]|$)/.test(request) ? paths.filter((base) => typeof base === 'string') : null;
        for (const specifier of bases === null ? [request] : bases.map((base) => resolve(absolute(base), request))) {
          resolutions.push({ importer, specifier, target: null, via: 'require' });
        }
        throw err;
      }
    };
  }

  // Node resolves an ES module inside the runtime, so what an `import()` or an `import.meta.resolve` found, or did
  // not find, shows only here. A file in `node_modules` is the lockfile's to decide.
  const pathOfUrl = (url: string): string => {
    try {
      // From a folder's address Node looks in the folder, as `createRequire` does.
      return realPathOf(fileURLToPath(url.endsWith('/') ? `${url}noop.js` : url));
    } catch {
      return url; // An address that no file of this system has.
    }
  };
  const logImport = (specifier: string, context: ResolveHookContext, url: string | null): void => {
    // A script that names no file has no address, and Node looks from the working directory.
    const { parentURL = `${pathToFileURL(process.cwd()).href}/`, conditions } = context;
    if (!isActive() || !parentURL.startsWith('file:') || conditions.includes('require')) {
      return;
    }
    const target = url?.startsWith('file:') === true ? pathOfUrl(url) : null;
    if (url === null || (target !== null && !/[/\\]node_modules[/\\]/.test(target))) {
      resolutions.push({ importer: pathOfUrl(parentURL), specifier, target, via: 'import' });
    }
  };
  registerHooks({
    resolve(specifier, context, nextResolve) {
      let found: ResolveFnOutput;
      try {
        found = nextResolve(specifier, context);
      } catch (error: unknown) {
        logImport(specifier, context, null);
        throw error;
      }
      logImport(specifier, context, found.url);
      return found;
    },
  });

  try {
    syncBuiltinESMExports();
  } catch {
    // ignore
  }

  let envTracked = false;
  const state: RecorderState = {
    role: options.role,
    first: options.first ?? false,
    worker: `${process.pid}-${workerThreads.threadId}-${randomUUID()}`,
    raw: rawFs,
    session: null,
    drain(): Captured {
      const out: Captured = {
        files: fileEvents.splice(0, fileEvents.length),
        resolutions: resolutions.splice(0, resolutions.length),
        children: children.splice(0, children.length),
        natives: [...natives.values(), ...loadedBuiltins()],
        builds: builds.splice(0, builds.length),
        tsconfigs: [...tsconfigs.values()],
        envRead: [...envRead].sort(),
      };
      if (serviceInputs.some((input) => input.pending())) {
        out.builds.push({ tool: 'esbuild', entries: null });
      }
      envRead.clear();
      tsconfigs.clear();
      return out;
    },
    expectLoadRead,
    testSearch: (run) => searching.run(true, run),
    trackEnv(): void {
      if (envTracked) {
        return;
      }
      envTracked = true;
      const realEnv = process.env;
      process.env = new Proxy(realEnv, {
        get(target, prop) {
          if (typeof prop === 'string' && isActive()) {
            envRead.add(prop);
          }
          return Reflect.get(target, prop, target) as unknown;
        },
        has(target, prop) {
          if (typeof prop === 'string' && isActive()) {
            envRead.add(prop);
          }
          return Reflect.has(target, prop);
        },
        // The default sets a value by redefining the property, which `process.env` refuses for one it has.
        set(target, prop, value) {
          return Reflect.set(target, prop, value);
        },
      });
    },
  };

  Object.defineProperty(process, RECORDER_STATE, {
    value: state,
    configurable: true,
    writable: true,
    enumerable: false,
  });

  return state;
}
