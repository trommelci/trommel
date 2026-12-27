import { AsyncLocalStorage } from 'node:async_hooks';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FileEvent, ObservedResolution, TransformedModule } from '@trommel/core';

import {
  directCaller,
  isViteLoadAndTransform,
  nowHr,
  recorderState,
  unmarkedReadEvent,
} from '../hooks.ts';
import { scriptLocation } from '../worker.ts';

type ObjectRecord = Record<string, unknown>;

export interface ModuleRequest {
  readonly t: number;
  readonly target: string | null;
  resolvedId: string | null;
  readonly moduleNode: unknown;
  /** Set when other code read a graph's map: every module of `env`'s graph, or of all of `vite`'s. */
  readonly wholeGraph?: boolean;
  readonly env: unknown;
  readonly vite: unknown;
  readonly root: string;
}

function isRecord(value: unknown): value is ObjectRecord {
  return typeof value === 'object' && value !== null;
}

type ResolveIdFn = (rawId: string, importer?: string, options?: unknown) => Promise<unknown>;
type GenericFn = (...args: unknown[]) => unknown;

const activeRequestAls = new AsyncLocalStorage<ModuleRequest>();
const viteEnvResolveAls = new AsyncLocalStorage<boolean>();

function isSyntheticViteEnvResolution(
  inViteEnvResolve: boolean,
  importer: string,
  rawId: string,
): boolean {
  if (!inViteEnvResolve) {
    return false;
  }
  return (
    importer.replaceAll('\\', '/').endsWith('/index.html') &&
    rawId.replaceAll('\\', '/').endsWith('/vite/dist/client/env.mjs')
  );
}

// A graph's maps are read all through a run, so the real paths of the callers are kept.
const callerPaths = new Map<string, string>();

function callerPackage(): string | null {
  return directCaller(undefined, callerPaths)?.package ?? null;
}

// `vite-node` is not trusted here: a plugin can run a server of its own over Vitest's Vite server.
function isExternalCaller(): boolean {
  const pkg = callerPackage();
  return pkg !== 'vite' && pkg !== 'vitest';
}

/** On Vitest 3, its `vite-node` runner calls itself for each module it loads. */
function isOutsideViteNode(): boolean {
  return isExternalCaller() && callerPackage() !== 'vite-node';
}

// The recorder reads the graphs too. Its own reads are no one's request.
let recorderReading = 0;

function readingGraphs<T>(read: () => T): T {
  recorderReading++;
  try {
    return read();
  } finally {
    recorderReading--;
  }
}

const GRAPH_MAPS = [
  'idToModuleMap',
  'urlToModuleMap',
  'fileToModulesMap',
  'etagToModuleMap',
  '_unresolvedUrlToModuleMap',
] as const;

/** Call `onRead` when other code reads one of a module graph's maps (DECISIONS 66 item 15). */
function watchGraphMaps(mg: ObjectRecord, onRead: (t: number) => void): void {
  for (const prop of GRAPH_MAPS) {
    const own = Object.getOwnPropertyDescriptor(mg, prop) as
      (AccessorDescriptor & { readonly writable?: boolean }) | undefined;
    if (own === undefined || !('value' in own) || own.configurable !== true) {
      continue;
    }
    let value = own.value;
    let requested = false;
    Object.defineProperty(mg, prop, {
      configurable: true,
      enumerable: own.enumerable === true,
      get(): unknown {
        if (!requested && recorderReading === 0 && isExternalCaller()) {
          requested = true;
          onRead(nowHr());
        }
        return value;
      },
      ...(own.writable === true
        ? {
            set(next: unknown): void {
              value = next;
            },
          }
        : {}),
    });
  }
}

/**
 * Vite's own call of an environment's `fetchModule` is a module runner's transport asking. The
 * runner can be one that other code made, with `createServerModuleRunner`, whose `import` the
 * recorder cannot wrap, so only a call by Vitest itself is no request.
 */
function isOutsideVitest(): boolean {
  return callerPackage() !== 'vitest';
}

// The function behind each wrapper, for the calls of Vitest's own `vite-node` server.
const unwrapped = new WeakMap<object, GenericFn>();

/** Replace a method of `obj` with a wrapper that the server Vitest's `vite-node` gets can see past. */
function replaceMethod(obj: ObjectRecord, method: string, orig: GenericFn, wrapper: GenericFn): void {
  unwrapped.set(wrapper, orig);
  obj[method] = wrapper;
}

// Where a Vite server holds the methods that are wrapped.
const SERVER_PARTS: ReadonlySet<string | symbol> = new Set(['moduleGraph', 'environments', 'client', 'ssr']);

