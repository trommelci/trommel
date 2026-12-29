import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import type { FileEvent, Outcome } from '@trommel/core';

import type { RecorderState } from '../payload.ts';
import type { PoolSettings } from '../versions.ts';

// Based on this file's own URL, so the static map can place what it names: a `u:` cause here would be in
// every record of a repository that holds the recorder.
const require = createRequire(import.meta.url);

type ObjectRecord = Record<string, unknown>;

function isRecord(value: unknown): value is ObjectRecord {
  return typeof value === 'object' && value !== null;
}

function majorOf(version: string): number {
  const match = /^(\d+)/.exec(version.trim());
  return match === null ? 0 : Number(match[1]);
}

function tryRealpath(rawFs: typeof import('node:fs'), target: string): string {
  try {
    return rawFs.realpathSync.native(target);
  } catch {
    const tail: string[] = [];
    let cur = target;
    for (;;) {
      const parent = dirname(cur);
      if (parent === cur) {
        return target;
      }
      tail.push(cur.slice(parent.length + (parent.endsWith('/') || parent.endsWith('\\') ? 0 : 1)));
      cur = parent;
      try {
        return join(rawFs.realpathSync.native(cur), ...tail.reverse());
      } catch {
        // continue walking up
      }
    }
  }
}

function readPkgVersion(rawFs: typeof import('node:fs'), startPath: string, expectedName: string): string | null {
  try {
    let dir = dirname(tryRealpath(rawFs, startPath));
    for (let i = 0; i < 6; i++) {
      const pkgPath = join(dir, 'package.json');
      try {
        if (rawFs.existsSync(pkgPath)) {
          const pkg = JSON.parse(rawFs.readFileSync(pkgPath, 'utf8')) as { name?: string; version?: string };
          if (pkg.name === expectedName && typeof pkg.version === 'string') {
            return pkg.version;
          }
        }
      } catch {
        // ignore unreadable package.json
      }
      const parent = dirname(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  } catch {
    // ignore
  }
  return null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

function findWorkspaceRoot(rawFs: typeof import('node:fs'), startDir: string): string {
  let cur = resolve(startDir);
  for (;;) {
    if (rawFs.existsSync(join(cur, 'pnpm-workspace.yaml')) || rawFs.existsSync(join(cur, 'lerna.json'))) {
      return cur;
    }
    const parent = dirname(cur);
    if (parent === cur) {
      return resolve(startDir);
    }
    cur = parent;
  }
}

export function vitestVersionOf(ctx: unknown, rawFs: typeof import('node:fs')): string {
  if (isRecord(ctx) && typeof ctx['version'] === 'string' && ctx['version'] !== '') {
    return ctx['version'];
  }
  if (process.argv[1]) {
    const found = readPkgVersion(rawFs, process.argv[1], 'vitest');
    if (found !== null) {
      return found;
    }
  }
  throw new Error('cannot determine Vitest version');
}

export function viteVersionOf(ctx: unknown, projects: readonly unknown[], rawFs: typeof import('node:fs')): string | null {
  for (const project of projects) {
    if (isRecord(project) && isRecord(project['vite']) && typeof project['vite']['version'] === 'string') {
      return project['vite']['version'];
    }
  }
  if (isRecord(ctx) && isRecord(ctx['vite']) && typeof ctx['vite']['version'] === 'string') {
    return ctx['vite']['version'];
  }
  if (process.argv[1]) {
    try {
      const vitestDir = dirname(tryRealpath(rawFs, process.argv[1]));
      const pkgPath = require.resolve('vite/package.json', { paths: [vitestDir] });
      const pkg = JSON.parse(rawFs.readFileSync(pkgPath, 'utf8')) as { version?: unknown };
      if (typeof pkg.version === 'string') {
        return pkg.version;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function projectsOf(ctx: unknown): readonly unknown[] {
  if (!isRecord(ctx)) {
    return [];
  }
  if (Array.isArray(ctx['projects']) && ctx['projects'].length > 0) {
    return ctx['projects'];
  }
  if (typeof ctx['getRootProject'] === 'function') {
    const rootProject = (ctx['getRootProject'] as () => unknown)();
    return rootProject === undefined || rootProject === null ? [] : [rootProject];
  }
  return [];
}

export function projectConfigOf(project: unknown): ObjectRecord {
  return isRecord(project) && isRecord(project['config']) ? project['config'] : {};
}

export function viteConfigOf(project: unknown, ctx?: unknown): ObjectRecord {
  if (isRecord(project)) {
    if (isRecord(project['viteConfig'])) {
      return project['viteConfig'];
    }
    if (isRecord(project['vite']) && isRecord(project['vite']['config'])) {
      return project['vite']['config'];
    }
  }
  if (isRecord(ctx)) {
    if (isRecord(ctx['viteConfig'])) {
      return ctx['viteConfig'];
    }
    if (isRecord(ctx['vite']) && isRecord(ctx['vite']['config'])) {
      return ctx['vite']['config'];
    }
  }
  return {};
}

export function readPoolSettings(rootConfig: ObjectRecord, projectConfig: ObjectRecord): PoolSettings {
  const pool = typeof projectConfig['pool'] === 'string' ? projectConfig['pool'] : 'forks';
  const isolate = typeof projectConfig['isolate'] === 'boolean' ? projectConfig['isolate'] : true;

  const rootPoolOptions = isRecord(rootConfig['poolOptions']) ? rootConfig['poolOptions'] : {};
  const projPoolOptions = isRecord(projectConfig['poolOptions']) ? projectConfig['poolOptions'] : {};
  const rootPoolEntry = isRecord(rootPoolOptions[pool]) ? rootPoolOptions[pool] : {};
  const rootPoolIsolate = typeof rootPoolEntry['isolate'] === 'boolean' ? rootPoolEntry['isolate'] : true;

  let single = false;
  if (pool === 'forks') {
    const projForks = isRecord(projPoolOptions['forks']) ? projPoolOptions['forks'] : {};
    const rootForks = isRecord(rootPoolOptions['forks']) ? rootPoolOptions['forks'] : {};
    single = Boolean(projForks['singleFork']) || Boolean(rootForks['singleFork']);
  } else if (pool === 'threads') {
    const projThreads = isRecord(projPoolOptions['threads']) ? projPoolOptions['threads'] : {};
    const rootThreads = isRecord(rootPoolOptions['threads']) ? rootPoolOptions['threads'] : {};
    single = Boolean(projThreads['singleThread']) || Boolean(rootThreads['singleThread']);
  }

  const matchGlobs =
    (Array.isArray(projectConfig['poolMatchGlobs']) && projectConfig['poolMatchGlobs'].length > 0) ||
    (Array.isArray(rootConfig['poolMatchGlobs']) && rootConfig['poolMatchGlobs'].length > 0);

  return { pool, isolate, rootPoolIsolate, single, matchGlobs };
}

export function collectWorkerExecArgv(ctx: unknown, projects: readonly unknown[]): string[] {
  const out: string[] = [];
  const rootConfig = isRecord(ctx) && isRecord(ctx['config']) ? ctx['config'] : {};
  const configs: ObjectRecord[] = [rootConfig, ...projects.map(projectConfigOf)];
  for (const cfg of configs) {
    out.push(...stringList(cfg['execArgv']));
    const poolOpts = isRecord(cfg['poolOptions']) ? cfg['poolOptions'] : null;
    if (poolOpts !== null) {
      for (const poolCfg of Object.values(poolOpts)) {
        if (isRecord(poolCfg)) {
          out.push(...stringList(poolCfg['execArgv']));
        }
      }
    }
  }
  return out;
}

/**
 * Let Vite load this file of the recorder where it serves tests as a browser's (`jsdom`, `happy-dom`). There it
 * refuses a file outside the folders the project allows, and takes one that is listed here, with its imports.
 */
export function allowInBrowser(vite: unknown, path: string): void {
  const config = isRecord(vite) ? vite['config'] : null;
  const safe = isRecord(config) ? config['safeModulePaths'] : null;
  if (safe instanceof Set) {
    safe.add(path.replaceAll('\\', '/'));
  }
}

/** Mark the listings of a project's search for test files. Vitest keeps what it finds, so it searches once. */
export function markTestSearch(project: unknown, state: RecorderState): void {
  if (!isRecord(project) || typeof project['globTestFiles'] !== 'function') {
    return;
  }
  const search = project['globTestFiles'] as (...args: unknown[]) => unknown;
  Object.defineProperty(project, 'globTestFiles', {
    value: (...args: unknown[]) => state.testSearch(() => Reflect.apply(search, project, args)),
    enumerable: false,
    configurable: true,
    writable: true,
  });
}

/**
 * Turn Vitest's persistent module cache off in `initialize` (S4, DECISIONS 66 item 1). Throws if
 * the cache is enabled for any project and the internal cache-key hook is absent.
 */
export function disableModuleCache(ctx: unknown, vitestVersion: string): void {
  const major = majorOf(vitestVersion);
  if (major <= 3 || !isRecord(ctx)) {
    return;
  }

  const allProjects = new Set<unknown>(projectsOf(ctx));
  if (typeof ctx['getRootProject'] === 'function') {
    const rp = (ctx['getRootProject'] as () => unknown)();
    if (rp != null) {
      allProjects.add(rp);
    }
  }
  const rootCfg = isRecord(ctx['config']) ? ctx['config'] : {};

  if (major === 4) {
    const cacheOn =
      Boolean(isRecord(rootCfg['experimental']) && rootCfg['experimental']['fsModuleCache']) ||
      [...allProjects].some((p) => {
        const cfg = projectConfigOf(p);
        return Boolean(isRecord(cfg['experimental']) && cfg['experimental']['fsModuleCache']);
      });
    const fsCache = isRecord(ctx['_fsCache']) ? ctx['_fsCache'] : null;
    if (fsCache !== null && typeof fsCache['defineCacheKeyGenerator'] === 'function') {
      (fsCache['defineCacheKeyGenerator'] as (cb: () => false) => void)(() => false);
      return;
    }
    if (cacheOn) {
      throw new Error("trommel-vitest-1 cannot turn off Vitest's module cache; set fsModuleCache: false");
    }
    return;
  }

  // Vitest 5+
  const cacheOn =
    Boolean(rootCfg['fsModuleCache']) ||
    [...allProjects].some((p) => Boolean(projectConfigOf(p)['fsModuleCache']));
  const cache = isRecord(ctx['cache']) ? ctx['cache'] : null;
  const modules = cache !== null && isRecord(cache['_modules']) ? cache['_modules'] : null;
  if (modules !== null && typeof modules['defineCacheKeyGenerator'] === 'function') {
    const defineGen = modules['defineCacheKeyGenerator'] as (cfg: ObjectRecord, cb: () => false) => void;
    for (const proj of allProjects) {
      defineGen.call(modules, projectConfigOf(proj), () => false);
    }
    if (allProjects.size === 0) {
      defineGen.call(modules, rootCfg, () => false);
    }
    return;
  }
  if (cacheOn) {
    throw new Error("trommel-vitest-1 cannot turn off Vitest's module cache; set fsModuleCache: false");
  }
}

export function collectOutcomes(ctx: unknown, rawFs: typeof import('node:fs')): Outcome[] {
  if (!isRecord(ctx) || !isRecord(ctx['state']) || typeof ctx['state']['getFiles'] !== 'function') {
    return [];
  }
  const files = (ctx['state']['getFiles'] as () => unknown[])();
  const out: Outcome[] = [];
  for (const file of files) {
    if (!isRecord(file) || typeof file['filepath'] !== 'string') {
      continue;
    }
    const project = typeof file['projectName'] === 'string' ? file['projectName'] : '';
    const resultState = isRecord(file['result']) ? file['result']['state'] : undefined;
    const mode = file['mode'];
    let state: Outcome['state'];
    if (resultState === 'fail') {
      state = 'fail';
    } else if (resultState === 'pass') {
      state = 'pass';
    } else if (resultState === 'skip' || mode === 'skip' || mode === 'todo') {
      state = 'skip';
    } else {
      state = 'fail';
    }
    // Vitest 5 names the pool; 3 and 4 mark the task.
    const typecheck = file['pool'] === 'typescript' || (isRecord(file['meta']) && file['meta']['typecheck'] === true);
    out.push({
      project,
      test: tryRealpath(rawFs, file['filepath']),
      state,
      ...(typecheck ? { typecheck } : {}),
    });
  }
  return out;
}

function viteTempDirPrefix(location: string): string | null {
  const normalized = location.replaceAll('\\', '/');
  const marker = '/node_modules/.vite-temp';
  const idx = normalized.indexOf(marker);
  if (idx < 0) {
    return null;
  }
  const end = idx + marker.length;
  if (end < normalized.length && normalized[end] !== '/') {
    return null;
  }
  return location.slice(0, end);
}

/** Collect absolute bookkeeping prefixes: results cache, Vite cacheDir, .vite-temp, and module cache directories. */
export function collectBookkeeping(
  ctx: unknown,
  vitestVersion: string,
  mainFiles: readonly FileEvent[],
  rawFs: typeof import('node:fs'),
): string[] {
  const prefixes = new Set<string>();
  const add = (loc: unknown): void => {
    if (typeof loc === 'string' && loc !== '') {
      prefixes.add(tryRealpath(rawFs, loc));
    }
  };

  const addResultsPath = (loc: unknown): void => {
    if (typeof loc !== 'string' || loc === '') {
      return;
    }
    const abs = tryRealpath(rawFs, loc);
    add(abs);
    const cacheDir = abs.endsWith('.json') ? dirname(abs) : abs;
    const parent = dirname(cacheDir);
    if (parent.endsWith('/vitest') || parent.endsWith('\\vitest')) {
      // Vitest stores `<cacheDir>/vitest/<hash>/results.json` and tags `<cacheDir>/vitest/CACHEDIR.TAG`.
      add(parent);
    }
  };

  if (isRecord(ctx)) {
    const cache = isRecord(ctx['cache']) ? ctx['cache'] : null;
    if (cache !== null) {
      const resultsV5 = isRecord(cache['_results']) ? cache['_results'] : null;
      if (resultsV5 !== null) {
        addResultsPath(resultsV5['path']);
      }
      const resultsLegacy = isRecord(cache['results']) ? cache['results'] : null;
      if (resultsLegacy !== null) {
        if (typeof resultsLegacy['getCachePath'] === 'function') {
          addResultsPath((resultsLegacy['getCachePath'] as () => unknown)());
        } else {
          addResultsPath(resultsLegacy['cachePath']);
        }
      }
    }

    const rootViteCfg = viteConfigOf(null, ctx);
    const viteRoot = typeof rootViteCfg['root'] === 'string' ? rootViteCfg['root'] : process.cwd();
    add(typeof rootViteCfg['cacheDir'] === 'string' && rootViteCfg['cacheDir'] !== '' ? rootViteCfg['cacheDir'] : join(viteRoot, 'node_modules', '.vite'));

    const projects = projectsOf(ctx);
    for (const proj of projects) {
      const pViteCfg = viteConfigOf(proj, ctx);
      const pRoot = typeof pViteCfg['root'] === 'string' && pViteCfg['root'] !== '' ? pViteCfg['root'] : viteRoot;
      add(typeof pViteCfg['cacheDir'] === 'string' && pViteCfg['cacheDir'] !== '' ? pViteCfg['cacheDir'] : join(pRoot, 'node_modules', '.vite'));
    }

    const major = majorOf(vitestVersion);
    const wsRoot = findWorkspaceRoot(rawFs, viteRoot);

    if (major >= 5) {
      const modules = cache !== null && isRecord(cache['_modules']) ? cache['_modules'] : null;
      const rootCache =
        modules !== null && typeof modules['rootCache'] === 'string'
          ? modules['rootCache']
          : join(wsRoot, 'node_modules', '.vitest-cache');
      add(rootCache);
      const rootCfg = isRecord(ctx['config']) ? ctx['config'] : {};
      add(rootCfg['fsModuleCachePath']);
      for (const proj of projects) {
        add(projectConfigOf(proj)['fsModuleCachePath']);
      }
    } else if (major === 4) {
      const fsCache = isRecord(ctx['_fsCache']) ? ctx['_fsCache'] : null;
      const rootCache =
        fsCache !== null && typeof fsCache['rootCache'] === 'string'
          ? fsCache['rootCache']
          : join(wsRoot, 'node_modules', '.experimental-vitest-cache');
      add(rootCache);
      const rootCfg = isRecord(ctx['config']) ? ctx['config'] : {};
      if (isRecord(rootCfg['experimental'])) {
        add(rootCfg['experimental']['fsModuleCachePath']);
      }
      for (const proj of projects) {
        const pCfg = projectConfigOf(proj);
        if (isRecord(pCfg['experimental'])) {
          add(pCfg['experimental']['fsModuleCachePath']);
        }
      }
    }
  }

  for (const event of mainFiles) {
    if (event.op !== 'write' && event.op !== 'remove') {
      continue;
    }
    for (const loc of [event.path, event.real]) {
      if (loc === null) {
        continue;
      }
      const prefix = viteTempDirPrefix(loc);
      if (prefix !== null) {
        add(prefix);
      }
    }
  }

  return [...prefixes].sort();
}

export function realpathOrKeep(rawFs: typeof import('node:fs') = fs, target: string): string {
  return tryRealpath(rawFs, target);
}
