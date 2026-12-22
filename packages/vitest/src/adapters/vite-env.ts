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
  importersByFile?: Map<string, { readonly nonGraphImporters: boolean; readonly graphImporters: Set<string> }>,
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
      if (importersByFile !== undefined) {
        let impInfo = importersByFile.get(file);
        if (impInfo === undefined) {
          impInfo = { nonGraphImporters: false, graphImporters: new Set<string>() };
          importersByFile.set(file, impInfo);
        }
        const modImporters = mod['importers'];
        const impList: readonly unknown[] | null =
          modImporters instanceof Set ? [...(modImporters as Set<unknown>)] : Array.isArray(modImporters) ? (modImporters as unknown[]) : null;
        if (impList !== null) {
          for (const imp of impList) {
            if (!isRecord(imp)) {
              continue;
            }
            const impRaw =
              typeof imp['file'] === 'string' && imp['file'] !== ''
                ? imp['file']
                : typeof imp['id'] === 'string' && imp['id'] !== ''
                  ? imp['id']
                  : typeof imp['url'] === 'string' && imp['url'] !== ''
                    ? imp['url']
                    : null;
            if (impRaw !== null) {
              const impLoc = scriptLocation(impRaw, root);
              if (impLoc !== file) {
                if (imp['transformResult']) {
                  impInfo.graphImporters.add(impLoc);
                } else {
                  importersByFile.set(file, { nonGraphImporters: true, graphImporters: impInfo.graphImporters });
                  impInfo = importersByFile.get(file)!;
                }
              }
            }
          }
        }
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

export function finalizeTransformed(
  byFile: Map<string, Set<string>>,
  importersByFile?: ReadonlyMap<string, { readonly nonGraphImporters: boolean; readonly graphImporters: ReadonlySet<string> }>,
  excludeEntry?: string,
): { readonly transformed: TransformedModule[]; readonly excluded: ReadonlySet<string> } {
  const excluded = new Set<string>();
  if (excludeEntry !== undefined && byFile.has(excludeEntry) && importersByFile !== undefined) {
    const info = importersByFile.get(excludeEntry);
    const hasRealImporter =
      info !== undefined && (info.nonGraphImporters || [...info.graphImporters].some((imp) => imp !== excludeEntry));
    if (!hasRealImporter) {
      // Every entry except the recorder provider (and modules only imported by the provider) is kept.
      const reachable = new Set<string>();
      const queue: string[] = [];
      for (const file of byFile.keys()) {
        if (file === excludeEntry) {
          continue;
        }
        const fInfo = importersByFile.get(file);
        if (fInfo === undefined || fInfo.nonGraphImporters || fInfo.graphImporters.size === 0) {
          reachable.add(file);
          queue.push(file);
        }
      }
      while (queue.length > 0) {
        const cur = queue.pop()!;
        const deps = byFile.get(cur);
        if (deps === undefined) {
          continue;
        }
        for (const dep of deps) {
          if (byFile.has(dep) && !reachable.has(dep)) {
            reachable.add(dep);
            queue.push(dep);
          }
        }
      }
      for (const file of byFile.keys()) {
        if (!reachable.has(file)) {
          excluded.add(file);
          byFile.delete(file);
        }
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