// The `vite-node` servers that already have theirs.
const vitestServers = new WeakSet<object>();

/**
 * The same Vite server, but a call that `vite-node` or Vitest makes on it is Vitest's (DECISIONS 66 item
 * 17). Any other code's call on it is a request, as ever. An `AsyncLocalStorage` marker would not do: a
 * plugin's transform runs inside Vitest's own call.
 */
function asVitests<T extends object>(target: T): T {
  return new Proxy(target, {
    get(obj, prop): unknown {
      const value = Reflect.get(obj, prop, obj) as unknown;
      if (typeof value === 'function') {
        const raw = unwrapped.get(value);
        if (raw === undefined) {
          return (value as GenericFn).bind(obj);
        }
        return (...args: unknown[]): unknown => {
          const pkg = callerPackage();
          return (pkg === 'vite-node' || pkg === 'vitest' ? raw : (value as GenericFn)).apply(obj, args);
        };
      }
      return SERVER_PARTS.has(prop) && isRecord(value) ? asVitests(value) : value;
    },
  });
}

function envNamed(vite: ObjectRecord, name: string): ObjectRecord | null {
  const envs = vite['environments'];
  if (!isRecord(envs)) {
    return null;
  }
  const env = envs[name];
  return isRecord(env) ? env : null;
}

interface AccessorDescriptor {
  readonly configurable?: boolean;
  readonly enumerable?: boolean;
  readonly get?: (this: unknown) => unknown;
  readonly set?: (this: unknown, value: unknown) => void;
  readonly value?: unknown;
}

function findPropertyDescriptor(obj: object, prop: string): AccessorDescriptor | undefined {
  let cur: object | null = obj;
  while (cur !== null) {
    const desc = Object.getOwnPropertyDescriptor(cur, prop) as AccessorDescriptor | undefined;
    if (desc !== undefined) {
      return desc;
    }
    cur = Object.getPrototypeOf(cur) as object | null;
  }
  return undefined;
}

function wrapLazyProperty(obj: object, prop: string, onValue: (value: unknown) => void): void {
  const own = Object.getOwnPropertyDescriptor(obj, prop) as AccessorDescriptor | undefined;
  if (own !== undefined && 'value' in own) {
    onValue(own.value);
    return;
  }
  const desc = findPropertyDescriptor(obj, prop);
  if (desc === undefined || typeof desc.get !== 'function') {
    return;
  }
  const origGet = desc.get;
  const origSet = desc.set;
  let overrideValue: unknown;
  let hasOverride = false;
  Object.defineProperty(obj, prop, {
    enumerable: desc.enumerable ?? true,
    configurable: true,
    get(this: unknown): unknown {
      const value = hasOverride ? overrideValue : origGet.call(this);
      onValue(value);
      return value;
    },
    set(this: unknown, value: unknown): void {
      if (origSet !== undefined) {
        origSet.call(this, value);
      } else {
        overrideValue = value;
        hasOverride = true;
      }
      onValue(value);
    },
  });
}

function stripQuery(loc: string): string {
  const q = loc.indexOf('?');
  const h = loc.indexOf('#');
  const cut = q < 0 ? h : h < 0 ? q : Math.min(q, h);
  return cut < 0 ? loc : loc.slice(0, cut);
}

function isRealFilePath(raw: string): boolean {
  return raw !== '' && !raw.includes('\0') && isAbsolute(raw);
}

function toCandidatePaths(raw: string, root: string): string[] {
  const out = new Set<string>();
  const add = (value: string): void => {
    out.add(value);
    const slash = value.replaceAll('\\', '/');
    out.add(slash);
    const clean = stripQuery(slash);
    out.add(clean);
  };
  add(raw);
  if (raw.startsWith('/@fs/')) {
    const rest = raw.slice('/@fs/'.length);
    add(/^\/|^[a-zA-Z]:[/\\]|^file:/i.test(rest) ? rest : `/${rest}`);
  } else if (raw.startsWith('file:')) {
    try {
      add(fileURLToPath(raw));
    } catch {
      // ignore invalid file URL
    }
  } else if (!raw.startsWith('\0') && !raw.startsWith('/') && !raw.startsWith('virtual:')) {
    add(resolve(root, raw));
  }
  return [...out];
}

function iterableNodes(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null || !(Symbol.iterator in value)) {
    return [];
  }
  return [...(value as Iterable<unknown>)];
}

