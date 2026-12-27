import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { threadId, isMainThread } from 'node:worker_threads';

const WORKER_SYM = Symbol.for('trommel.probe.worker');
const COUNTERS_SYM = Symbol.for('trommel.probe.counters');
const PRELOAD_SYM = Symbol.for('trommel.probe.preload');

function getCounters() {
  let c = process[COUNTERS_SYM];
  if (!c) {
    c = { startCount: 0, evalCount: 0, stopCount: 0 };
    process[COUNTERS_SYM] = c;
  }
  return c;
}

function installFallbackRequireProbe() {
  const preload = globalThis[PRELOAD_SYM];
  if (preload) {
    return () => preload.drainRequires();
  }
  const reqLog = [];
  const require = createRequire(import.meta.url);
  const Module = require('node:module');
  const orig = Module._resolveFilename;
  let active = false;
  if (typeof orig === 'function') {
    Module._resolveFilename = function (request, parent, isMain, options) {
      if (active) {
        return orig.call(this, request, parent, isMain, options);
      }
      active = true;
      try {
        const target = orig.call(this, request, parent, isMain, options);
        reqLog.push({ importer: parent?.filename ?? null, specifier: request, target, error: null });
        return target;
      } catch (err) {
        reqLog.push({
          importer: parent?.filename ?? null,
          specifier: request,
          target: null,
          error: err && typeof err === 'object' && 'code' in err ? String(err.code) : String(err),
        });
        throw err;
      } finally {
        active = false;
      }
    };
  }
  return () => reqLog.splice(0, reqLog.length);
}

