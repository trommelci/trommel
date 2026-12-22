import type { ObservedResolution, TransformedModule } from '@trommel/core';

import { collectEnvironmentModules, finalizeTransformed, wrapEnvironmentContainers } from './vite-env.ts';

export interface ViteAdapter {
  readonly clearing: boolean;
  wrapServer(
    vite: unknown,
    wrappedContainers: WeakSet<object>,
    onResolve: (resolution: ObservedResolution) => void,
    root: string,
  ): void;
  collectTransformed(
    viteServers: readonly { readonly vite: unknown; readonly root: string }[],
    excludeEntry?: string,
  ): { readonly transformed: TransformedModule[]; readonly excluded: ReadonlySet<string> };
}

/** Vite 6 adapter (Vitest 3.0): wraps `environments.*.pluginContainer.resolveId` and reads `environments.*.moduleGraph`. */
export const vite6Adapter: ViteAdapter = {
  clearing: true,
  wrapServer(vite, wrappedContainers, onResolve, root) {
    wrapEnvironmentContainers(vite, wrappedContainers, onResolve, root);
  },
  collectTransformed(viteServers, excludeEntry) {
    const seenGraphs = new WeakSet<object>();
    const byFile = new Map<string, Set<string>>();
    const importersByFile = new Map<string, { readonly nonGraphImporters: boolean; readonly graphImporters: Set<string> }>();
    for (const entry of viteServers) {
      collectEnvironmentModules(entry.vite, seenGraphs, entry.root, byFile, importersByFile);
    }
    return finalizeTransformed(byFile, importersByFile, excludeEntry);
  },
};