/** Log calls other code makes to Vite, or to Vitest, for a module (DECISIONS 66 item 15). */
function requestWrappers(
  vite: ObjectRecord,
  root: string,
  onRequest: ((request: ModuleRequest) => void) | undefined,
): {
  recordRequest: (target: string | null, moduleNode: unknown, env: unknown, t: number) => ModuleRequest;
  wrapAsyncRequest: (
    obj: ObjectRecord,
    method: string,
    targetEnvOf: (args: readonly unknown[]) => ObjectRecord | null,
    resultHasId?: boolean,
    isRequest?: () => boolean,
  ) => void;
} {
  const recordRequest = (
    target: string | null,
    moduleNode: unknown,
    env: unknown,
    t: number,
  ): ModuleRequest => {
    const req: ModuleRequest = { t, target, resolvedId: null, moduleNode, env, vite, root };
    onRequest?.(req);
    return req;
  };

  const wrapAsyncRequest = (
    obj: ObjectRecord,
    method: string,
    targetEnvOf: (args: readonly unknown[]) => ObjectRecord | null,
    resultHasId = true,
    isRequest = isExternalCaller,
  ): void => {
    if (typeof obj[method] !== 'function') {
      return;
    }
    const orig = obj[method] as GenericFn;
    replaceMethod(obj, method, orig, function (this: unknown, ...args: unknown[]): unknown {
      if (onRequest === undefined || !isRequest()) {
        return orig.apply(this, args);
      }
      const t = nowHr();
      const target = typeof args[0] === 'string' ? args[0] : null;
      const req = recordRequest(target, null, targetEnvOf(args), t);
      const res = activeRequestAls.run(req, () => orig.apply(this, args));
      if (resultHasId && isRecord(res) && typeof res['then'] === 'function') {
        return (res as unknown as Promise<unknown>).then((val) => {
          if (isRecord(val) && typeof val['id'] === 'string' && val['id'] !== '' && req.resolvedId === null) {
            req.resolvedId = val['id'];
          }
          return val;
        });
      }
      return res;
    });
  };

  return { recordRequest, wrapAsyncRequest };
}

/**
 * Wrap Vitest's own ways to import a file, on a `Vitest` or `TestProject` object: `import`, its
 * module runner, and Vitest 3's `vitenode` server. Vitest is then the reader, so a call from other
 * code counts as a request for the module.
 */
export function wrapVitestImports(
  owner: unknown,
  vite: unknown,
  wrapped: WeakSet<object>,
  root: string,
  onRequest: (request: ModuleRequest) => void,
): void {
  if (!isRecord(owner) || !isRecord(vite)) {
    return;
  }
  const { wrapAsyncRequest } = requestWrappers(vite, root, onRequest);
  const wrap = (obj: unknown, methods: readonly string[], isRequest = isExternalCaller): void => {
    if (!isRecord(obj)) {
      return;
    }
    for (const method of methods) {
      const key = obj[method];
      if (typeof key === 'function' && !wrapped.has(key)) {
        // No result is asked for an `id`: an imported module may export anything under that name.
        wrapAsyncRequest(obj, method, () => null, false, isRequest);
        wrapped.add(obj[method] as object);
      }
    }
  };
  const viteNode = owner['vitenode'];
  // Only Vitest 3 has `vitenode`, and there its runner is `vite-node`'s.
  const runnerCalls = isRecord(viteNode) ? isOutsideViteNode : isExternalCaller;
  wrap(owner, ['import']);
  wrap(
    owner['runner'],
    ['import', 'executeId', 'executeFile', 'cachedRequest', 'directRequest', 'dependencyRequest'],
    runnerCalls,
  );
  // Its own methods call each other: `fetchModule` calls `transformRequest`, then `fetchResult`.
  wrap(viteNode, ['transformRequest', 'fetchModule', 'fetchResult', 'transformModule'], isOutsideViteNode);
  if (isRecord(viteNode) && isRecord(viteNode['server']) && !vitestServers.has(viteNode)) {
    vitestServers.add(viteNode);
    const server = viteNode['server'];
    const ours = asVitests(server);
    // Only `vite-node` itself is given it. A plugin that takes the property gets the plain server, so one of
    // its own that it makes from that asks as the plugin does.
    Object.defineProperty(viteNode, 'server', {
      configurable: true,
      enumerable: true,
      get: () => (callerPackage() === 'vite-node' ? ours : server),
      set: (value: unknown) => {
        Object.defineProperty(viteNode, 'server', { configurable: true, enumerable: true, writable: true, value });
      },
    });
  }
}

/** A file's imports, as the module runners that ran it saw them. */
export type RuntimeImports = ReadonlyMap<string, ReadonlySet<string>>;

export interface ModuleRunnerAt {
  readonly runner: unknown;
  readonly root: string;
}

