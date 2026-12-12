import type { JsonValue, ReportedConfig } from './types.ts';

export type FileOp = 'read' | 'stat' | 'list' | 'write' | 'remove';

export interface FileEvent {
  readonly op: FileOp;
  /** The path as the program named it, absolute. */
  readonly path: string;
  /** Its realpath; null when nothing was there. */
  readonly real: string | null;
  /** What was there when the call returned; null for a miss. For write and remove, what the call left. */
  readonly found: 'file' | 'dir' | null;
  /** list only: the names the listing returned. */
  readonly names?: readonly string[];
  /** performance.timeOrigin + performance.now() in the process that saw it (DECISIONS 64). */
  readonly t: number;
}

export interface ObservedResolution {
  readonly importer: string;
  readonly specifier: string;
  readonly target: string | null;
  readonly via: 'vite' | 'require';
}

export interface ChildStart {
  readonly command: string;
  readonly allowed: boolean;
}

export interface Window {
  readonly project: string;
  readonly testFiles: readonly string[];
  /** Script URLs, Vite ids or paths in which a function ran. */
  readonly scripts: readonly string[];
  readonly files: readonly FileEvent[];
  readonly resolutions: readonly ObservedResolution[];
  readonly children: readonly ChildStart[];
  readonly envRead: readonly string[];
  /** Already hashed, by hashEnvironment. */
  readonly environment: Readonly<Record<string, string | null>>;
  readonly pid: number;
  readonly threadId: number;
}

export interface ProjectEvidence {
  readonly name: string;
  readonly mode: 'node' | 'browser' | 'typecheck';
  readonly isolated: boolean;
  /** Paths absolute; buildRecords makes them repository-relative. */
  readonly reported: ReportedConfig;
  /** The project's resolved options, from normalizeConfigValue. */
  readonly options: JsonValue;
}

export interface TransformedModule {
  readonly file: string;
  readonly deps: readonly string[];
}

export interface Outcome {
  readonly project: string;
  readonly test: string;
  readonly state: 'pass' | 'fail' | 'skip';
}

export interface RunEvidence {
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
  readonly windows: readonly Window[];
  readonly outcomes: readonly Outcome[];
  /** Absolute path prefixes of the runner's bookkeeping. */
  readonly bookkeeping: readonly string[];
}
