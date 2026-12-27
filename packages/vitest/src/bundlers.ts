// esbuild and Rolldown read the entries of a build, and what those import, by themselves. The recorder says
// which builds the main process started, and where Rolldown looked for a TypeScript configuration; the provider
// judges them when the run ends (DECISIONS 66 item 17).
import { basename, dirname, resolve } from 'node:path';

export interface BundlerBuild {
  readonly tool: 'esbuild' | 'rolldown';
  /** The entry files, absolute; null when the recorder cannot tell what the build reads. */
  readonly entries: readonly string[] | null;
}

type ObjectRecord = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;

function isRecord(value: unknown): value is ObjectRecord {
  return typeof value === 'object' && value !== null;
}

/** Is this esbuild's binary, started as the service its library sends requests to? */
export function isEsbuildService(file: string, args: readonly string[]): boolean {
  const base = basename(file.replaceAll('\\', '/'));
  return (base === 'esbuild' || base.toLowerCase() === 'esbuild.exe') && args.some((a) => a.startsWith('--service'));
}

/** One value of esbuild's protocol, as `encodePacket` in its `lib/main.js` writes it. */
function decodeValue(bytes: Buffer): unknown {
  let at = 0;
  const take = (length: number): Buffer => {
    if (at + length > bytes.length) {
      throw new Error('short packet');
    }
    at += length;
    return bytes.subarray(at - length, at);
  };
  const size = (): number => take(4).readUInt32LE(0);
  const text = (): string => take(size()).toString('utf8');
  const value = (): unknown => {
    switch (take(1)[0]) {
      case 0:
        return null;
      case 1:
        return take(1)[0] !== 0;
      case 2:
        return size();
      case 3:
        return text();
      case 4:
        return take(size());
      case 5: {
        const items: unknown[] = [];
        for (let left = size(); left > 0; left--) {
          items.push(value());
        }
        return items;
      }
      case 6: {
        const entries: [string, unknown][] = [];
        for (let left = size(); left > 0; left--) {
          const key = text();
          entries.push([key, value()]);
        }
        return Object.fromEntries(entries);
      }
      default:
        throw new Error('unknown value');
    }
  };
  const out = value();
  if (at !== bytes.length) {
    throw new Error('bytes left over');
  }
  return out;
}

function esbuildEntries(request: ObjectRecord): string[] | null {
  const { entries, flags, absWorkingDir, stdinContents, context } = request;
  // A context can be served or watched, stdin contents import files, and `--inject` names more of them.
  if (context !== false || stdinContents !== null || typeof absWorkingDir !== 'string') {
    return null;
  }
  if (!Array.isArray(flags) || flags.some((flag) => typeof flag !== 'string' || flag.startsWith('--inject'))) {
    return null;
  }
  if (!Array.isArray(entries)) {
    return null;
  }
  const out: string[] = [];
  for (const entry of entries as unknown[]) {
    if (!Array.isArray(entry) || typeof entry[1] !== 'string') {
      return null;
    }
    out.push(resolve(absWorkingDir, entry[1]));
  }
  return out;
}

/** The commands that read no file. `transform` is judged apart. */
const QUIET_COMMANDS: ReadonlySet<unknown> = new Set(['format-msgs', 'analyze-metafile', 'cancel', 'dispose', 'error']);

export interface RequestReader {
  write(bytes: Uint8Array): void;
  /** True while part of a packet is still to come: it could be a build. */
  pending(): boolean;
}