function mapOf(value: unknown): ReadonlyMap<unknown, unknown> | null {
  return value instanceof Map ? (value as ReadonlyMap<unknown, unknown>) : null;
}

/**
 * Read what each main-process module runner evaluated. An `import()` of a variable is in no module
 * graph: the runner that ran it is the only one to know that edge. Vite's and Vitest 4's and 5's
 * runners hold it in `evaluatedModules`, and Vitest 3's `vite-node` in `moduleCache`.
 */
export function collectRuntimeImports(runners: readonly ModuleRunnerAt[]): RuntimeImports {
  const byFile = new Map<string, Set<string>>();
  for (const { runner, root } of runners) {
    if (!isRecord(runner)) {
      continue;
    }
    const evaluated = isRecord(runner['evaluatedModules'])
      ? mapOf(runner['evaluatedModules']['idToModuleMap'])
      : null;
    const modules = evaluated ?? mapOf(runner['moduleCache']);
    if (modules === null) {
      continue;
    }
    const fileOf = (id: string): string => {
      // Not `modules.get`: vite-node's map makes an entry for a key it lacks.
      const node = Map.prototype.get.call(modules, id) as unknown;
      const raw =
        isRecord(node) && typeof node['file'] === 'string' && node['file'] !== '' ? node['file'] : id;
      // `vite-node` keeps a relative id as it is, and Vite loads it from the root.
      return scriptLocation(/^\.\.?[/\\]/.test(raw) ? resolve(root, stripQuery(raw)) : raw, root);
    };
    // A builtin or a virtual module is no file: what such a module imports is the importer's own.
    const addImports = (file: string, node: unknown, passed: Set<string>): void => {
      for (const dep of isRecord(node) ? iterableNodes(node['imports']) : []) {
        if (typeof dep !== 'string') {
          continue;
        }
        const imported = fileOf(dep);
        if (!isRealFilePath(imported)) {
          if (!passed.has(dep)) {
            passed.add(dep);
            addImports(file, Map.prototype.get.call(modules, dep), passed);
          }
          continue;
        }
        if (imported === file) {
          continue;
        }
        let imports = byFile.get(file);
        if (imports === undefined) {
          imports = new Set();
          byFile.set(file, imports);
        }
        imports.add(imported);
      }
    };
    for (const [id, node] of modules) {
      if (typeof id === 'string') {
        const file = fileOf(id);
        if (isRealFilePath(file)) {
          addImports(file, node, new Set());
        }
      }
    }
  }
  return byFile;
}

/**
 * `loadAndTransform` reads a module's file when `load` gives nothing. Saying so for each wrapped
 * container marks the reads of Vitest's servers only.
 */
function wrapLoad(container: ObjectRecord): void {
  if (typeof container['load'] !== 'function') {
    return;
  }
  const origLoad = container['load'] as GenericFn;
  container['load'] = function (this: unknown, ...args: unknown[]): unknown {
    const id = args[0];
    const forRead = typeof id === 'string' && isViteLoadAndTransform(directCaller());
    const result = origLoad.apply(this, args);
    if (!forRead) {
      return result;
    }
    return Promise.resolve(result).then((loaded) => {
      if (loaded === null || loaded === undefined) {
        recorderState()?.expectLoadRead(stripQuery(id));
      }
      return loaded;
    });
  };
}

/**
 * Wrap `resolveId` on each environment's `pluginContainer` (never `vite.pluginContainer`, which
 * delegates on Vite 6 and may warn on Vite 8), and wrap module request/runner/graph entry points so
 * non-runner calls to Vite for a module log unmarked reads.
 */
