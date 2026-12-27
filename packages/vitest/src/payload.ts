import type { ChildStart, FileEvent, NativeReader, ObservedResolution } from '@trommel/core';

import type { BundlerBuild } from './bundlers.ts';
import type { TsconfigLookup } from './tsconfigs.ts';

export const RECORDER_STATE = Symbol.for('trommel.recorder');

export const ENV = {
  dir: 'TROMMEL_RECORD_DIR',
  root: 'TROMMEL_RECORD_ROOT',
  track: 'TROMMEL_RECORD_TRACK',
  preload: 'TROMMEL_RECORD_PRELOAD',
  coverage: 'TROMMEL_RECORD_COVERAGE',
} as const;

export const RECORDER = 'trommel-vitest-1';
export const EVIDENCE_FORMAT = 'trommel-evidence-1';
export const WINDOW_FORMAT = 'trommel-window-1';

export interface Captured {
  readonly files: FileEvent[];
  readonly resolutions: ObservedResolution[];
  readonly children: ChildStart[];
  readonly natives: NativeReader[];
  /** The builds of esbuild and Rolldown that the main process started. */
  readonly builds: BundlerBuild[];
  /** Where Rolldown looked for a TypeScript configuration in the main process. */
  readonly tsconfigs: TsconfigLookup[];
  readonly envRead: string[];
}

export interface WindowPayload {
  readonly format: typeof WINDOW_FORMAT;
  readonly scripts: readonly string[];
  readonly files: readonly FileEvent[];
  readonly resolutions: readonly ObservedResolution[];
  readonly children: readonly ChildStart[];
  readonly natives: readonly NativeReader[];
  readonly envRead: readonly string[];
  readonly environment: Readonly<Record<string, string | null>>;
  readonly pid: number;
  readonly threadId: number;
  readonly worker: string;
  readonly before: Captured | null;
}

export interface RecorderState {
  readonly role: 'main' | 'worker';
  readonly first: boolean;
  readonly worker: string;
  readonly raw: typeof import('node:fs');
  session: unknown;
  drain(): Captured;
  trackEnv(): void;
  /** Say that Vite's `loadAndTransform` is about to read this file for a server Vitest made. */
  expectLoadRead(file: string): void;
  /** Run Vitest's search for test files, whose listings are marked (DECISIONS 66 item 20). */
  testSearch(run: () => unknown): unknown;
}
