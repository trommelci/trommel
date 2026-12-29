import { isAbsolute, resolve } from 'node:path';

import type {
  JsonValue,
  ObservedResolution,
  ProjectEvidence,
  ReportedAlias,
  ReportedConfig,
} from '@trommel/core';
import { normalizeConfigValue } from '@trommel/core/record-config';

import { projectConfigOf, readPoolSettings, realpathOrKeep, viteConfigOf } from './adapters/vitest.ts';
import { normalizePrefix } from './hooks.ts';
import { supportFor } from './versions.ts';

type ObjectRecord = Record<string, unknown>;

function isRecord(value: unknown): value is ObjectRecord {
  return typeof value === 'object' && value !== null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

function resolveMaybeAbsolute(rawFs: typeof import('node:fs'), base: string, value: string): string {
  return realpathOrKeep(rawFs, isAbsolute(value) ? value : resolve(base, value));
}

function readAliases(viteCfg: ObjectRecord, rawFs: typeof import('node:fs')): ReportedAlias[] {
  const resolveObj = isRecord(viteCfg['resolve']) ? viteCfg['resolve'] : null;
  const rawAlias = resolveObj?.['alias'];
  if (!Array.isArray(rawAlias)) {
    return [];
  }
  const out: ReportedAlias[] = [];
  for (const entry of rawAlias) {
    if (!isRecord(entry)) {
      continue;
    }
    const rawFind = entry['find'];
    const find: ReportedAlias['find'] =
      rawFind instanceof RegExp
        ? { regexp: rawFind.source, flags: rawFind.flags }
        : typeof rawFind === 'string'
          ? rawFind
          : typeof rawFind === 'number' || typeof rawFind === 'boolean'
            ? String(rawFind)
            : '';
    const rawRep = entry['replacement'];
    const rawReplacement =
      typeof rawRep === 'string'
        ? rawRep
        : typeof rawRep === 'number' || typeof rawRep === 'boolean'
          ? String(rawRep)
          : '';
    const replacement = isAbsolute(rawReplacement) ? realpathOrKeep(rawFs, rawReplacement) : rawReplacement;
    if (typeof entry['customResolver'] === 'function') {
      out.push({ find, replacement, customResolver: { function: true } });
    } else {
      out.push({ find, replacement });
    }
  }
  return out;
}

function readConditions(viteCfg: ObjectRecord): string[] {
  const resolveObj = isRecord(viteCfg['resolve']) ? viteCfg['resolve'] : null;
  const environments = isRecord(viteCfg['environments']) ? viteCfg['environments'] : null;
  const ssrEnv = environments !== null && isRecord(environments['ssr']) ? environments['ssr'] : null;
  const ssrResolve = ssrEnv !== null && isRecord(ssrEnv['resolve']) ? ssrEnv['resolve'] : null;
  const topSsr = isRecord(viteCfg['ssr']) ? viteCfg['ssr'] : null;
  const topSsrResolve = topSsr !== null && isRecord(topSsr['resolve']) ? topSsr['resolve'] : null;
  const raw = resolveObj?.['conditions'] ?? ssrResolve?.['conditions'] ?? topSsrResolve?.['conditions'];
  return stringArray(raw);
}

/** Vite's `DEFAULT_EXTENSIONS`. The static resolver tries each of them. */
const EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'];

/** The extensions that any environment of the project tries, or null where none is one that Vite does not try by default. */
function readExtensions(viteCfg: ObjectRecord): string[] | null {
  const environments = isRecord(viteCfg['environments']) ? Object.values(viteCfg['environments']) : [];
  const own = [viteCfg, ...environments]
    .map((env) => (isRecord(env) && isRecord(env['resolve']) ? stringArray(env['resolve']['extensions']) : []))
    .filter((list) => list.some((extension) => !EXTENSIONS.includes(extension)));
  return own.length === 0 ? null : [...new Set(own.flat())];
}

function readPlugins(viteCfg: ObjectRecord): string[] {
  if (!Array.isArray(viteCfg['plugins'])) {
    return [];
  }
  const names: string[] = [];
  for (const plugin of viteCfg['plugins']) {
    if (isRecord(plugin) && typeof plugin['name'] === 'string') {
      names.push(plugin['name']);
    }
  }
  return names;
}

function readDeps(projectCfg: ObjectRecord, root: string): JsonValue {
  const deps: Record<string, unknown> = isRecord(projectCfg['deps']) ? { ...projectCfg['deps'] } : {};
  const server = isRecord(projectCfg['server']) ? projectCfg['server'] : null;
  if (server?.['deps'] !== undefined) {
    deps['server'] = server['deps'];
  }
  return normalizeConfigValue(deps, root);
}

/** Drop Vitest 5's circular `resolvedProjects` runtime graph (contains random `webSocketToken` and live Vite server state). */
export function stripRuntimeOptions(config: unknown): unknown {
  if (!isRecord(config) || !('resolvedProjects' in config)) {
    return config;
  }
  const { resolvedProjects: _resolvedProjects, ...rest } = config;
  return rest;
}

/**
 * Vitest 4 and 5 resolve a `globalSetup` file with the project's root folder as importer, which
 * matches no file's imports. The file reaches every record through the reported configuration, so
 * that one pair, and no other with that importer, says nothing.
 */
export function isGlobalSetupResolution(
  resolution: ObservedResolution,
  projects: readonly ProjectEvidence[],
  projectRoots: ReadonlyMap<string, string>,
  rawFs: typeof import('node:fs'),
): boolean {
  if (resolution.target === null) {
    return false;
  }
  const key = (path: string): string => normalizePrefix(realpathOrKeep(rawFs, path));
  const importer = key(resolution.importer);
  const target = key(resolution.target);
  return projects.some((project) => {
    const root = projectRoots.get(project.name);
    return (
      root !== undefined &&
      key(root) === importer &&
      project.reported.globalSetup.some((file) => key(file) === target)
    );
  });
}

/** Extract `ProjectEvidence` (mode, isolation, reported config, normalized options) for one Vitest project. */
export function reportConfig(
  project: unknown,
  root: string,
  rootConfig: unknown,
  vitestVersion: string,
  rawFs: typeof import('node:fs'),
  ctx?: unknown,
): ProjectEvidence {
  const projObj = isRecord(project) ? project : {};
  const pCfg = projectConfigOf(project);
  const rCfg = isRecord(rootConfig) ? rootConfig : {};
  const vCfg = viteConfigOf(project, ctx);

  const name =
    typeof projObj['name'] === 'string'
      ? projObj['name']
      : typeof pCfg['name'] === 'string'
        ? pCfg['name']
        : '';

  const projectRoot = typeof pCfg['root'] === 'string' && pCfg['root'] !== '' ? pCfg['root'] : root;

  const browserEnabled =
    (typeof projObj['isBrowserEnabled'] === 'function' && Boolean((projObj['isBrowserEnabled'] as () => unknown)())) ||
    (isRecord(pCfg['browser']) && Boolean(pCfg['browser']['enabled']));
  const pool = typeof pCfg['pool'] === 'string' ? pCfg['pool'] : 'forks';
  const typecheckCfg = isRecord(pCfg['typecheck']) ? pCfg['typecheck'] : null;
  const isTypecheck =
    pool === 'typescript' ||
    (typecheckCfg !== null && Boolean(typecheckCfg['enabled']) && Boolean(typecheckCfg['only']));
  const mode: ProjectEvidence['mode'] = browserEnabled ? 'browser' : isTypecheck ? 'typecheck' : 'node';

  const poolSettings = readPoolSettings(rCfg, pCfg);
  const isolated = supportFor(vitestVersion).isolates(poolSettings);

  const configFile =
    typeof vCfg['configFile'] === 'string' && vCfg['configFile'] !== ''
      ? realpathOrKeep(rawFs, vCfg['configFile'])
      : null;

  const configImports = [
    ...new Set(
      stringArray(vCfg['configFileDependencies'])
        .map((dep) => resolveMaybeAbsolute(rawFs, projectRoot, dep))
        .filter((dep) => dep !== configFile),
    ),
  ];

  const setupFiles = stringArray(pCfg['setupFiles']).map((file) => resolveMaybeAbsolute(rawFs, projectRoot, file));
  const globalSetup = stringArray(pCfg['globalSetup']).map((file) => resolveMaybeAbsolute(rawFs, projectRoot, file));

  const rawEnv = typeof pCfg['environment'] === 'string' && pCfg['environment'] !== '' ? pCfg['environment'] : 'node';
  // Vitest takes a name with a leading dot for a path from the project's root.
  const environment =
    isAbsolute(rawEnv) || rawEnv.startsWith('.') ? resolveMaybeAbsolute(rawFs, projectRoot, rawEnv) : rawEnv;

  const rawRunner = typeof pCfg['runner'] === 'string' && pCfg['runner'] !== '' ? pCfg['runner'] : null;
  const runner = rawRunner === null ? null : isAbsolute(rawRunner) ? realpathOrKeep(rawFs, rawRunner) : rawRunner;

  const rawPattern = pCfg['testNamePattern'];
  const testNamePattern =
    rawPattern instanceof RegExp
      ? rawPattern.toString()
      : typeof rawPattern === 'string'
        ? rawPattern
        : null;

  const reported: ReportedConfig = {
    configFile,
    configImports,
    setupFiles,
    globalSetup,
    environment,
    runner,
    alias: readAliases(vCfg, rawFs),
    conditions: readConditions(vCfg),
    deps: readDeps(pCfg, root),
    pool,
    isolate: typeof pCfg['isolate'] === 'boolean' ? pCfg['isolate'] : isolated,
    include: stringArray(pCfg['include']),
    exclude: stringArray(pCfg['exclude']),
    testNamePattern,
    plugins: readPlugins(vCfg),
    outside: 0,
  };

  const extensions = readExtensions(vCfg);
  return {
    name,
    mode,
    isolated,
    reported,
    options: normalizeConfigValue(stripRuntimeOptions(pCfg), root),
    ...(extensions === null ? {} : { extensions }),
  };
}
