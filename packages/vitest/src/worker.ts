import fs from 'node:fs';
import { Session } from 'node:inspector/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { threadId } from 'node:worker_threads';

import { environment, hashEnvironment } from '@trommel/core/environment';

import { installHooks, recorderState } from './hooks.ts';
import { ENV, WINDOW_FORMAT, type Captured, type WindowPayload } from './payload.ts';
import { workerAllowedChild } from './role.ts';

const WORKER_STATE = Symbol.for('trommel.recorder.worker');
const DEVICE_PREFIX = /^(?:\\\\[?.]\\|\/\/[?.]\/)/;
const FS_PREFIX = '/@fs/';
const ABSOLUTE_OR_FILE = /^\/|^[a-zA-Z]:[/\\]|^file:/i;

interface WorkerCoverageState {
  started: boolean;
  /** The run's root, kept because a test may replace `process.env`. */
  root: string;
  environment: Readonly<Record<string, string | null>>;
  before: Captured | null;
  session: Session | null;
}

function getWorkerState(): WorkerCoverageState {
  const existing = Reflect.get(process, WORKER_STATE) as WorkerCoverageState | undefined;
  if (existing !== undefined) {
    return existing;
  }
  const created: WorkerCoverageState = {
    started: false,
    root: '',
    environment: {},
    before: null,
    session: null,
  };
  Object.defineProperty(process, WORKER_STATE, {
    value: created,
    configurable: true,
    writable: true,
    enumerable: false,
  });
  return created;
}

function splitQuery(location: string): readonly [string, string] {
  const prefix = DEVICE_PREFIX.exec(location)?.[0] ?? '';
  const rest = location.slice(prefix.length);
  const q = rest.indexOf('?');
  if (q < 0) {
    return [location, ''];
  }
  const cut = prefix.length + q;
  return [location.slice(0, cut), location.slice(cut)];
}

function rawFs(): typeof import('node:fs') {
  return recorderState()?.raw ?? fs;
}

function tryRealpath(absPath: string): string {
  const raw = rawFs();
  try {
    return raw.realpathSync.native(absPath);
  } catch {
    const [base, query] = splitQuery(absPath);
    if (query !== '') {
      try {
        return `${raw.realpathSync.native(base)}${query}`;
      } catch {
        return absPath;
      }
    }
    return absPath;
  }
}

function existsRaw(target: string): boolean {
  try {
    return rawFs().statSync(target, { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
}

function activeSession(): Session | null {
  const rState = recorderState();
  if (rState !== null && rState.session !== null) {
    return rState.session as Session;
  }
  return getWorkerState().session;
}

/** Normalize a V8 script URL or Vite module id to a realpathed path, virtual id, or scheme id (S3). */
export function scriptLocation(url: string, root: string): string {
  if (url.startsWith('node:') || url.startsWith('data:') || url.startsWith('internal/') || url.startsWith('/@id/')) {
    return url;
  }
  let loc = url;
  if (loc.startsWith('file:')) {
    try {
      loc = fileURLToPath(loc);
    } catch {
      return url;
    }
  }
  const nul = loc.indexOf('\0');
  if (nul >= 0) {
    return loc.slice(nul);
  }
  if (loc.startsWith(FS_PREFIX)) {
    const rest = loc.slice(FS_PREFIX.length);
    loc = ABSOLUTE_OR_FILE.test(rest) ? rest : `/${rest}`;
  }
  if (loc.startsWith('/') && !loc.startsWith('//')) {
    const [noQuery] = splitQuery(loc);
    const normRoot = root.replaceAll('\\', '/');
    const normLoc = noQuery.replaceAll('\\', '/');
    const underRoot = normRoot !== '' && (normLoc === normRoot || normLoc.startsWith(`${normRoot}/`));
    if (underRoot || existsRaw(noQuery)) {
      return tryRealpath(loc);
    }
    if (root !== '' && existsRaw(join(root, noQuery.slice(1)))) {
      return tryRealpath(join(root, loc.slice(1)));
    }
    return loc;
  }
  if (isAbsolute(loc)) {
    return tryRealpath(loc);
  }
  return loc;
}

/** Open the worker thread's V8 precise coverage session once, keeping it alive across tasks (DECISIONS 66 item 2). */
export async function openSession(): Promise<void> {
  if (activeSession() !== null) {
    return;
  }
  const session = new Session();
  const rState = recorderState();
  const wState = getWorkerState();
  if (rState !== null) {
    rState.session = session;
  } else {
    wState.session = session;
  }
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', {
    callCount: process.env[ENV.coverage] === 'count',
    detailed: false,
  });
}

/** Install fallback hooks if needed, capture the hashed worker environment, and ensure coverage is active. */
export async function startCoverage(): Promise<void> {
  const wState = getWorkerState();
  if (wState.started) {
    return;
  }
  wState.started = true;
  // Without the preload the hooks start here, and what the worker did before them left no trace.
  const rState = installHooks({ role: 'worker', allowedChild: workerAllowedChild, late: recorderState() === null });
  rState.trackEnv();
  wState.root = process.env[ENV.root] ?? '';
  const rawTrack = process.env[ENV.track];
  const track = rawTrack ? (JSON.parse(rawTrack) as readonly string[]) : [];
  const preload = process.env[ENV.preload] ?? null;
  wState.environment = hashEnvironment(environment(track, process, preload));
  wState.before = rState.drain();
  await openSession();
}

/**
 * Whether V8's URL of a script is one that code made from a string has: none for `eval` and `new Function`, the
 * default name of `node:vm`, and, for an inline script or handler that jsdom runs, its document's address. Such a
 * script is no file. The read that gave the string is in the record, and so is each module the script loads, with
 * what chose it (DECISIONS 67). An address that names a script file is not a document's.
 */
function isGenerated(url: string): boolean {
  return /^(?:$|evalmachine\.<anonymous>$|about:)/.test(url) || (/^https?:/.test(url) && !/^[^?#]*\.[cm]?[jt]sx?(?:[?#]|$)/.test(url));
}

/** Take V8 coverage since the previous window and drain worker evidence for `onAfterSuiteRun`. */
export async function takeCoverage(): Promise<WindowPayload> {
  const session = activeSession();
  const rState = recorderState();
  if (session === null || rState === null) {
    throw new Error('takeCoverage called before startCoverage');
  }
  const wState = getWorkerState();
  const { root } = wState;
  const { result } = await session.post('Profiler.takePreciseCoverage');
  const scriptSet = new Set<string>();
  for (const { url, functions } of result) {
    if (!isGenerated(url) && functions.some((fn) => fn.ranges.some((range) => range.count > 0))) {
      scriptSet.add(scriptLocation(url, root));
    }
  }
  const scripts = [...scriptSet].sort();
  const captured = rState.drain();
  const before = wState.before;
  wState.before = null;
  return {
    format: WINDOW_FORMAT,
    scripts,
    files: captured.files,
    resolutions: captured.resolutions,
    children: captured.children,
    natives: captured.natives,
    envRead: captured.envRead,
    environment: wState.environment,
    pid: process.pid,
    threadId,
    worker: rState.worker,
    before,
  };
}

/** Leave the coverage session open across tasks on reused workers (DECISIONS 66 item 2). */
export async function stopCoverage(): Promise<void> {
  // Intentionally empty: stopping the session would leave later windows of a reused worker empty.
}
