// esbuild and Rolldown read the entries of a build, and what those import, by themselves. The recorder says
// which builds the main process started; the provider judges them when the run ends (DECISIONS 66 item 17).
import { basename, resolve } from 'node:path';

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

/** The classes of Rolldown's addon that read the files of a build. */
const ROLLDOWN_CLASSES = ['BindingBundler', 'BindingWatcher', 'BindingWatcherBundler', 'BindingDevEngine'] as const;

/** `BindingBundler`'s methods that read no file; every other one counts as a build. */
const QUIET_METHODS: ReadonlySet<string> = new Set(['constructor', 'close', 'getClosed', 'getWatchFiles']);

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

function watchBundler(bundler: object, onBuild: (entries: readonly string[] | null) => void): void {
  const prototype = Object.getPrototypeOf(bundler) as object;
  for (const name of Object.getOwnPropertyNames(prototype)) {
    const method = Object.getOwnPropertyDescriptor(prototype, name)?.value as unknown;
    if (QUIET_METHODS.has(name) || typeof method !== 'function') {
      continue;
    }
    // A property of the instance, so the instance stays the native object the addon knows.
    Object.defineProperty(bundler, name, {
      configurable: true,
      writable: true,
      value: function (this: unknown, ...args: unknown[]): unknown {
        onBuild(rolldownEntries(args[0]));
        return (method as Fn).apply(this, args);
      },
    });
  }
}

/**
 * Watch the classes in the exports of Rolldown's addon, before its library takes them. An export that is
 * missing or cannot be replaced counts as a build: what would be done with it goes unseen.
 */
export function watchRolldown(exports: unknown, onBuild: (entries: readonly string[] | null) => void): void {
  if (!isRecord(exports)) {
    onBuild(null);
    return;
  }
  for (const name of ROLLDOWN_CLASSES) {
    const original = exports[name];
    if (typeof original !== 'function') {
      onBuild(null);
      continue;
    }
    const watched = new Proxy(original, {
      construct(target, args: unknown[], newTarget) {
        const instance = Reflect.construct(target, args, newTarget) as object;
        try {
          if (name === 'BindingBundler') {
            watchBundler(instance, onBuild);
          } else {
            // A watcher or a dev engine builds again whenever it likes.
            onBuild(null);
          }
        } catch {
          onBuild(null);
        }
        return instance;
      },
    });
    if (!Reflect.set(exports, name, watched) || exports[name] !== watched) {
      onBuild(null);
    }
  }
}
