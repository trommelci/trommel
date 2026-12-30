// `trommel record -- <command>` runs Vitest under Trommel's preload and coverage provider and turns
// the recorded evidence into a deterministic `trommel-records-1` file and `.report.json`.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildRecords,
  canonicalJson,
  encodeRecords,
  isLexed,
  isStylesheet,
  readBlobs,
  recordContext,
  repoRoot,
  toRepoPath,
  type ObjectFormat,
  type RunEvidence,
  type Window,
} from '@trommel/core';

import { UsageError, type Command } from './args.ts';
import { configOf, snapshotAt, writeAtomically, type Io, type Snapshot } from './cli.ts';
import { CONFIG_FILE, discoverTests, parseConfig, rulesOf, type TrommelConfig } from './config.ts';

const EVIDENCE_FORMAT = 'trommel-evidence-1';
const WINDOW_FORMAT = 'trommel-window-1';
const REFUSED_SUBCOMMANDS: ReadonlySet<string> = new Set(['watch', 'dev', 'bench', 'init', 'list']);
const SUBCOMMANDS: ReadonlySet<string> = new Set([...REFUSED_SUBCOMMANDS, 'run', 'related']);

/** Flags injected after `vitest [run|related]` so Vitest uses Trommel's coverage provider. */
export function coverageFlags(provider: string): readonly string[] {
  return [
    '--coverage.enabled=true',
    '--coverage.provider=custom',
    `--coverage.customProviderModule=${provider}`,
    '--coverage.reportOnFailure=true',
  ];
}

function isVitestArg(arg: string): boolean {
  const base = arg.replaceAll('\\', '/').split('/').pop() ?? '';
  const stem = base.replace(/\.(?:cmd|ps1|mjs|js)$/i, '');
  return stem === 'vitest';
}

/** Rewrite a command so Vitest runs once under Trommel's custom coverage provider. */
export function prepareCommand(argv: readonly string[], provider: string): readonly string[] {
  for (const arg of argv) {
    if (arg.startsWith('--coverage')) {
      throw new UsageError(`trommel record cannot run a command that sets ${arg}`);
    }
  }
  const idx = argv.findIndex(isVitestArg);
  if (idx === -1) {
    throw new UsageError('trommel record needs a vitest command, such as: trommel record -- npx vitest run');
  }
  const after = argv[idx + 1];
  if (after !== undefined && REFUSED_SUBCOMMANDS.has(after)) {
    throw new UsageError(`trommel record cannot run "vitest ${after}"; use "vitest run" or "vitest related"`);
  }
  // Vitest takes its subcommand after options too, but only Vitest knows which options take a value.
  const end = argv.indexOf('--', idx + 1);
  const late = after?.startsWith('-') === true ? argv.slice(idx + 2, end === -1 ? undefined : end).find((arg) => SUBCOMMANDS.has(arg)) : undefined;
  if (late !== undefined) {
    throw new UsageError(`trommel record needs "${late}" right after "vitest", before the options: vitest ${late} ${after!} ...`);
  }
  const flags = coverageFlags(provider);
  if (after === 'run' || after === 'related') {
    return [...argv.slice(0, idx + 2), ...flags, ...argv.slice(idx + 2)];
  }
  return [...argv.slice(0, idx + 1), 'run', ...flags, ...argv.slice(idx + 1)];
}

function getEnvCaseInsensitive(env: Readonly<Record<string, string | undefined>>, target: string): string | undefined {
  const upper = target.toUpperCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toUpperCase() === upper) {
      return v;
    }
  }
  return undefined;
}

function deleteEnvCaseInsensitive(env: Record<string, string>, target: string): void {
  const upper = target.toUpperCase();
  for (const k of Object.keys(env)) {
    if (k.toUpperCase() === upper) {
      Reflect.deleteProperty(env, k);
    }
  }
}

