import fs from 'node:fs';
import { isEsbuildService } from './bundlers.ts';
import { recorderState } from './hooks.ts';

const ROLLUP_REPORT_SCRIPT =
  "const r=require('node:process').report;r.excludeNetwork=true;console.log(JSON.stringify(r.getReport().header));";

const EXACT_STARTUP_FLAGS = new Set([
  '-r',
  '--require',
  '--loader',
  '--experimental-loader',
  '--env-file',
  '--env-file-if-exists',
]);

const PREFIX_STARTUP_FLAGS = [
  '--require=',
  '--loader=',
  '--experimental-loader=',
  '--env-file=',
  '--env-file-if-exists=',
] as const;

// How Vitest starts its type checker, the configured command with these arguments: 3 on a
// configuration file it writes itself, 4 and 5 with the build information in Vitest's own folder.
const TYPECHECKER_ARGS = [
  /(?:^| )--noEmit --pretty false -p .*\.vitest-temp\.json(?: |$)/,
  /(?:^| )(?:--noEmit --pretty false|--pretty false --noEmit) --incremental --tsBuildInfoFile .*\/vitest\/dist\/tsconfig\.tmp\.tsbuildinfo(?: |$)/,
];

// How Tinypool, Vitest 3's pool, counts the processor's cores on Linux and on macOS. It does so when it loads,
// in the main process and in each worker.
const CORE_COUNTS = new Set([
  'cat /proc/cpuinfo | grep "physical id" | sort |uniq | wc -l',
  'cat /proc/cpuinfo | grep "core id" | sort | uniq | wc -l',
  'sysctl -n hw.physicalcpu_max',
]);

/** The one child a worker may start: Tinypool's, which reads nothing of the repository (DECISIONS 66 item 7). */
export function workerAllowedChild(file: string, args: readonly string[]): boolean {
  return CORE_COUNTS.has(file) && args.length === 0;
}

/** Vitest's type checker, whose output only decides type-checked files, and those get no record. */
function isTypechecker(args: readonly string[]): boolean {
  // `cmd.exe` gets one quoted string, with `^` before what it would read itself.
  const line = args.join(' ').replace(/[\^"]/g, '').replaceAll('\\', '/');
  return TYPECHECKER_ARGS.some((shape) => shape.test(line));
}

function tryRealpath(target: string): string {
  const realpathFn = recorderState()?.raw.realpathSync.native ?? fs.realpathSync.native;
  try {
    return realpathFn(target);
  } catch {
    return target;
  }
}

function tokenizeOptions(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let inToken = false;
  for (const ch of input) {
    if (quote !== null) {
      current += ch;
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      inToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = '';
        inToken = false;
      }
      continue;
    }
    current += ch;
    inToken = true;
  }
  if (inToken) {
    tokens.push(current);
  }
  return tokens;
}

function unquote(token: string): string {
  if (
    token.length >= 2 &&
    ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'")))
  ) {
    return token.slice(1, -1);
  }
  return token;
}

/** Classify the current Node process as Vitest main, Vitest/tinypool worker, or neither. */
export function processRole(argv1: string | undefined, isMainThread: boolean): 'main' | 'worker' | null {
  if (argv1 === undefined || argv1 === '') {
    return null;
  }
  const normalized = tryRealpath(argv1).replaceAll('\\', '/');
  if (normalized.includes('/node_modules/vitest/')) {
    return normalized.endsWith('/vitest.mjs') && isMainThread ? 'main' : 'worker';
  }
  if (
    normalized.endsWith('/node_modules/tinypool/dist/entry/process.js') ||
    normalized.endsWith('/node_modules/tinypool/dist/entry/worker.js')
  ) {
    return 'worker';
  }
  return null;
}

/** Children the Vitest main process starts internally that do not read repository inputs untracked (DECISIONS 66 items 7 and 20). */
export function mainAllowedChild(file: string, args: readonly string[]): boolean {
  if ((file === 'net use' && args.length === 0) || workerAllowedChild(file, args)) {
    return true;
  }
  if (
    (file === process.execPath || tryRealpath(file) === tryRealpath(process.execPath)) &&
    args.length === 2 &&
    args[0] === '-p' &&
    args[1] === ROLLUP_REPORT_SCRIPT
  ) {
    return true;
  }
  if (isEsbuildService(file, args) || isTypechecker(args)) {
    return true;
  }
  const real = tryRealpath(file).replaceAll('\\', '/');
  return real.includes('/node_modules/vitest/') || real.includes('/node_modules/tinypool/');
}

/** True when any argument preloads code (`-r`, `--require`, `--loader`) or loads an env file before `--import`. */
export function startupFlag(args: readonly string[]): boolean {
  for (const arg of args) {
    if (EXACT_STARTUP_FLAGS.has(arg) || PREFIX_STARTUP_FLAGS.some((prefix) => arg.startsWith(prefix))) {
      return true;
    }
  }
  return false;
}

/** True when no start-up preload or env-file flag ran and no other `--import` precedes `preloadUrl` in `NODE_OPTIONS`. */
export function preloadFirst(
  execArgv: readonly string[],
  nodeOptions: string | undefined,
  preloadUrl: string | null,
): boolean {
  if (startupFlag(execArgv)) {
    return false;
  }
  if (nodeOptions === undefined) {
    return true;
  }
  const tokens = tokenizeOptions(nodeOptions);
  const words = tokens.map(unquote);
  if (startupFlag(words)) {
    return false;
  }
  let seenSelf = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (word === '--import' && i + 1 < words.length) {
      const value = words[++i]!;
      if (preloadUrl !== null && value === preloadUrl) {
        seenSelf = true;
      } else if (!seenSelf) {
        return false;
      }
      continue;
    }
    if (word.startsWith('--import=')) {
      const value = unquote(word.slice('--import='.length));
      if (preloadUrl !== null && value === preloadUrl) {
        seenSelf = true;
      } else if (!seenSelf) {
        return false;
      }
    }
  }
  return true;
}