function readPackageVersion(startPath, expectedName) {
  if (!startPath) {
    return null;
  }
  try {
    let dir = dirname(realpathSync(startPath));
    for (let i = 0; i < 6; i++) {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
        if (pkg.name === expectedName) {
          return pkg.version ?? null;
        }
      } catch {
        // continue walking up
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

function shouldKeepFunctionDetail(url) {
  if (!url) {
    return false;
  }
  return (
    url.includes('shared-mod') ||
    url.includes('/probe/') ||
    url.includes('\\probe\\') ||
    url.includes('/src/') ||
    url.includes('\\src\\')
  );
}

function collectModuleGraph(mg, container, label, seenGraphs) {
  if (!mg || seenGraphs.has(mg)) {
    return null;
  }
  seenGraphs.add(mg);
  const modules = [];
  const map = mg.idToModuleMap ?? mg.urlToModuleMap;
  if (map && typeof map.entries === 'function') {
    for (const [key, mod] of map.entries()) {
      const imported = [];
      if (mod?.importedModules && typeof mod.importedModules[Symbol.iterator] === 'function') {
        for (const dep of mod.importedModules) {
          imported.push({
            id: dep?.id ?? null,
            file: dep?.file ?? null,
            url: dep?.url ?? null,
          });
        }
      }
      let addedImports;
      try {
        if (container && typeof container._getAddedImports === 'function' && mod?.id) {
          const added = container._getAddedImports(mod.id);
          if (added) {
            addedImports = [...added];
          }
        }
      } catch {
        // ignore
      }
      modules.push({
        key: String(key),
        id: mod?.id ?? null,
        url: mod?.url ?? null,
        file: mod?.file ?? null,
        hasTransformResult: Boolean(mod?.transformResult),
        importedModules: imported,
        ...(addedImports ? { addedImports } : {}),
      });
    }
  }
  return { label, moduleCount: modules.length, modules };
}

class ProbeCoverageProvider {
  name = 'trommel-probe';
  _ctx = null;
  _dump = {
    vitestVersion: null,
    viteVersion: null,
    main: null,
    projects: [],
    resolveCalls: [],
    suites: [],
    generateCoverage: null,
  };

  resolveOptions() {
    return this._ctx?.config?.coverage ?? { enabled: true, provider: 'custom' };
  }

  clean() {}

  initialize(ctx) {
    this._ctx = ctx;
    let vitePkgVersion = null;
    try {
      const vitestRoot = process.argv[1] ? dirname(realpathSync(process.argv[1])) : null;
      const reqFromVitest = vitestRoot ? createRequire(join(vitestRoot, 'package.json')) : createRequire(import.meta.url);
      vitePkgVersion = reqFromVitest('vite/package.json').version;
    } catch {
      vitePkgVersion = readPackageVersion(process.argv[1], 'vite');
    }
    const vitestVersion = ctx.version ?? readPackageVersion(process.argv[1], 'vitest');
    this._dump.vitestVersion = vitestVersion;
    this._dump.viteVersion = vitePkgVersion ?? ctx.projects?.[0]?.vite?.version ?? null;
    this._dump.main = {
      pid: process.pid,
      threadId,
      isMainThread,
      argv1: process.argv[1] ?? null,
      preloadRan: Boolean(globalThis[PRELOAD_SYM]),
      time: {
        originPlusNow: performance.timeOrigin + performance.now(),
        dateNow: Date.now(),
      },
    };

    const wrappedContainers = new WeakSet();
    const wrapContainer = (container, projectName, containerLabel) => {
      if (!container || typeof container.resolveId !== 'function' || wrappedContainers.has(container)) {
        return false;
      }
      wrappedContainers.add(container);
      const origResolveId = container.resolveId.bind(container);
      container.resolveId = async (rawId, importer, options) => {
        const res = await origResolveId(rawId, importer, options);
        this._dump.resolveCalls.push({
          project: projectName,
          container: containerLabel,
          rawId,
          importer: importer ?? null,
          options: options ? { ssr: options.ssr, scan: options.scan } : null,
          resolvedId: res?.id ?? null,
          external: res?.external ?? null,
        });
        return res;
      };
      return true;
    };

    for (const project of ctx.projects ?? []) {
      const pName = project.name ?? project.config?.name ?? '';
      const wrappedNames = [];
      const vite = project.vite;

      // Wrap per-environment plugin containers first (Vite 6/8).
      if (vite?.environments && typeof vite.environments === 'object') {
        for (const [envName, env] of Object.entries(vite.environments)) {
          if (env?.pluginContainer && wrapContainer(env.pluginContainer, pName, `vite.environments.${envName}.pluginContainer`)) {
            wrappedNames.push(`vite.environments.${envName}.pluginContainer`);
          }
        }
      }
      // Also inspect project.vite.pluginContainer if present.
      try {
        if (vite && 'pluginContainer' in vite && vite.pluginContainer) {
          if (wrapContainer(vite.pluginContainer, pName, 'vite.pluginContainer')) {
            wrappedNames.push('vite.pluginContainer');
          }
        }
      } catch {
        // ignore
      }

      const viteConfig = vite?.config ?? project.config;
      this._dump.projects.push({
        name: pName,
        pool: project.config?.pool ?? null,
        isolate: project.config?.isolate ?? null,
        poolOptions: project.config?.poolOptions ?? null,
        root: project.config?.root ?? null,
        env: project.config?.env ?? null,
        cacheDir: viteConfig?.cacheDir ?? project.config?.cacheDir ?? null,
        configFile: viteConfig?.configFile ?? null,
        configFileDependencies: viteConfig?.configFileDependencies ?? null,
        wrappedContainers: wrappedNames,
      });
    }
  }

  onAfterSuiteRun(meta) {
    const { coverage, ...rest } = meta;
    this._dump.suites.push({
      meta: rest,
      payload: coverage ?? null,
    });
  }

  onTestFailure() {}

  generateCoverage(reportContext) {
    const files = (this._ctx?.state?.getFiles?.() ?? []).map((f) => ({
      filepath: f.filepath ?? null,
      name: f.name ?? null,
      projectName: f.projectName ?? null,
      mode: f.mode ?? null,
      state: f.result?.state ?? null,
    }));

    const seenGraphs = new WeakSet();
    const moduleGraphs = [];
    for (const project of this._ctx?.projects ?? []) {
      const pName = project.name ?? project.config?.name ?? '';
      const vite = project.vite;
      if (vite?.environments && typeof vite.environments === 'object') {
        for (const [envName, env] of Object.entries(vite.environments)) {
          const collected = collectModuleGraph(
            env?.moduleGraph,
            env?.pluginContainer,
            `${pName}:environments.${envName}`,
            seenGraphs,
          );
          if (collected) {
            moduleGraphs.push(collected);
          }
        }
      }
      try {
        if (vite && 'moduleGraph' in vite && vite.moduleGraph) {
          const collected = collectModuleGraph(
            vite.moduleGraph,
            vite.pluginContainer,
            `${pName}:vite.moduleGraph`,
            seenGraphs,
          );
          if (collected) {
            moduleGraphs.push(collected);
          }
        }
      } catch {
        // ignore
      }
    }

    this._dump.generateCoverage = {
      called: true,
      reportContext: reportContext ?? null,
      time: {
        originPlusNow: performance.timeOrigin + performance.now(),
        dateNow: Date.now(),
      },
      files,
      moduleGraphs,
    };

    const probeOut = process.env.PROBE_OUT;
    if (probeOut) {
      mkdirSync(probeOut, { recursive: true });
      const failSuffix = process.env.PROBE_FAIL === '1' ? '-fail' : '';
      const outPath = join(probeOut, `main-${process.pid}${failSuffix}.json`);
      writeFileSync(outPath, JSON.stringify(this._dump, null, 2));
    }
    return this._dump;
  }

  reportCoverage() {}
}

export default {
  getProvider() {
    return new ProbeCoverageProvider();
  },

  async startCoverage(runtimeOptions) {
    const counters = getCounters();
    counters.startCount++;
    let state = process[WORKER_SYM];
    if (!state) {
      const session = new Session();
      session.connect();
      await session.post('Profiler.enable');
      await session.post('Profiler.startPreciseCoverage', { callCount: false, detailed: false });
      state = {
        session,
        drainRequires: installFallbackRequireProbe(),
        startMeta: {
          pid: process.pid,
          threadId,
          isMainThread,
          argv1: process.argv[1] ?? null,
          preloadRan: Boolean(globalThis[PRELOAD_SYM]),
          startCount: counters.startCount,
          runtimeOptions: runtimeOptions ?? null,
          startEnv: {
            PROBE: process.env.PROBE ?? null,
            PROBE_ENV: process.env.PROBE_ENV ?? null,
          },
          time: {
            originPlusNow: performance.timeOrigin + performance.now(),
            dateNow: Date.now(),
          },
        },
      };
      process[WORKER_SYM] = state;
    }
  },

  async takeCoverage(runtimeOptions) {
    const state = process[WORKER_SYM];
    if (!state) {
      return null;
    }
    const counters = getCounters();
    counters.evalCount++;
    const { result } = await state.session.post('Profiler.takePreciseCoverage');
    const scripts = result.map((script) => {
      const executedFns = [];
      let ran = false;
      const keepFns = shouldKeepFunctionDetail(script.url);
      for (const fn of script.functions) {
        let fnRan = false;
        for (const r of fn.ranges) {
          if (r.count > 0) {
            fnRan = true;
            ran = true;
            break;
          }
        }
        if (keepFns && fnRan) {
          executedFns.push(fn.functionName || '(anon)');
        }
      }
      return {
        url: script.url,
        ran,
        ...(keepFns ? { executedFns } : {}),
      };
    });

    const preload = globalThis[PRELOAD_SYM];
    if (preload && typeof preload.flush === 'function') {
      preload.flush();
    }

    return {
      pid: process.pid,
      threadId,
      isMainThread,
      argv1: process.argv[1] ?? null,
      evalCount: counters.evalCount,
      startCount: counters.startCount,
      stopCount: counters.stopCount,
      preloadRan: Boolean(preload),
      startMeta: state.startMeta,
      takeRuntimeOptions: runtimeOptions ? { hasModuleExecutionInfo: Boolean(runtimeOptions.moduleExecutionInfo) } : null,
      takeEnv: {
        PROBE: process.env.PROBE ?? null,
        PROBE_ENV: process.env.PROBE_ENV ?? null,
      },
      time: {
        originPlusNow: performance.timeOrigin + performance.now(),
        dateNow: Date.now(),
      },
      scripts,
      requires: state.drainRequires(),
    };
  },

  async stopCoverage() {
    const counters = getCounters();
    counters.stopCount++;
    const preload = globalThis[PRELOAD_SYM];
    if (preload && typeof preload.flush === 'function') {
      preload.flush();
    }
    const state = process[WORKER_SYM];
    if (!state) {
      return;
    }
    try {
      await state.session.post('Profiler.stopPreciseCoverage');
    } catch {
      // ignore
    }
    try {
      state.session.disconnect();
    } catch {
      // ignore
    }
    delete process[WORKER_SYM];
  },
};
