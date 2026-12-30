import type { JsonValue, ReportedConfig } from './types.ts';

/**
 * File operation kinds observed by the recorder (DECISIONS 64 item 5):
 * - A `write` or `remove` is logged only when the call succeeded and created, replaced, or removed the entry.
 * - A write that keeps old contents (an append, an `open` with `a`, `a+`, or `r+`, a positional write, or a
 *   truncate to a non-zero length) also logs a `read` of the path, timed before it. So does a copy that may
 *   leave out what it finds at its target.
 * - A call that needs its target to be absent (a `mkdir`, a link, an exclusive open or copy) logs a `stat` of it
 *   when it fails.
 * - A rename, copy, or link from `A` to `P` also logs a `read` of `A`.
 * - `mkdir` of an existing directory, `chmod`, and `utimes` are not writes.
 */
export type FileOp = 'read' | 'stat' | 'list' | 'write' | 'remove';

export interface FileEvent {
  readonly op: FileOp;
  /** The path as the program named it, absolute. */
  readonly path: string;
  /**
   * The realpath of `path`. For a miss, it is the realpath of the deepest ancestor that exists, joined with
   * the rest; `null` only when no ancestor of the path is under the root (DECISIONS 64 item 5).
   */
  readonly real: string | null;
  /** What was there when the call returned; null for a miss. For write and remove, what the call left. */
  readonly found: 'file' | 'dir' | null;
  /** list only: the names the listing returned. */
  readonly names?: readonly string[];
  /**
   * `Number(process.hrtime.bigint()) / 1e6` in the process that saw it: the machine's monotonic clock, so it
   * compares across the run's processes and threads (DECISIONS 66 item 10). It is taken before the call for
   * `read`, `stat`, and `list`, and after it for `write` and `remove` (DECISIONS 64 item 5).
   */
  readonly t: number;
  /**
   * Set by the recorder on a main-process `read` whose direct caller (the nearest stack frame outside Node) is
   * Vite's `loadAndTransform` or code in `vitest`, and on a main-process `stat` whose direct caller
   * is in `vite` or `vitest`, or on Vitest 3 in `vite-node` (DECISIONS 66 items 15 and 17); and on each `list`
   * of Vitest's search for test files (item 20). Absent on every other event.
   */
  readonly by?: 'runner';
  /** `write` only: the call found nothing at the path and depended on that (DECISIONS 66 item 19). */
  readonly created?: true;
}

/**
 * `importer`, and `target` when it is a file, are absolute paths or `file:` URLs, realpathed as a script is
 * (DECISIONS 64 item 5). `import` is an `import()` or an `import.meta.resolve` that Node itself answered: each one
 * that found nothing, and each one that found a file outside `node_modules`.
 */
export interface ObservedResolution {
  readonly importer: string;
  readonly specifier: string;
  readonly target: string | null;
  readonly via: 'vite' | 'require' | 'import';
}

export interface ChildStart {
  readonly command: string;
  readonly allowed: boolean;
}

/** Code that opens files in native code, so its reads leave no event (DECISIONS 66 item 17). */
export interface NativeReader {
  /** A package's name, a built-in module such as `node:sqlite`, or an addon's absolute path. */
  readonly reader: string;
  /** Known to read nothing of the repository that the run does not report. */
  readonly allowed: boolean;
}

export interface Window {
  readonly project: string;
  readonly testFiles: readonly string[];
  /**
   * Absolute paths or `file:` URLs in which a function ran, realpathed like `FileEvent.real`; `/@fs/` ids
   * and root-relative module URLs are resolved by the recorder (DECISIONS 64 item 5).
   */
  readonly scripts: readonly string[];
  readonly files: readonly FileEvent[];
  readonly resolutions: readonly ObservedResolution[];
  readonly children: readonly ChildStart[];
  /** A worker's native readers stay: each window holds all of its process's or thread's so far. */
  readonly natives: readonly NativeReader[];
  readonly envRead: readonly string[];
  /** Already hashed, by hashEnvironment. */
  readonly environment: Readonly<Record<string, string | null>>;
  readonly pid: number;
  readonly threadId: number;
  /** The worker's id, unique in the run (DECISIONS 64 item 3). */
  readonly worker: string;
}

export interface ProjectEvidence {
  readonly name: string;
  readonly mode: 'node' | 'browser' | 'typecheck';
  readonly isolated: boolean;
  /** Paths absolute; buildRecords makes them repository-relative. */
  readonly reported: ReportedConfig;
  /** The project's resolved options, from normalizeConfigValue. */
  readonly options: JsonValue;
  /** Vite's `resolve.extensions`, where one of them is not a default one. */
  readonly extensions?: readonly string[];
}

/** `file` and `deps` are absolute paths or `file:` URLs, realpathed as a script is (DECISIONS 64 item 5). */
export interface TransformedModule {
  readonly file: string;
  readonly deps: readonly string[];
}

export interface Outcome {
  readonly project: string;
  readonly test: string;
  readonly state: 'pass' | 'fail' | 'skip';
  /** The file was type-checked, beside the tests its project runs. */
  readonly typecheck?: true;
}

export interface RunEvidence {
  /** The repository's top directory, as `fs.realpathSync.native` gives it (DECISIONS 64 item 5). */
  readonly root: string;
  readonly startedAt: string;
  readonly runner: string;
  readonly preload: boolean;
  readonly clearing: boolean;
  readonly rootOptions: JsonValue;
  readonly projects: readonly ProjectEvidence[];
  /** The main process from its first line, and what a worker read before its first window. */
  readonly files: readonly FileEvent[];
  readonly resolutions: readonly ObservedResolution[];
  readonly transformed: readonly TransformedModule[];
  readonly children: readonly ChildStart[];
  /** The main process's native readers, and those a worker had before its first window. */
  readonly natives: readonly NativeReader[];
  /** The recorder's two entry files, the preload and the provider, which Node loads natively (DECISIONS 66 item 18). */
  readonly recorderEntries: readonly string[];
  readonly windows: readonly Window[];
  readonly outcomes: readonly Outcome[];
  /**
   * Absolute path prefixes naming only Vitest's results cache, Vite's `cacheDir`, and the recorder's own
   * output (DECISIONS 64 item 5).
   */
  readonly bookkeeping: readonly string[];
}
