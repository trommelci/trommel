import type { ViteAdapter } from './vite6.ts';
import {
  collectEnvironmentModules,
  collectRequestedReads,
  finalizeTransformed,
  wrapEnvironmentContainers,
  wrapVitestImports,
} from './vite-env.ts';

/** Vite 8 adapter (Vitest 4.1 / 5.1): wraps `environments.*.pluginContainer.resolveId` and reads `environments.*.moduleGraph`. */
export const vite8Adapter: ViteAdapter = {
  clearing: true,
  wrapServer(vite, wrappedContainers, onResolve, root, onRequest) {
    wrapEnvironmentContainers(vite, wrappedContainers, onResolve, root, onRequest);
  },
  wrapImports: wrapVitestImports,
  collectTransformed(viteServers, excludeEntry) {
    const seenGraphs = new WeakSet<object>();
    const byFile = new Map<string, Set<string>>();
    for (const entry of viteServers) {
      collectEnvironmentModules(entry.vite, seenGraphs, entry.root, byFile);
    }
    return finalizeTransformed(byFile, excludeEntry);
  },
  collectRequestedReads(requests, rawFs) {
    return collectRequestedReads(requests, rawFs);
  },
};
