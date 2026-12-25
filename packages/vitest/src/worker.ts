import fs from 'node:fs';
import type { Debugger, InspectorNotification } from 'node:inspector';
import { Session } from 'node:inspector/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { threadId } from 'node:worker_threads';

import { environment, hashEnvironment } from '@trommel/core/environment';

import { installHooks, recorderState } from './hooks.ts';
import { ENV, WINDOW_FORMAT, type Captured, type WindowPayload } from './payload.ts';

const WORKER_STATE = Symbol.for('trommel.recorder.worker');
const DEVICE_PREFIX = /^(?:\\\\[?.]\\|\/\/[?.]\/)/;
const FS_PREFIX = '/@fs/';
const DRIVE_OR_FILE = /^[a-zA-Z]:[/\\]|^file:/i;

interface WorkerCoverageState {
  started: boolean;
  environment: Readonly<Record<string, string | null>>;
  before: Captured | null;
  session: Session | null;
  ignoredEmptyScriptIds: Set<string>;
  debuggerListener: ((message: InspectorNotification<Debugger.ScriptParsedEventDataType>) => void) | null;
}

function getWorkerState(): WorkerCoverageState {
  const existing = Reflect.get(process, WORKER_STATE) as WorkerCoverageState | undefined;
  if (existing !== undefined) {
    return existing;
  }
  const created: WorkerCoverageState = {
    started: false,
    environment: {},
    before: null,
    session: null,
    ignoredEmptyScriptIds: new Set<string>(),
    debuggerListener: null,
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
    loc = DRIVE_OR_FILE.test(rest) ? rest : `/${rest}`;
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

function isTinypoolWorker(): boolean {
  if (threadId !== 0) {
    return true;
  }
  const argv1 = process.argv[1];
  if (argv1 === undefined || argv1 === '') {
    return false;
  }
  return tryRealpath(argv1).replaceAll('\\', '/').includes('/node_modules/tinypool/dist/entry/');
}

function isTinypoolUrl(rawUrl: string): boolean {
  if (rawUrl.replaceAll('\\', '/').includes('/node_modules/tinypool/')) {
    return true;
  }
  if (rawUrl.startsWith('file:')) {
    try {
      return tryRealpath(fileURLToPath(rawUrl)).replaceAll('\\', '/').includes('/node_modules/tinypool/');
    } catch {
      return false;
    }
  }
  return false;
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
  if (!wState.started && isTinypoolWorker()) {
    const onScriptParsed = (message: InspectorNotification<Debugger.ScriptParsedEventDataType>): void => {
      const { params } = message;
      const top = params.stackTrace?.callFrames[0];
      if (params.url === '' && top?.functionName === 'getImportESM' && isTinypoolUrl(top.url)) {
        wState.ignoredEmptyScriptIds.add(params.scriptId);
      }
    };
    wState.debuggerListener = onScriptParsed;
    session.on('Debugger.scriptParsed', onScriptParsed);
    await session.post('Debugger.enable');
    // No one could resume a worker that paused at a `debugger` statement in a user's preload.
    await session.post('Debugger.setSkipAllPauses', { skip: true });
  }
}

/** Install fallback hooks if needed, capture the hashed worker environment, and ensure coverage is active. */
export async function startCoverage(): Promise<void> {
  const wState = getWorkerState();
  if (wState.started) {
    return;
  }
  wState.started = true;
  const rState = installHooks({ role: 'worker', allowedChild: () => false });
  rState.trackEnv();
  const rawTrack = process.env[ENV.track];
  const track = rawTrack ? (JSON.parse(rawTrack) as readonly string[]) : [];
  const preload = process.env[ENV.preload] ?? null;
  wState.environment = hashEnvironment(environment(track, process, preload));
  wState.before = rState.drain();
  await openSession();
  const session = activeSession();
  if (session !== null && wState.debuggerListener !== null) {
    session.off('Debugger.scriptParsed', wState.debuggerListener);
    wState.debuggerListener = null;
    await session.post('Debugger.disable');
  }
}

/** Take V8 coverage since the previous window and drain worker evidence for `onAfterSuiteRun`. */
export async function takeCoverage(): Promise<WindowPayload> {
  const session = activeSession();
  const rState = recorderState();
  if (session === null || rState === null) {
    throw new Error('takeCoverage called before startCoverage');
  }
  const wState = getWorkerState();
  const root = process.env[ENV.root] ?? '';
  const { result } = await session.post('Profiler.takePreciseCoverage');
  const scriptSet = new Set<string>();
  for (const script of result) {
    if (script.url === '' && wState.ignoredEmptyScriptIds.has(script.scriptId)) {
      continue;
    }
    if (script.functions.some((fn) => fn.ranges.some((range) => range.count > 0))) {
      scriptSet.add(scriptLocation(script.url, root));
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