/** Read the packets written to an esbuild service's stdin, however the writes are split or joined. */
export function esbuildRequests(
  onBuild: (entries: readonly string[] | null) => void,
  onRead: (path: string) => void,
): RequestReader {
  let buffer = Buffer.alloc(0);
  const judge = (packet: Buffer): void => {
    // An odd id answers a request of esbuild's own.
    if ((packet.readUInt32LE(0) & 1) !== 0) {
      return;
    }
    const request = decodeValue(packet.subarray(4));
    if (!isRecord(request)) {
      onBuild(null);
    } else if (request['command'] === 'build') {
      onBuild(esbuildEntries(request));
    } else if (request['command'] === 'transform') {
      // A large input goes through a temporary file, which esbuild then reads.
      if (request['inputFS'] === true) {
        const input = request['input'];
        if (input instanceof Uint8Array) {
          onRead(resolve(Buffer.from(input).toString('utf8')));
        } else {
          onBuild(null);
        }
      }
    } else if (!QUIET_COMMANDS.has(request['command'])) {
      onBuild(null);
    }
  };
  return {
    write(bytes: Uint8Array): void {
      buffer = Buffer.concat([buffer, bytes]);
      while (buffer.length >= 4) {
        const end = 4 + buffer.readUInt32LE(0);
        if (buffer.length < end) {
          break;
        }
        const packet = buffer.subarray(4, end);
        buffer = buffer.subarray(end);
        try {
          judge(packet);
        } catch {
          onBuild(null);
        }
      }
    },
    pending: () => buffer.length > 0,
  };
}

/** The classes of Rolldown's addon that read files for the code that makes one: a build's, or a path's. */
const ROLLDOWN_CLASSES = ['BindingBundler', 'BindingWatcher', 'BindingWatcherBundler', 'BindingDevEngine', 'ResolverFactory'] as const;

/** `BindingBundler`'s methods that read no file; every other one counts as a build. */
const QUIET_METHODS: ReadonlySet<string> = new Set(['constructor', 'close', 'getClosed', 'getWatchFiles']);

/** The functions that look up a file's TypeScript configuration, and where each takes its options. */
const TSCONFIG_READERS = { enhancedTransform: 2, enhancedTransformSync: 2, resolveTsconfig: null } as const;

/** Built-in plugins that read no file, whoever calls them. `builtin:vite-resolve` looks for files. */
const QUIET_PLUGINS: ReadonlySet<unknown> = new Set([
  'builtin:replace',
  'builtin:vite-json',
  'builtin:oxc-runtime',
  'builtin:vite-react-refresh-wrapper',
]);

export interface RolldownSink {
  onBuild(entries: readonly string[] | null): void;
  /** A search for a `tsconfig.json` from a directory upward, or, when `named`, the use of that file. */
  onTsconfig(path: string, named: boolean): void;
  /** Is the code that called Rolldown's library Vite? */
  byVite(): boolean;
}

function rolldownEntries(options: unknown): string[] | null {
  const input = isRecord(options) && isRecord(options['inputOptions']) ? options['inputOptions'] : null;
  if (input === null || !Array.isArray(input['input'])) {
    return null;
  }
  const cwd = typeof input['cwd'] === 'string' ? input['cwd'] : process.cwd();
  const out: string[] = [];
  for (const item of input['input'] as unknown[]) {
    if (!isRecord(item) || typeof item['import'] !== 'string') {
      return null;
    }
    out.push(resolve(cwd, item['import']));
  }
  return out;
}

/** Replace a method of a native instance by its own property, so it stays the object the addon knows. */
function tapMethod(instance: object, name: string, method: Fn, before: (args: readonly unknown[]) => void): void {
  Object.defineProperty(instance, name, {
    configurable: true,
    enumerable: true,
    writable: true,
    value: function (this: unknown, ...args: unknown[]): unknown {
      before(args);
      return method.apply(this, args);
    },
  });
}

function watchBundler(bundler: object, sink: RolldownSink): void {
  const prototype = Object.getPrototypeOf(bundler) as object;
  for (const name of Object.getOwnPropertyNames(prototype)) {
    const method = Object.getOwnPropertyDescriptor(prototype, name)?.value as unknown;
    if (!QUIET_METHODS.has(name) && typeof method === 'function') {
      tapMethod(bundler, name, method as Fn, (args) => {
        sink.onBuild(rolldownEntries(args[0]));
      });
    }
  }
}

/** The directory of a module id, without its query; `cwd` for an id that is no path. */
function directoryOf(id: unknown, cwd: string): string {
  return typeof id === 'string' && !id.includes('\0') ? dirname(resolve(cwd, id.replace(/\?.*$/s, ''))) : cwd;
}

/**
 * A built-in plugin that is called outside a build. What Vite's own resolver finds is compared with the static
 * resolver's, but with `tsconfigPaths` it also searches for the configuration that governs each importer.
 */