export function wrapEnvironmentContainers(
  vite: unknown,
  wrappedContainers: WeakSet<object>,
  onResolve: (resolution: ObservedResolution) => void,
  root: string,
  onRequest?: (request: ModuleRequest) => void,
  onRunner?: (runner: unknown) => void,
): void {
  if (!isRecord(vite)) {
    return;
  }

  const { recordRequest, wrapAsyncRequest } = requestWrappers(vite, root, onRequest);

  const wrapModuleGraph = (mg: unknown, env: ObjectRecord | null): void => {
    if (!isRecord(mg) || wrappedContainers.has(mg)) {
      return;
    }
    wrappedContainers.add(mg);
    if (onRequest !== undefined) {
      // One request a graph is enough: it stands for all the graph holds at the end of the run.
      let requested = false;
      watchGraphMaps(mg, (t) => {
        if (!requested) {
          requested = true;
          onRequest({ t, target: null, resolvedId: null, moduleNode: null, wholeGraph: true, env, vite, root });
        }
      });
    }
    for (const method of ['getModuleById', 'getModuleByEtag']) {
      if (typeof mg[method] !== 'function') {
        continue;
      }
      const orig = mg[method] as GenericFn;
      replaceMethod(mg, method, orig, function (this: unknown, ...args: unknown[]): unknown {
        const external = onRequest !== undefined && isExternalCaller();
        const t = external ? nowHr() : 0;
        const mod = orig.apply(this, args);
        if (external && isRecord(mod)) {
          recordRequest(typeof args[0] === 'string' ? args[0] : null, mod, env, t);
        }
        return mod;
      });
    }
    if (typeof mg['getModulesByFile'] === 'function') {
      const orig = mg['getModulesByFile'] as GenericFn;
      replaceMethod(mg, 'getModulesByFile', orig, function (this: unknown, ...args: unknown[]): unknown {
        const external = onRequest !== undefined && isExternalCaller();
        const t = external ? nowHr() : 0;
        const mods = orig.apply(this, args);
        if (external && mods !== undefined && mods !== null) {
          for (const mod of iterableNodes(mods)) {
            if (isRecord(mod)) {
              recordRequest(typeof args[0] === 'string' ? args[0] : null, mod, env, t);
            }
          }
        }
        return mods;
      });
    }
    if (typeof mg['getModuleByUrl'] === 'function') {
      const orig = mg['getModuleByUrl'] as GenericFn;
      replaceMethod(mg, 'getModuleByUrl', orig, async function (this: unknown, ...args: unknown[]): Promise<unknown> {
        const external = onRequest !== undefined && isExternalCaller();
        const t = external ? nowHr() : 0;
        const mod: unknown = await orig.apply(this, args);
        if (external && isRecord(mod)) {
          recordRequest(typeof args[0] === 'string' ? args[0] : null, mod, env, t);
        }
        return mod;
      });
    }
  };

  const wrapRunner = (runner: unknown, env: ObjectRecord): void => {
    if (!isRecord(runner) || wrappedContainers.has(runner)) {
      return;
    }
    wrappedContainers.add(runner);
    onRunner?.(runner);
    wrapAsyncRequest(runner, 'import', () => env);
  };

  if (!wrappedContainers.has(vite)) {
    wrappedContainers.add(vite);
    wrapAsyncRequest(vite, 'transformRequest', (args) =>
      isRecord(args[1]) && Boolean(args[1]['ssr']) ? envNamed(vite, 'ssr') : envNamed(vite, 'client'),
    );
    wrapAsyncRequest(vite, 'warmupRequest', (args) =>
      isRecord(args[1]) && Boolean(args[1]['ssr']) ? envNamed(vite, 'ssr') : envNamed(vite, 'client'),
    );
    wrapAsyncRequest(vite, 'ssrLoadModule', () => envNamed(vite, 'ssr'));
    wrapAsyncRequest(vite, 'fetchModule', () => envNamed(vite, 'ssr'));

    wrapLazyProperty(vite, 'moduleGraph', (mg) => {
      wrapModuleGraph(mg, null);
    });
  }

  if (!isRecord(vite['environments'])) {
    return;
  }
  for (const env of Object.values(vite['environments'])) {
    if (!isRecord(env)) {
      continue;
    }
    if (!wrappedContainers.has(env)) {
      wrappedContainers.add(env);
      wrapAsyncRequest(env, 'transformRequest', () => env);
      wrapAsyncRequest(env, 'warmupRequest', () => env);
      wrapAsyncRequest(env, 'fetchModule', () => env, true, isOutsideVitest);
      wrapModuleGraph(env['moduleGraph'], env);
      if ('runner' in env) {
        wrapLazyProperty(env, 'runner', (runner) => {
          wrapRunner(runner, env);
        });
      }
    }

    if (!isRecord(env['pluginContainer'])) {
      continue;
    }
    const container = env['pluginContainer'];
    if (wrappedContainers.has(container) || typeof container['resolveId'] !== 'function') {
      continue;
    }
    wrappedContainers.add(container);
    wrapLoad(container);
    const origResolveId = (container['resolveId'] as ResolveIdFn).bind(container);
    container['resolveId'] = async (rawId: string, importer?: string, options?: unknown): Promise<unknown> => {
      const invokeResolve = (): Promise<unknown> => origResolveId(rawId, importer, options);
      const result =
        rawId === '/@vite/env' && (importer === undefined || importer === '')
          ? await viteEnvResolveAls.run(true, invokeResolve)
          : await invokeResolve();
      const activeReq = activeRequestAls.getStore();
      if (activeReq?.resolvedId === null) {
        if (typeof result === 'string' && result !== '') {
          activeReq.resolvedId = result;
        } else if (isRecord(result) && typeof result['id'] === 'string' && result['id'] !== '') {
          activeReq.resolvedId = result['id'];
        }
      }
      if (
        typeof importer === 'string' &&
        importer !== '' &&
        !isSyntheticViteEnvResolution(viteEnvResolveAls.getStore() === true, importer, rawId)
      ) {
        let target: string | null = null;
        if (typeof result === 'string' && result !== '') {
          target = scriptLocation(result, root);
        } else if (isRecord(result) && typeof result['id'] === 'string' && result['id'] !== '') {
          target = scriptLocation(result['id'], root);
        }
        onResolve({
          importer: scriptLocation(importer, root),
          specifier: rawId,
          target,
          via: 'vite',
        });
      }
      return result;
    };
  }
}

