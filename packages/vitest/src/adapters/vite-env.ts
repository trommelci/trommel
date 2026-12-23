import type { ObservedResolution, TransformedModule } from '@trommel/core';

import { scriptLocation } from '../worker.ts';

type ObjectRecord = Record<string, unknown>;

function isRecord(value: unknown): value is ObjectRecord {
  return typeof value === 'object' && value !== null;
}

type ResolveIdFn = (rawId: string, importer?: string, options?: unknown) => Promise<unknown>;

/**
 * Wrap `resolveId` on each environment's `pluginContainer` (never `vite.pluginContainer`, which
 * delegates on Vite 6 and may warn on Vite 8) and log calls that have an importer.
 */
export function wrapEnvironmentContainers(
  vite: unknown,
  wrappedContainers: WeakSet<object>,
  onResolve: (resolution: ObservedResolution) => void,
  root: string,
): void {
  if (!isRecord(vite) || !isRecord(vite['environments'])) {
    return;
  }
  for (const env of Object.values(vite['environments'])) {
    if (!isRecord(env) || !isRecord(env['pluginContainer'])) {
      continue;
    }
    const container = env['pluginContainer'];
    if (wrappedContainers.has(container) || typeof container['resolveId'] !== 'function') {
      continue;
    }
    wrappedContainers.add(container);
    const origResolveId = (container['resolveId'] as ResolveIdFn).bind(container);
    container['resolveId'] = async (rawId: string, importer?: string, options?: unknown): Promise<unknown> => {
      const result = await origResolveId(rawId, importer, options);
      if (typeof importer === 'string' && importer !== '') {
        let target: string | null = null;
        if (typeof result === 'string' && result !== '') {
          target = scriptLocation(result, root);
        } else if (isRecord(result) && typeof result['id'] === 'string' && result['id'] !== '') {
          target = scriptLocation(result['id'], root);
        }
        onResolve({
          importer: scriptLocation(importer, root),
          specifier: rawId,
          target,
          via: 'vite',
        });
      }
      return result;
    };
  }
}

/**
 * Collect transformed modules and their declared/imported dependencies from each environment's
 * `moduleGraph` (reading `transformResult`, `importedModules`, and `_getAddedImports`).
 */
export function collectEnvironmentModules(
  vite: unknown,
  seenGraphs: WeakSet<object>,
  root: string,
  byFile: Map<string, Set<string>>,
): void {
  if (!isRecord(vite) || !isRecord(vite['environments'])) {
    return;
  }
  for (const env of Object.values(vite['environments'])) {
    if (!isRecord(env) || !isRecord(env['moduleGraph'])) {
      continue;
    }
    const mg = env['moduleGraph'];
    if (seenGraphs.has(mg)) {
      continue;
    }
    seenGraphs.add(mg);
    const container = isRecord(env['pluginContainer']) ? env['pluginContainer'] : null;
    const map = isRecord(mg['idToModuleMap'])
      ? (mg['idToModuleMap'] as { entries?: () => Iterable<[unknown, unknown]> })
      : isRecord(mg['urlToModuleMap'])
        ? (mg['urlToModuleMap'] as { entries?: () => Iterable<[unknown, unknown]> })
        : null;
    if (map === null || typeof map.entries !== 'function') {
      continue;
    }
    for (const [, mod] of map.entries()) {
      if (!isRecord(mod) || !mod['transformResult']) {
        continue;
      }
      const rawLoc =
        typeof mod['file'] === 'string' && mod['file'] !== ''
          ? mod['file']
          : typeof mod['id'] === 'string' && mod['id'] !== ''
            ? mod['id']
            : typeof mod['url'] === 'string' && mod['url'] !== ''
              ? mod['url']
              : null;
      if (rawLoc === null) {
        continue;
      }
      const file = scriptLocation(rawLoc, root);
      let deps = byFile.get(file);
      if (deps === undefined) {
        deps = new Set<string>();
        byFile.set(file, deps);
      }
      const imported = mod['importedModules'];
      const depsList: readonly unknown[] | null =
        imported instanceof Set ? [...(imported as Set<unknown>)] : Array.isArray(imported) ? (imported as unknown[]) : null;
      if (depsList !== null) {
        for (const dep of depsList) {
          if (!isRecord(dep)) {
            continue;
          }
          const depRaw =
            typeof dep['file'] === 'string' && dep['file'] !== ''
              ? dep['file']
              : typeof dep['id'] === 'string' && dep['id'] !== ''
                ? dep['id']
                : typeof dep['url'] === 'string' && dep['url'] !== ''
                  ? dep['url']
                  : null;
          if (depRaw !== null) {
            const loc = scriptLocation(depRaw, root);
            if (loc !== file) {
              deps.add(loc);
            }
          }
        }
      }
      if (container !== null && typeof container['_getAddedImports'] === 'function' && typeof mod['id'] === 'string') {
        try {
          const added = (container['_getAddedImports'] as (id: string) => Iterable<string> | null | undefined)(mod['id']);
          if (added != null && typeof added[Symbol.iterator] === 'function') {
            for (const depId of added) {
              if (typeof depId === 'string' && depId !== '') {
                const loc = scriptLocation(depId, root);
                if (loc !== file) {
                  deps.add(loc);
                }
              }
            }
          }
        } catch {
          // ignore internal helper failures
        }
      }
    }
  }
}

function forwardReach(byFile: ReadonlyMap<string, ReadonlySet<string>>, seeds: Iterable<string>): Set<string> {
  const reached = new Set<string>();
  const queue: string[] = [];
  for (const seed of seeds) {
    if (byFile.has(seed) && !reached.has(seed)) {
      reached.add(seed);
      queue.push(seed);
    }
  }
  while (queue.length > 0) {
    const cur = queue.pop()!;
    const deps = byFile.get(cur);
    if (deps === undefined) {
      continue;
    }
    for (const dep of deps) {
      if (byFile.has(dep) && !reached.has(dep)) {
        reached.add(dep);
        queue.push(dep);
      }
    }
  }
  return reached;
}

/**
 * Exclude only what the recorder itself brings: the provider's forward reach minus the forward
 * reach of every transformed module outside it.
 */
export function finalizeTransformed(
  byFile: Map<string, Set<string>>,
  excludeEntry?: string,
): { readonly transformed: TransformedModule[]; readonly excluded: ReadonlySet<string> } {
  const excluded = new Set<string>();
  if (excludeEntry !== undefined && byFile.has(excludeEntry)) {
    const providerReach = forwardReach(byFile, [excludeEntry]);
    const outsideSeeds = [...byFile.keys()].filter((file) => !providerReach.has(file));
    const outsideReach = forwardReach(byFile, outsideSeeds);
    for (const file of providerReach) {
      if (!outsideReach.has(file)) {
        excluded.add(file);
        byFile.delete(file);
      }
    }
  }
  const transformed = [...byFile.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([file, deps]) => ({
      file,
      deps: [...deps].filter((dep) => !excluded.has(dep)).sort(),
    }));
  return { transformed, excluded };
}
