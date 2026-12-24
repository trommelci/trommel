import type { FileEvent, ObservedResolution, TransformedModule } from '@trommel/core';

import {
  collectEnvironmentModules,
  collectRequestedReads,
  finalizeTransformed,
  wrapEnvironmentContainers,
  wrapVitestImports,
  type ModuleRequest,
} from './vite-env.ts';

export type { ModuleRequest };

export interface ViteAdapter {
  readonly clearing: boolean;
  wrapServer(
    vite: unknown,
    wrappedContainers: WeakSet<object>,
    onResolve: (resolution: ObservedResolution) => void,
    root: string,
    onRequest?: (request: ModuleRequest) => void,
  ): void;
  wrapImports(
    owner: unknown,
    vite: unknown,
    wrapped: WeakSet<object>,
    root: string,
    onRequest: (request: ModuleRequest) => void,
  ): void;
  collectTransformed(
    viteServers: readonly { readonly vite: unknown; readonly root: string }[],
    excludeEntry?: string,
  ): { readonly transformed: TransformedModule[]; readonly excluded: ReadonlySet<string> };
  collectRequestedReads(requests: readonly ModuleRequest[], rawFs: typeof import('node:fs')): FileEvent[];
}

/** Vite 6 adapter (Vitest 3.0): wraps `environments.*.pluginContainer.resolveId` and reads `environments.*.moduleGraph`. */
export const vite6Adapter: ViteAdapter = {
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