function mapLookup(val: unknown): ((key: string) => unknown) | null {
  if (!isRecord(val) || typeof val['get'] !== 'function') {
    return null;
  }
  const getFn = val['get'] as (key: string) => unknown;
  return (key: string) => getFn.call(val, key);
}

function findModulesInGraph(mg: ObjectRecord, candidates: readonly string[]): ObjectRecord[] {
  const found: ObjectRecord[] = [];
  const seen = new Set<object>();
  const push = (node: unknown): void => {
    if (isRecord(node) && !seen.has(node)) {
      seen.add(node);
      found.push(node);
    }
  };
  const byId = mapLookup(mg['idToModuleMap']);
  const byUrl = mapLookup(mg['urlToModuleMap']);
  const byFile = mapLookup(mg['fileToModulesMap']);
  const byUnresolved = mapLookup(mg['_unresolvedUrlToModuleMap']);

  for (const candidate of candidates) {
    if (byId !== null) {
      push(byId(candidate));
    }
    if (byUrl !== null) {
      push(byUrl(candidate));
    }
    if (byFile !== null) {
      for (const node of iterableNodes(byFile(candidate))) {
        push(node);
      }
    }
    if (byUnresolved !== null) {
      const val = byUnresolved(candidate);
      if (isRecord(val) && typeof val['then'] !== 'function') {
        push(val);
      }
    }
  }
  return found;
}

function everyModule(mg: ObjectRecord): ObjectRecord[] {
  const nodes: unknown[] = [];
  const byId = mg['idToModuleMap'];
  if (isRecord(byId) && typeof byId['values'] === 'function') {
    nodes.push(...(byId['values'] as () => Iterable<unknown>).call(byId));
  }
  // A module made for a file alone, as for a stylesheet's import, has no id.
  const byFile = mg['fileToModulesMap'];
  if (isRecord(byFile) && typeof byFile['values'] === 'function') {
    for (const mods of (byFile['values'] as () => Iterable<unknown>).call(byFile)) {
      nodes.push(...iterableNodes(mods));
    }
  }
  return nodes.filter(isRecord);
}

/**
 * Resolve every non-runner Vite module/graph request into unmarked `read` `FileEvent`s by walking the
 * module graph at the end of the run (`t` is the call time, and modules without a file still pass
 * their imports on).
 */
export function collectRequestedReads(
  requests: readonly ModuleRequest[],
  rawFs: typeof import('node:fs'),
  runtimeImports: RuntimeImports = new Map(),
): FileEvent[] {
  return readingGraphs(() => requestedReads(requests, rawFs, runtimeImports));
}