function watchPlugin(plugin: object, binding: unknown, sink: RolldownSink): void {
  const name = isRecord(binding) ? binding['__name'] : undefined;
  if (QUIET_PLUGINS.has(name)) {
    return;
  }
  if (name !== 'builtin:vite-resolve' || !sink.byVite()) {
    sink.onBuild(null);
    return;
  }
  const options = isRecord(binding) && isRecord(binding['options']) ? binding['options'] : {};
  const resolveOptions = isRecord(options['resolveOptions']) ? options['resolveOptions'] : {};
  if (resolveOptions['tsconfigPaths'] !== true) {
    return;
  }
  const root = typeof resolveOptions['root'] === 'string' ? resolveOptions['root'] : process.cwd();
  if (typeof options['tsconfig'] === 'string') {
    sink.onTsconfig(resolve(root, options['tsconfig']), true);
  }
  const resolveId = (plugin as ObjectRecord)['resolveId'];
  if (typeof resolveId !== 'function') {
    sink.onBuild(null);
    return;
  }
  tapMethod(plugin, 'resolveId', resolveId as Fn, (args) => {
    sink.onTsconfig(directoryOf(args[1], root), false);
  });
}

function watchClass(exports: ObjectRecord, name: string, sink: RolldownSink, onNew: (instance: object, args: readonly unknown[]) => void): void {
  const original = exports[name];
  if (typeof original !== 'function') {
    sink.onBuild(null);
    return;
  }
  const watched = new Proxy(original, {
    construct(target, args: unknown[], newTarget) {
      const instance = Reflect.construct(target, args, newTarget) as object;
      try {
        onNew(instance, args);
      } catch {
        sink.onBuild(null);
      }
      return instance;
    },
    get(target, key, receiver): unknown {
      const value = Reflect.get(target, key, receiver) as unknown;
      // A static method, such as `ResolverFactory.default`, makes an instance that no `construct` shows.
      if (typeof value === 'function' && Object.hasOwn(target, key)) {
        sink.onBuild(null);
      }
      return value;
    },
  });
  replaceExport(exports, name, watched, sink);
}

function replaceExport(exports: ObjectRecord, name: string, value: unknown, sink: RolldownSink): void {
  if (!Reflect.set(exports, name, value) || exports[name] !== value) {
    sink.onBuild(null);
  }
}

/**
 * Watch the exports of Rolldown's addon that read files, before its library takes them. One that is missing
 * or cannot be replaced counts as a build: what would be done with it goes unseen.
 */
export function watchRolldown(exports: unknown, sink: RolldownSink): void {
  if (!isRecord(exports)) {
    sink.onBuild(null);
    return;
  }
  for (const name of ROLLDOWN_CLASSES) {
    watchClass(exports, name, sink, (instance) => {
      if (name === 'BindingBundler') {
        watchBundler(instance, sink);
      } else {
        // A watcher or a dev engine builds again whenever it likes, and a resolver looks for any path.
        sink.onBuild(null);
      }
    });
  }
  watchClass(exports, 'BindingCallableBuiltinPlugin', sink, (instance, args) => {
    watchPlugin(instance, args[0], sink);
  });
  // A cache made for one configuration file gives that file to every lookup it serves.
  watchClass(exports, 'TsconfigCache', sink, (_instance, args) => {
    if (typeof args[1] === 'string') {
      sink.onTsconfig(resolve(args[1]), true);
    }
  });
  for (const [name, optionsAt] of Object.entries(TSCONFIG_READERS)) {
    const original = exports[name];
    if (typeof original !== 'function') {
      sink.onBuild(null);
      continue;
    }
    const watched = function (this: unknown, ...args: unknown[]): unknown {
      const options = optionsAt === null ? undefined : args[optionsAt];
      const cwd = isRecord(options) && typeof options['cwd'] === 'string' ? options['cwd'] : process.cwd();
      const tsconfig = isRecord(options) ? options['tsconfig'] : undefined;
      if (typeof tsconfig === 'string') {
        sink.onTsconfig(resolve(cwd, tsconfig), true);
      } else if (tsconfig !== false && !isRecord(tsconfig)) {
        sink.onTsconfig(directoryOf(args[0], cwd), false);
      }
      return (original as Fn).apply(this, args);
    };
    replaceExport(exports, name, watched, sink);
  }
}