/** Build the child environment with `--import=<preloadUrl>` first in `NODE_OPTIONS` and recorder vars set. */
export function recordEnv(
  base: Readonly<Record<string, string | undefined>>,
  o: { readonly preloadUrl: string; readonly dir: string; readonly root: string; readonly track: readonly string[] },
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) {
    if (v !== undefined) {
      env[k] = v;
    }
  }
  const prevNodeOptions = getEnvCaseInsensitive(env, 'NODE_OPTIONS');
  deleteEnvCaseInsensitive(env, 'NODE_OPTIONS');
  const importFlag = `--import=${o.preloadUrl}`;
  env['NODE_OPTIONS'] =
    prevNodeOptions !== undefined && prevNodeOptions.trim() !== '' ? `${importFlag} ${prevNodeOptions}` : importFlag;

  env['TROMMEL_RECORD_DIR'] = o.dir;
  env['TROMMEL_RECORD_ROOT'] = o.root;
  env['TROMMEL_RECORD_TRACK'] = JSON.stringify(o.track);
  env['TROMMEL_RECORD_PRELOAD'] = o.preloadUrl;
  return env;
}

function isRegularFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function resolveCmdShim(program: string, env: Readonly<Record<string, string | undefined>>, cwd: string): string | null {
  const pathExtRaw = getEnvCaseInsensitive(env, 'PATHEXT') ?? '.COM;.EXE;.BAT;.CMD';
  const exts = pathExtRaw.split(';').filter(Boolean);
  const checkExtensions = (basePath: string): string | null => {
    const ext = extname(basePath).toLowerCase();
    if (ext !== '') {
      if (!isRegularFile(basePath)) {
        return null;
      }
      return ext === '.cmd' || ext === '.bat' ? basePath : null;
    }
    for (const candidateExt of exts) {
      const candidate = `${basePath}${candidateExt}`;
      if (isRegularFile(candidate)) {
        const lower = candidateExt.toLowerCase();
        return lower === '.cmd' || lower === '.bat' ? candidate : null;
      }
    }
    return null;
  };

  if (program.includes('/') || program.includes('\\')) {
    return checkExtensions(resolve(cwd, program));
  }

  const rawPath = getEnvCaseInsensitive(env, 'PATH') ?? '';
  const dirs = [cwd, ...rawPath.split(';').map((s) => s.replace(/^"(.*)"$/, '$1')).filter(Boolean)];
  for (const dir of dirs) {
    const candidate = join(dir, program);
    if (extname(program) !== '') {
      if (isRegularFile(candidate)) {
        const lower = extname(candidate).toLowerCase();
        return lower === '.cmd' || lower === '.bat' ? candidate : null;
      }
      continue;
    }
    for (const candidateExt of exts) {
      const full = `${candidate}${candidateExt}`;
      if (isRegularFile(full)) {
        const lower = candidateExt.toLowerCase();
        return lower === '.cmd' || lower === '.bat' ? full : null;
      }
    }
  }
  return null;
}

