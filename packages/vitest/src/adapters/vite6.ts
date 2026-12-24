import type { FileEvent, ObservedResolution, TransformedModule } from '@trommel/core';

import {
  collectEnvironmentModules,
  collectRequestedReads,
  collectRuntimeImports,
  finalizeTransformed,
  wrapEnvironmentContainers,
  wrapVitestImports,
  type ModuleRequest,
  type ModuleRunnerAt,
  type RuntimeImports,
} from './vite-env.ts';

export type { ModuleRequest, ModuleRunnerAt, RuntimeImports };

export interface ViteAdapter {
  readonly clearing: boolean;
  wrapServer(
    vite: unknown,
    wrappedContainers: WeakSet<object>,
    onResolve: (resolution: ObservedResolution) => void,
    root: string,
    onRequest?: (request: ModuleRequest) => void,
    onRunner?: (runner: unknown) => void,
  ): void;
  wrapImports(
    owner: unknown,
    vite: unknown,
    wrapped: WeakSet<object>,
    root: string,
    onRequest: (request: ModuleRequest) => void,
  ): void;
  collectRuntimeImports(runners: readonly ModuleRunnerAt[]): RuntimeImports;
  collectTransformed(
    viteServers: readonly { readonly vite: unknown; readonly root: string }[],
    excludeEntry?: string,
    runtimeImports?: RuntimeImports,
  ): { readonly transformed: TransformedModule[]; readonly excluded: ReadonlySet<string> };
  collectRequestedReads(
    requests: readonly ModuleRequest[],
    rawFs: typeof import('node:fs'),
    runtimeImports?: RuntimeImports,
  ): FileEvent[];
}

/** Vite 6 adapter (Vitest 3.0): wraps `environments.*.pluginContainer.resolveId` and reads `environments.*.moduleGraph`. */
export const vite6Adapter: ViteAdapter = {
  clearing: true,
  wrapServer(vite, wrappedContainers, onResolve, root, onRequest, onRunner) {
    wrapEnvironmentContainers(vite, wrappedContainers, onResolve, root, onRequest, onRunner);
  },
  wrapImports: wrapVitestImports,
  collectRuntimeImports,
  collectTransformed(viteServers, excludeEntry, runtimeImports) {
    const seenGraphs = new WeakSet<object>();
    const byFile = new Map<string, Set<string>>();
    for (const entry of viteServers) {
      collectEnvironmentModules(entry.vite, seenGraphs, entry.root, byFile);
    }
    return finalizeTransformed(byFile, excludeEntry, runtimeImports);
  },
  collectRequestedReads(requests, rawFs, runtimeImports) {
    return collectRequestedReads(requests, rawFs, runtimeImports);
  },
};
