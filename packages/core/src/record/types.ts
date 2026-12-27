export const RECORDS_FORMAT = 'trommel-records-1';
export const RECORDER = 'trommel-vitest-1';
export const CLOSURE_FRAME = 'trommel-closure-1';

export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export type FlagKind =
  | 'subprocess'
  | 'unmapped-script'
  | 'untracked-read'
  | 'modified-read'
  | 'resolution-mismatch'
  | 'unexplained-load'
  | 'preload-missing'
  | 'native-read';

export type Flag = readonly [FlagKind, string];

export type ClosurePair = readonly [string, string | null];

export interface Sources {
  readonly static: number;
  readonly declared: number;
  readonly dynamic: number;
}

export interface TestRecord {
  readonly test: string;
  readonly project: string;
  readonly snapshot: { readonly commit: string; readonly tree: string };
  readonly config: string | null;
  readonly engine: string;
  readonly recorder: string;
  readonly time: string;
  readonly environment: Readonly<Record<string, string | null>>;
  readonly closure: readonly ClosurePair[];
  readonly digest: string;
  readonly discharged: readonly (readonly [string, string])[];
  readonly flags: readonly Flag[];
  readonly sources: Sources;
  readonly envRead: readonly string[];
}

export type UnrecordedReason = 'failed' | 'skipped' | 'browser' | 'typecheck';

export interface Unrecorded {
  readonly test: string;
  readonly project: string;
  readonly reason: UnrecordedReason;
}

export interface ReportedAlias {
  readonly find: string | { readonly regexp: string; readonly flags: string };
  readonly replacement: string;
  readonly customResolver?: { readonly function: true };
}

export interface ReportedConfig {
  readonly configFile: string | null;
  readonly configImports: readonly string[];
  readonly setupFiles: readonly string[];
  readonly globalSetup: readonly string[];
  readonly environment: string;
  readonly runner: string | null;
  readonly alias: readonly ReportedAlias[];
  readonly conditions: readonly string[];
  readonly deps: JsonValue;
  readonly pool: string;
  readonly isolate: boolean;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
  readonly testNamePattern: string | null;
  readonly plugins: readonly string[];
  /** Paths outside the repository, left out of the lists above. */
  readonly outside: number;
}

export interface RecordsFile {
  readonly format: string;
  readonly configs: Readonly<Record<string, ReportedConfig>>;
  readonly records: readonly TestRecord[];
  readonly unrecorded: readonly Unrecorded[];
}