function escapeCmdExe(program: string): string {
  return program.replace(/([()%!^"<>&| ])/g, '^$1');
}

function quoteCmdArg(arg: string): string {
  let quoted = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  quoted = `"${quoted}"`;
  // Escape cmd.exe metacharacters twice because `.cmd` shims (`%*`) trigger a second cmd parse.
  return quoted.replace(/([()%!^"<>&|])/g, '^$1').replace(/([()%!^"<>&|])/g, '^$1');
}

/** Run `argv` directly, or via `cmd.exe /d /s /c` with cross-spawn quoting when resolving a Windows `.cmd`/`.bat`. */
export function spawnCommand(
  argv: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly stdio?: 'inherit' | readonly ('ignore' | 'pipe' | 'inherit')[];
  },
): { readonly status: number; readonly stdout?: string } {
  const [program, ...args] = argv;
  if (program === undefined) {
    throw new Error('empty command');
  }
  const stdio: 'inherit' | ('ignore' | 'pipe' | 'inherit')[] =
    options.stdio === undefined ? 'inherit' : typeof options.stdio === 'string' ? options.stdio : [...options.stdio];
  const shim = process.platform === 'win32' ? resolveCmdShim(program, options.env, options.cwd) : null;
  if (shim !== null) {
    const line = `"${escapeCmdExe(shim)}${args.length === 0 ? '' : ` ${args.map(quoteCmdArg).join(' ')}`}"`;
    const res = spawnSync('cmd.exe', ['/d', '/s', '/c', line], {
      cwd: options.cwd,
      env: options.env,
      stdio,
      encoding: 'utf8',
      windowsVerbatimArguments: true,
    });
    if (res.error !== undefined) {
      throw res.error;
    }
    return { status: res.status ?? 1, ...(typeof res.stdout === 'string' ? { stdout: res.stdout } : {}) };
  }
  const res = spawnSync(program, args, { cwd: options.cwd, env: options.env, stdio, encoding: 'utf8' });
  if (res.error !== undefined) {
    throw res.error;
  }
  return { status: res.status ?? 1, ...(typeof res.stdout === 'string' ? { stdout: res.stdout } : {}) };
}

/** Read `run.json` and `windows.ndjson` from `dir` into a `RunEvidence` object. */
export function readEvidence(dir: string): RunEvidence {
  let runRaw: string;
  try {
    runRaw = readFileSync(join(dir, 'run.json'), 'utf8');
  } catch (error) {
    throw new Error(`no evidence: ${(error as Error).message}`, { cause: error });
  }
  let parsedRun: unknown;
  try {
    parsedRun = JSON.parse(runRaw);
  } catch (error) {
    throw new Error(`no evidence: invalid run.json: ${(error as Error).message}`, { cause: error });
  }
  const runObj = typeof parsedRun === 'object' && parsedRun !== null ? (parsedRun as Record<string, unknown>) : null;
  if (runObj?.['format'] !== EVIDENCE_FORMAT) {
    throw new Error('no evidence: invalid run.json format');
  }

  let windowsText = '';
  try {
    windowsText = readFileSync(join(dir, 'windows.ndjson'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error(`no evidence: ${(error as Error).message}`, { cause: error });
    }
  }
  const windows: Window[] = [];
  for (const line of windowsText.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    const parsedWindow = JSON.parse(line) as Record<string, unknown>;
    if (parsedWindow['format'] !== WINDOW_FORMAT) {
      throw new Error('no evidence: invalid window format');
    }
    windows.push({
      project: parsedWindow['project'] as Window['project'],
      testFiles: parsedWindow['testFiles'] as Window['testFiles'],
      scripts: parsedWindow['scripts'] as Window['scripts'],
      files: parsedWindow['files'] as Window['files'],
      resolutions: parsedWindow['resolutions'] as Window['resolutions'],
      children: parsedWindow['children'] as Window['children'],
      natives: parsedWindow['natives'] as Window['natives'],
      envRead: parsedWindow['envRead'] as Window['envRead'],
      environment: parsedWindow['environment'] as Window['environment'],
      pid: parsedWindow['pid'] as Window['pid'],
      threadId: parsedWindow['threadId'] as Window['threadId'],
      worker: parsedWindow['worker'] as Window['worker'],
    });
  }

  return {
    root: runObj['root'] as RunEvidence['root'],
    startedAt: runObj['startedAt'] as RunEvidence['startedAt'],
    runner: runObj['runner'] as RunEvidence['runner'],
    preload: runObj['preload'] as RunEvidence['preload'],
    clearing: runObj['clearing'] as RunEvidence['clearing'],
    rootOptions: runObj['rootOptions'] as RunEvidence['rootOptions'],
    projects: runObj['projects'] as RunEvidence['projects'],
    files: runObj['files'] as RunEvidence['files'],
    resolutions: runObj['resolutions'] as RunEvidence['resolutions'],
    transformed: runObj['transformed'] as RunEvidence['transformed'],
    children: runObj['children'] as RunEvidence['children'],
    natives: runObj['natives'] as RunEvidence['natives'],
    recorderEntries: runObj['recorderEntries'] as RunEvidence['recorderEntries'],
    windows,
    outcomes: runObj['outcomes'] as RunEvidence['outcomes'],
    bookkeeping: runObj['bookkeeping'] as RunEvidence['bookkeeping'],
  };
}

function sha256Bytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function gitBlobId(objectFormat: ObjectFormat, bytes: Uint8Array): string {
  return createHash(objectFormat).update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex');
}

function entryKind(absPath: string): 'file' | 'symlink' | 'dir' | 'missing' {
  try {
    const st = lstatSync(absPath);
    if (st.isSymbolicLink()) return 'symlink';
    if (st.isFile()) return 'file';
    if (st.isDirectory()) return 'dir';
    return 'missing';
  } catch {
    return 'missing';
  }
}

function symlinkBlobId(absPath: string, objectFormat: ObjectFormat): string {
  const target = readlinkSync(absPath, 'buffer');
  return gitBlobId(objectFormat, target);
}

function firstSymlinkPrefix(root: string, rel: string): string | null {
  const parts = rel.replaceAll('\\', '/').split('/');
  let cur = '';
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]!;
    if (part === '') {
      continue;
    }
    cur = cur === '' ? part : `${cur}/${part}`;
    try {
      if (lstatSync(join(root, cur)).isSymbolicLink()) {
        return cur;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function realpathWithMissing(absPath: string): string {
  try {
    return realpathSync.native(absPath);
  } catch {
    const tail: string[] = [];
    let cur = absPath;
    for (;;) {
      const parent = dirname(cur);
      if (parent === cur) {
        return absPath;
      }
      tail.unshift(basename(cur));
      cur = parent;
      try {
        return join(realpathSync.native(cur), ...tail);
      } catch {
        // continue walking up
      }
    }
  }
}

function realRepoPath(realRoot: string, rawRoot: string, rel: string): string | null {
  const real = realpathWithMissing(join(rawRoot, rel));
  const mapped = toRepoPath(realRoot, real);
  if (mapped === null || mapped === '' || firstSymlinkPrefix(realRoot, mapped) !== null) {
    return null;
  }
  return mapped;
}

function readGitlinks(root: string): ReadonlySet<string> {
  const res = spawnSync('git', ['ls-files', '-z', '-s'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: Infinity,
  });
  if (res.error !== undefined) {
    throw res.error;
  }
  if (res.status !== 0) {
    throw new Error(`git ls-files failed: ${res.stderr.trim()}`);
  }
  const gitlinks = new Set<string>();
  for (const entry of res.stdout.split('\0')) {
    if (!entry.startsWith('160000 ')) {
      continue;
    }
    const tab = entry.indexOf('\t');
    if (tab !== -1) {
      gitlinks.add(entry.slice(tab + 1));
    }
  }
  return gitlinks;
}

function hasGitlinkPrefix(gitlinks: ReadonlySet<string>, rel: string): boolean {
  if (gitlinks.size === 0) {
    return false;
  }
  const clean = rel.replaceAll('\\', '/').replace(/\/+$/, '');
  let slash = clean.indexOf('/');
  while (slash !== -1) {
    if (gitlinks.has(clean.slice(0, slash))) {
      return true;
    }
    slash = clean.indexOf('/', slash + 1);
  }
  return false;
}

function ignoreQueriesFor(
  realRoot: string,
  rawRoot: string,
  rel: string,
  includeBareDir: boolean,
  gitlinks: ReadonlySet<string>,
): readonly string[] {
  // Never give git check-ignore a path strictly below a gitlink (fatal exit 128 on every OS).
  if (hasGitlinkPrefix(gitlinks, rel)) {
    return [];
  }
  const sym = firstSymlinkPrefix(rawRoot, rel);
  if (sym === null) {
    const isDir = entryKind(join(rawRoot, rel)) === 'dir';
    return isDir ? (includeBareDir ? [rel, `${rel}/`] : [`${rel}/`]) : [rel];
  }
  // Never pass a path below a symlink to git check-ignore (fatal on Linux); query the symlink
  // entry itself (without trailing `/`) and, when inside the root, the resolved realpath.
  const out: string[] = [sym];
  const realRel = realRepoPath(realRoot, rawRoot, rel);
  if (realRel !== null && !hasGitlinkPrefix(gitlinks, realRel)) {
    const isDir = entryKind(join(realRoot, realRel)) === 'dir';
    if (isDir) {
      if (includeBareDir) {
        out.push(realRel);
      }
      out.push(`${realRel}/`);
    } else {
      out.push(realRel);
    }
  }
  return out;
}

/**
 * Batch git working-tree blob oid and `.gitignore` lookups over `paths`, with one-off `spawnSync`
 * fallbacks for uncached paths.
 */
export function worktreeLookups(
  root: string,
  objectFormat: ObjectFormat,
  paths: readonly string[],
): { worktreeOid(path: string): string | null; ignored(path: string): boolean } {
  const realRoot = realpathWithMissing(root);
  const uniquePaths = [...new Set(paths.filter((p) => p !== ''))];
  const oidMap = new Map<string, string | null>();
  const ignoredMap = new Map<string, boolean>();
  let cachedGitlinks: ReadonlySet<string> | null = null;
  const gitlinks = (): ReadonlySet<string> => {
    cachedGitlinks ??= readGitlinks(realRoot);
    return cachedGitlinks;
  };

  const regularFiles: string[] = [];

  for (const rel of uniquePaths) {
    const abs = join(root, rel);
    const kind = entryKind(abs);
    if (kind === 'file') {
      regularFiles.push(rel);
    } else if (kind === 'symlink') {
      oidMap.set(rel, symlinkBlobId(abs, objectFormat));
    } else {
      oidMap.set(rel, null);
    }
  }

  if (regularFiles.length > 0) {
    const res = spawnSync('git', ['hash-object', '--stdin-paths'], {
      cwd: root,
      input: `${regularFiles.join('\n')}\n`,
      encoding: 'utf8',
      maxBuffer: Infinity,
    });
    if (res.error !== undefined) {
      throw res.error;
    }
    if (res.status !== 0) {
      throw new Error(`git hash-object failed: ${res.stderr.trim()}`);
    }
    const oids = res.stdout.trimEnd().split('\n');
    if (oids.length !== regularFiles.length) {
      throw new Error(`git hash-object returned ${oids.length} ids for ${regularFiles.length} files`);
    }
    regularFiles.forEach((rel, i) => {
      oidMap.set(rel, oids[i]!.trim());
    });
  }

  if (uniquePaths.length > 0) {
    const links = gitlinks();
    const targetsByRel = new Map<string, readonly string[]>();
    const querySet = new Set<string>();
    for (const rel of uniquePaths) {
      const queries = ignoreQueriesFor(realRoot, root, rel, true, links);
      targetsByRel.set(rel, queries);
      for (const q of queries) {
        querySet.add(q);
      }
    }
    const queries = [...querySet];
    const ignoredSet = new Set<string>();
    if (queries.length > 0) {
      const res = spawnSync('git', ['check-ignore', '--stdin', '-z'], {
        cwd: realRoot,
        input: `${queries.join('\0')}\0`,
        encoding: 'utf8',
        maxBuffer: Infinity,
      });
      if (res.error !== undefined) {
        throw res.error;
      }
      if (res.status !== 0 && res.status !== 1) {
        throw new Error(`git check-ignore failed: ${res.stderr.trim()}`);
      }
      for (const entry of res.stdout.split('\0')) {
        if (entry !== '') {
          ignoredSet.add(entry.replace(/\/$/, ''));
        }
      }
    }
    for (const rel of uniquePaths) {
      const targets = targetsByRel.get(rel)!;
      ignoredMap.set(rel, targets.some((q) => ignoredSet.has(q.replace(/\/$/, ''))));
    }
  }

  return {
    worktreeOid(rel: string): string | null {
      if (rel === '') {
        return null;
      }
      if (oidMap.has(rel)) {
        return oidMap.get(rel)!;
      }
      const abs = join(root, rel);
      const kind = entryKind(abs);
      let result: string | null;
      if (kind === 'symlink') {
        result = symlinkBlobId(abs, objectFormat);
      } else if (kind === 'file') {
        const res = spawnSync('git', ['hash-object', '--', rel], { cwd: root, encoding: 'utf8' });
        if (res.error !== undefined) {
          throw res.error;
        }
        if (res.status !== 0) {
          throw new Error(`git hash-object failed for ${rel}: ${res.stderr.trim()}`);
        }
        result = res.stdout.trim();
      } else {
        result = null;
      }
      oidMap.set(rel, result);
      return result;
    },

    ignored(rel: string): boolean {
      if (rel === '') {
        return false;
      }
      if (ignoredMap.has(rel)) {
        return ignoredMap.get(rel)!;
      }
      const queries = ignoreQueriesFor(realRoot, root, rel, false, gitlinks());
      let result = false;
      for (const query of queries) {
        const res = spawnSync('git', ['check-ignore', '-q', '--', query], { cwd: realRoot, encoding: 'utf8' });
        if (res.error !== undefined) {
          throw res.error;
        }
        if (res.status !== 0 && res.status !== 1) {
          throw new Error(`git check-ignore failed for ${rel}: ${res.stderr.trim()}`);
        }
        if (res.status === 0) {
          result = true;
          break;
        }
      }
      ignoredMap.set(rel, result);
      return result;
    },
  };
}

function collectEvidencePaths(root: string, evidence: RunEvidence, extraPaths: readonly string[]): string[] {
  const paths = new Set<string>(extraPaths);
  const addLoc = (loc: string | null | undefined): void => {
    if (loc === null || loc === undefined || loc === '') {
      return;
    }
    const repoPath = toRepoPath(root, loc);
    if (repoPath !== null && repoPath !== '') {
      paths.add(repoPath);
    }
  };
  const addFiles = (events: RunEvidence['files']): void => {
    for (const ev of events) {
      addLoc(ev.path);
      addLoc(ev.real);
      if (ev.op === 'list' && ev.names !== undefined) {
        const rawDir = ev.real ?? ev.path;
        const dirRepo = rawDir === root ? '' : toRepoPath(root, rawDir);
        if (dirRepo !== null) {
          for (const name of ev.names) {
            paths.add(dirRepo === '' ? name : `${dirRepo}/${name}`);
          }
        }
      }
    }
  };

  addFiles(evidence.files);
  for (const res of evidence.resolutions) {
    addLoc(res.importer);
    addLoc(res.target);
  }
  for (const mod of evidence.transformed) {
    addLoc(mod.file);
    for (const dep of mod.deps) {
      addLoc(dep);
    }
  }
  for (const proj of evidence.projects) {
    const rep = proj.reported;
    addLoc(rep.configFile);
    for (const p of rep.configImports) addLoc(p);
    for (const p of rep.setupFiles) addLoc(p);
    for (const p of rep.globalSetup) addLoc(p);
    addLoc(rep.environment);
    addLoc(rep.runner);
  }
  for (const outcome of evidence.outcomes) {
    addLoc(outcome.test);
  }
  for (const win of evidence.windows) {
    for (const t of win.testFiles) addLoc(t);
    for (const s of win.scripts) addLoc(s);
    addFiles(win.files);
    for (const res of win.resolutions) {
      addLoc(res.importer);
      addLoc(res.target);
    }
  }
  return [...paths];
}

function reportPathFor(outPath: string): string {
  return outPath.endsWith('.json') ? `${outPath.slice(0, -'.json'.length)}.report.json` : `${outPath}.report.json`;
}

/** All that `trommel record` knows before it starts the command. */
export interface PreparedRecord {
  readonly snapshot: Snapshot;
  readonly commit: string;
  readonly config: TrommelConfig;
  /** The SHA-256 of the config's text, which the records name, or null without one. */
  readonly configHash: string | null;
  /** Its git blob id, which the map names. */
  readonly configId: string | null;
  /** What to run, and with which environment. */
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  /** Where the recorder leaves its evidence. Whoever prepares a recording removes it. */
  readonly dir: string;
  readonly out: string;
}

/** Everything before the command starts: the commit, the config, the command line and the evidence folder. */
export async function prepareRecord(command: Extract<Command, { name: 'record' }>, io: Io): Promise<PreparedRecord> {
  const root = realpathSync.native(await repoRoot(io.cwd));
  const snapshot = await snapshotAt(root, 'HEAD');
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

  let config: TrommelConfig;
  let configHash: string | null;
  let configId: string | null;
  if (command.config !== null) {
    if (snapshot.config !== null) {
      throw new UsageError(`--config cannot be used when ${CONFIG_FILE} is already in HEAD`);
    }
    const rawBytes = readFileSync(resolve(io.cwd, command.config));
    config = parseConfig(new TextDecoder().decode(rawBytes));
    configHash = sha256Bytes(rawBytes);
    configId = gitBlobId(snapshot.objectFormat, rawBytes);
  } else {
    config = configOf(snapshot);
    configId = snapshot.config?.oid ?? null;
    if (snapshot.config !== null) {
      const cfgBlobs = await readBlobs(root, [snapshot.config.oid]);
      configHash = sha256Bytes(cfgBlobs.get(snapshot.config.oid)!);
    } else {
      configHash = null;
    }
  }

  const providerPath = fileURLToPath(import.meta.resolve('@trommel/vitest/provider'));
  const preloadUrl = import.meta.resolve('@trommel/vitest/preload');
  const argv = prepareCommand(command.command, providerPath);
  const track = config.env?.track ?? [];
  const dir = mkdtempSync(join(tmpdir(), 'trommel-record-'));
  const env = recordEnv(io.env, { preloadUrl, dir, root, track });
  return { snapshot, commit, config, configHash, configId, argv, env, dir, out: command.out };
}

/** From the evidence to the records file and its report. */
export async function finishRecord(prepared: PreparedRecord, evidence: RunEvidence, io: Io): Promise<void> {
  const { snapshot, config, out } = prepared;
  const { root } = snapshot;
  const rules = rulesOf(config);
  const files = snapshot.vfs.files();
  const read = [...files.filter(isLexed), ...files.filter(isStylesheet)];
  const blobs = await readBlobs(root, read.map((path) => snapshot.vfs.oid(path)!));
  const sources = new Map(read.map((path) => [path, blobs.get(snapshot.vfs.oid(path)!)!]));
  const tests = discoverTests(files, config).tests;
  const lookups = worktreeLookups(root, snapshot.objectFormat, collectEvidencePaths(root, evidence, tests));

  const ctx = recordContext({
    objectFormat: snapshot.objectFormat,
    index: snapshot.index,
    vfs: snapshot.vfs,
    sources,
    tests,
    global: rules.global,
    declared: rules.declared,
    config: prepared.configId,
    aliases: rules.aliases,
    root,
    snapshot: { commit: prepared.commit, tree: snapshot.index.rootOid },
    configHash: prepared.configHash,
    bookkeeping: [],
    worktreeOid: (path) => lookups.worktreeOid(path),
    ignored: (path) => lookups.ignored(path),
  });

  const { file, report } = buildRecords(evidence, ctx);
  writeAtomically(resolve(io.cwd, out), encodeRecords(file));
  writeAtomically(resolve(io.cwd, reportPathFor(out)), `${canonicalJson(report)}\n`);

  const flagged = file.records.filter((r) => r.flags.length > 0).length;
  io.stderr(`trommel record: ${file.records.length} records, ${file.unrecorded.length} unrecorded, ${flagged} flagged; ${out}\n`);
}

/** Execute `trommel record [--out <file>] [--config <file>] -- <command…>`. */
export async function record(command: Extract<Command, { name: 'record' }>, io: Io): Promise<number> {
  const prepared = await prepareRecord(command, io);
  try {
    const { status } = spawnCommand(prepared.argv, { cwd: io.cwd, env: prepared.env, stdio: 'inherit' });

    let evidence: RunEvidence;
    try {
      evidence = readEvidence(prepared.dir);
    } catch {
      io.stderr('trommel record: no evidence: the command did not run Vitest with the recorder\n');
      return status === 0 ? 1 : status;
    }

    try {
      await finishRecord(prepared, evidence, io);
      return status;
    } catch (error) {
      io.stderr(`trommel record: ${error instanceof Error ? error.message : String(error)}\n`);
      return 1;
    }
  } finally {
    rmSync(prepared.dir, { recursive: true, force: true });
  }
}
