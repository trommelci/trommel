import { vite6Adapter, type ModuleRequest, type ViteAdapter } from './vite6.ts';
import { vite8Adapter } from './vite8.ts';

export type { ModuleRequest, ViteAdapter };
export type { ModuleRunnerAt } from './vite6.ts';

const NOOP_ADAPTER: ViteAdapter = {
  clearing: false,
  wrapServer() {
    // unsupported Vite major: no wrapping, clearing stays off (DECISIONS 66 item 1)
  },
  wrapImports() {
    // unsupported Vite major: nothing is wrapped
  },
  collectRuntimeImports() {
    return new Map();
  },
  collectTransformed() {
    return { transformed: [], excluded: new Set<string>() };
  },
  collectRequestedReads() {
    return [];
  },
};

/** Select the Vite server adapter for a Vite version string (DECISIONS 66 item 1). */
export function viteAdapterFor(viteVersion: string | null): ViteAdapter {
  if (viteVersion === null) {
    return NOOP_ADAPTER;
  }
  const match = /^(\d+)/.exec(viteVersion.trim());
  const major = match === null ? NaN : Number(match[1]);
  if (major === 6) {
    return vite6Adapter;
  }
  if (major === 8) {
    return vite8Adapter;
  }
  return NOOP_ADAPTER;
}