function requestedReads(
  requests: readonly ModuleRequest[],
  rawFs: typeof import('node:fs'),
  runtimeImports: RuntimeImports,
): FileEvent[] {
  const events: FileEvent[] = [];
  const seenEventKeys = new Set<string>();
  const emitRead = (rawPath: string, t: number): void => {
    const clean = stripQuery(rawPath);
    if (!isRealFilePath(clean)) {
      return;
    }
    const abs = resolve(clean);
    const key = `${abs}\0${t}`;
    if (seenEventKeys.has(key)) {
      return;
    }
    seenEventKeys.add(key);
    const ev = unmarkedReadEvent(abs, t, rawFs);
    if (ev !== null) {
      events.push(ev);
    }
  };

  for (const req of requests) {
    const envPairs: { mg: ObjectRecord; container: ObjectRecord | null }[] = [];
    if (isRecord(req.env) && isRecord(req.env['moduleGraph'])) {
      envPairs.push({
        mg: req.env['moduleGraph'],
        container: isRecord(req.env['pluginContainer']) ? req.env['pluginContainer'] : null,
      });
    }
    if (isRecord(req.vite) && isRecord(req.vite['environments'])) {
      for (const env of Object.values(req.vite['environments'])) {
        if (isRecord(env) && isRecord(env['moduleGraph']) && env !== req.env) {
          envPairs.push({
            mg: env['moduleGraph'],
            container: isRecord(env['pluginContainer']) ? env['pluginContainer'] : null,
          });
        }
      }
    }

    const seeds: ObjectRecord[] = [];
    if (req.wholeGraph === true) {
      for (const { mg } of isRecord(req.env) ? envPairs.slice(0, 1) : envPairs) {
        seeds.push(...everyModule(mg));
      }
    } else if (isRecord(req.moduleNode)) {
      seeds.push(req.moduleNode);
    } else {
      const candidateStrings: string[] = [];
      for (const raw of [req.resolvedId, req.target]) {
        if (typeof raw === 'string' && raw !== '') {
          candidateStrings.push(...toCandidatePaths(raw, req.root));
        }
      }
      for (const { mg } of envPairs) {
        const matched = findModulesInGraph(mg, candidateStrings);
        seeds.push(...matched);
        if (matched.length > 0 && req.env !== null) {
          break;
        }
      }
    }

    if (seeds.length === 0) {
      for (const raw of [req.resolvedId, req.target]) {
        if (typeof raw !== 'string' || raw === '') {
          continue;
        }
        for (const candidate of toCandidatePaths(raw, req.root)) {
          if (isRealFilePath(candidate)) {
            emitRead(candidate, req.t);
            break;
          }
        }
      }
      continue;
    }

    const visited = new Set<object>();
    const queue: ObjectRecord[] = [];
    for (const seed of seeds) {
      if (!visited.has(seed)) {
        visited.add(seed);
        queue.push(seed);
      }
    }
    const ran = new Set<string>();
    const followRuntime = (file: string): void => {
      for (const dep of runtimeImports.get(scriptLocation(file, req.root)) ?? []) {
        if (ran.has(dep)) {
          continue;
        }
        ran.add(dep);
        const depMods = envPairs.flatMap(({ mg }) => findModulesInGraph(mg, toCandidatePaths(dep, req.root)));
        for (const depMod of depMods) {
          if (!visited.has(depMod)) {
            visited.add(depMod);
            queue.push(depMod);
          }
        }
        emitRead(dep, req.t);
        followRuntime(dep);
      }
    };
    while (queue.length > 0) {
      const node = queue.pop()!;
      if (typeof node['file'] === 'string') {
        emitRead(node['file'], req.t);
        followRuntime(node['file']);
      }
      for (const dep of iterableNodes(node['importedModules'])) {
        if (isRecord(dep) && !visited.has(dep)) {
          visited.add(dep);
          queue.push(dep);
        }
      }
      const modId = typeof node['id'] === 'string' ? node['id'] : null;
      if (modId !== null) {
        for (const { mg, container } of envPairs) {
          if (container === null || typeof container['_getAddedImports'] !== 'function') {
            continue;
          }
          try {
            const added = (container['_getAddedImports'] as (id: string) => Iterable<string> | null | undefined)(modId);
            if (added != null && typeof added[Symbol.iterator] === 'function') {
              for (const depId of added) {
                if (typeof depId !== 'string' || depId === '') {
                  continue;
                }
                const depMods = findModulesInGraph(mg, [depId]);
                if (depMods.length > 0) {
                  for (const depMod of depMods) {
                    if (!visited.has(depMod)) {
                      visited.add(depMod);
                      queue.push(depMod);
                    }
                  }
                } else {
                  emitRead(depId, req.t);
                }
              }
            }
          } catch {
            // ignore internal helper failures
          }
        }
      }
    }
  }

  return events;
}

/**
 * Collect transformed modules and their declared/imported dependencies from each environment's
 * `moduleGraph` (reading `transformResult`, `importedModules`, and `_getAddedImports`).
 */
export function collectEnvironmentModules(
  vite: unknown,
  seenGraphs: WeakSet<object>,
  root: string,
  byFile: Map<string, Set<string>>,
): void {
  readingGraphs(() => {
    environmentModules(vite, seenGraphs, root, byFile);
  });
}

