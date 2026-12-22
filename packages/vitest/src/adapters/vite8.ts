import type { ViteAdapter } from './vite6.ts';
import { collectEnvironmentModules, finalizeTransformed, wrapEnvironmentContainers } from './vite-env.ts';

/** Vite 8 adapter (Vitest 4.1 / 5.1): wraps `environments.*.pluginContainer.resolveId` and reads `environments.*.moduleGraph`. */
export const vite8Adapter: ViteAdapter = {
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