function environmentModules(
  vite: unknown,
  seenGraphs: WeakSet<object>,
  root: string,
  byFile: Map<string, Set<string>>,
): void {
  if (!isRecord(vite) || !isRecord(vite['environments'])) {
    return;
  }
  for (const env of Object.values(vite['environments'])) {
    if (!isRecord(env) || !isRecord(env['moduleGraph'])) {
      continue;
    }
    const mg = env['moduleGraph'];
    if (seenGraphs.has(mg)) {
      continue;
    }
    seenGraphs.add(mg);
    const container = isRecord(env['pluginContainer']) ? env['pluginContainer'] : null;
    const map = isRecord(mg['idToModuleMap'])
      ? (mg['idToModuleMap'] as { entries?: () => Iterable<[unknown, unknown]> })
      : isRecord(mg['urlToModuleMap'])
        ? (mg['urlToModuleMap'] as { entries?: () => Iterable<[unknown, unknown]> })
        : null;
    if (map === null || typeof map.entries !== 'function') {
      continue;
    }
    for (const [, mod] of map.entries()) {
      if (!isRecord(mod) || !mod['transformResult']) {
        continue;
      }
      const rawLoc =
        typeof mod['file'] === 'string' && mod['file'] !== ''
          ? mod['file']
          : typeof mod['id'] === 'string' && mod['id'] !== ''
            ? mod['id']
            : typeof mod['url'] === 'string' && mod['url'] !== ''
              ? mod['url']
              : null;
      if (rawLoc === null) {
        continue;
      }
      const file = scriptLocation(rawLoc, root);
      let deps = byFile.get(file);
      if (deps === undefined) {
        deps = new Set<string>();
        byFile.set(file, deps);
      }
      const imported = mod['importedModules'];
      const depsList: readonly unknown[] | null =
        imported instanceof Set ? [...(imported as Set<unknown>)] : Array.isArray(imported) ? (imported as unknown[]) : null;
      if (depsList !== null) {
        for (const dep of depsList) {
          if (!isRecord(dep)) {
            continue;
          }
          const depRaw =
            typeof dep['file'] === 'string' && dep['file'] !== ''
              ? dep['file']
              : typeof dep['id'] === 'string' && dep['id'] !== ''
                ? dep['id']
                : typeof dep['url'] === 'string' && dep['url'] !== ''
                  ? dep['url']
                  : null;
          if (depRaw !== null) {
            const loc = scriptLocation(depRaw, root);
            if (loc !== file) {
              deps.add(loc);
            }
          }
        }
      }
      if (container !== null && typeof container['_getAddedImports'] === 'function' && typeof mod['id'] === 'string') {
        try {
          const added = (container['_getAddedImports'] as (id: string) => Iterable<string> | null | undefined)(mod['id']);
          if (added != null && typeof added[Symbol.iterator] === 'function') {
            for (const depId of added) {
              if (typeof depId === 'string' && depId !== '') {
                const loc = scriptLocation(depId, root);
                if (loc !== file) {
                  deps.add(loc);
                }
              }
            }
          }
        } catch {
          // ignore internal helper failures
        }
      }
    }
  }
}

function forwardReach(byFile: ReadonlyMap<string, ReadonlySet<string>>, seeds: Iterable<string>): Set<string> {
  const reached = new Set<string>();
  const queue: string[] = [];
  for (const seed of seeds) {
    if (byFile.has(seed) && !reached.has(seed)) {
      reached.add(seed);
      queue.push(seed);
    }
  }
  while (queue.length > 0) {
    const cur = queue.pop()!;
    const deps = byFile.get(cur);
    if (deps === undefined) {
      continue;
    }
    for (const dep of deps) {
      if (byFile.has(dep) && !reached.has(dep)) {
        reached.add(dep);
        queue.push(dep);
      }
    }
  }
  return reached;
}

/**
 * Exclude only what the recorder itself brings: the provider's forward reach minus the forward
 * reach of every transformed module outside it.
 */
export function finalizeTransformed(
  byFile: Map<string, Set<string>>,
  excludeEntry?: string,
  runtimeImports: RuntimeImports = new Map(),
): { readonly transformed: TransformedModule[]; readonly excluded: ReadonlySet<string> } {
  for (const [file, imports] of runtimeImports) {
    const deps = byFile.get(file);
    for (const dep of deps === undefined ? [] : imports) {
      deps!.add(dep);
    }
  }
  const excluded = new Set<string>();
  if (excludeEntry !== undefined && byFile.has(excludeEntry)) {
    const providerReach = forwardReach(byFile, [excludeEntry]);
    const outsideSeeds = [...byFile.keys()].filter((file) => !providerReach.has(file));
    const outsideReach = forwardReach(byFile, outsideSeeds);
    for (const file of providerReach) {
      if (!outsideReach.has(file)) {
        excluded.add(file);
        byFile.delete(file);
      }
    }
  }
  const transformed = [...byFile.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([file, deps]) => ({
      file,
      deps: [...deps].filter((dep) => !excluded.has(dep)).sort(),
    }));
  return { transformed, excluded };
}
