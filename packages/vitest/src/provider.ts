import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ObservedResolution, ProjectEvidence, RunEvidence } from '@trommel/core';
import { normalizeConfigValue } from '@trommel/core/record-config';

import {
  viteAdapterFor,
  type ModuleRequest,
  type ModuleRunnerAt,
  type ViteAdapter,
} from './adapters/index.ts';
import {
  allowInBrowser,
  collectBookkeeping,
  collectOutcomes,
  collectWorkerExecArgv,
  disableModuleCache,
  markTestSearch,
  projectConfigOf,
  projectsOf,
  realpathOrKeep,
  viteConfigOf,
  viteVersionOf,
  vitestVersionOf,
} from './adapters/vitest.ts';
import { installHooks, normalizePrefix, recorderState, unmarkedReadEvent } from './hooks.ts';
import { ENV, EVIDENCE_FORMAT, RECORDER, WINDOW_FORMAT, type Captured, type WindowPayload } from './payload.ts';
import { isGlobalSetupResolution, reportConfig, stripRuntimeOptions } from './report-config.ts';
import { mainAllowedChild, startupFlag } from './role.ts';
import { supportFor } from './versions.ts';
import { tsconfigReads } from './tsconfigs.ts';
import { startCoverage, stopCoverage, takeCoverage } from './worker.ts';

interface AfterSuiteMeta {
  readonly coverage?: unknown;
  readonly projectName?: string;
  readonly testFiles?: readonly string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The files the command line names for Node to load natively: this module, and the preload. */
function recorderEntries(rawFs: typeof fs): readonly string[] {
  const preload = process.env[ENV.preload];
  return [import.meta.url, ...(preload === undefined ? [] : [preload])].map((url) =>
    realpathOrKeep(rawFs, fileURLToPath(url)),
  );
}

function rootProjectOf(ctx: unknown): unknown {
  if (!isRecord(ctx) || typeof ctx['getRootProject'] !== 'function') {
    return null;
  }
  try {
    return (ctx['getRootProject'] as () => unknown).call(ctx);
  } catch {
    // no root project
    return null;
  }
}

class TrommelProvider {
  readonly name = RECORDER;

  private ctx: unknown = null;
  private recordDir = '';
  private root = '';
  private startedAt = '';
  private vitestVersion = '';
  private preload = false;
  private clearing = false;
  private adapter: ViteAdapter = viteAdapterFor(null);
  private projects: ProjectEvidence[] = [];
  private projectRoots = new Map<string, string>();
  private viteServers: { readonly vite: unknown; readonly root: string }[] = [];
  private viteResolutions: ObservedResolution[] = [];
  private viteRequests: ModuleRequest[] = [];
  private viteRunners: ModuleRunnerAt[] = [];
  private importOwners: { readonly owner: Record<string, unknown>; readonly root: string }[] = [];
  private beforeBuffers: Captured[] = [];
  private rawFs: typeof import('node:fs') = fs;

  resolveOptions(): unknown {
    if (isRecord(this.ctx) && isRecord(this.ctx['config'])) {
      return this.ctx['config']['coverage'];
    }
    return { enabled: true, provider: 'custom' };
  }

  clean(): void {
    // Intentionally empty: recording never removes the user's coverage directory.
  }

  reportCoverage(): void {
    // Intentionally empty: trommel record builds records from run.json and windows.ndjson.
  }

  initialize(ctx: unknown): void {
    const dir = process.env[ENV.dir];
    if (dir === undefined || dir === '') {
      throw new Error('trommel-vitest-1 runs under trommel record');
    }
    this.ctx = ctx;
    this.recordDir = dir;
    this.startedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

    const rootConfig = isRecord(ctx) && isRecord(ctx['config']) ? ctx['config'] : {};
    const envRoot = process.env[ENV.root];
    const rawRoot =
      envRoot !== undefined && envRoot !== ''
        ? envRoot
        : typeof rootConfig['root'] === 'string' && rootConfig['root'] !== ''
          ? rootConfig['root']
          : process.cwd();

    const existing = recorderState();
    const state =
      existing ??
      installHooks({
        role: 'main',
        allowedChild: mainAllowedChild,
        root: realpathOrKeep(fs, rawRoot),
      });
    this.rawFs = state.raw;
    this.root = realpathOrKeep(this.rawFs, rawRoot);

    const projects = projectsOf(ctx);
    this.vitestVersion = vitestVersionOf(ctx, this.rawFs);
    const support = supportFor(this.vitestVersion);

    const execArgv = collectWorkerExecArgv(ctx, projects);
    this.preload =
      existing !== null &&
      existing.role === 'main' &&
      existing.first &&
      !startupFlag(execArgv);

    const viteVersion = viteVersionOf(ctx, projects, this.rawFs);
    this.adapter = viteAdapterFor(viteVersion);
    this.clearing = support.clearing && this.adapter.clearing;

    disableModuleCache(ctx, this.vitestVersion);

    this.rawFs.mkdirSync(this.recordDir, { recursive: true });
    this.rawFs.writeFileSync(join(this.recordDir, 'windows.ndjson'), '');

    const wrappedContainers = new WeakSet<object>();
    this.projects = [];
    this.projectRoots.clear();
    this.viteServers = [];
    this.viteResolutions = [];
    this.viteRequests = [];
    this.viteRunners = [];
    this.importOwners = [];
    this.beforeBuffers = [];

    const onRequest = (req: ModuleRequest): void => {
      this.viteRequests.push(req);
    };

    for (const project of projects) {
      markTestSearch(project, state);
      const evidence = reportConfig(project, this.root, rootConfig, this.vitestVersion, this.rawFs, ctx);
      this.projects.push(evidence);

      const pCfg = projectConfigOf(project);
      const pRoot =
        typeof pCfg['root'] === 'string' && pCfg['root'] !== ''
          ? realpathOrKeep(this.rawFs, pCfg['root'])
          : this.root;
      this.projectRoots.set(evidence.name, pRoot);

      const vCfg = viteConfigOf(project, ctx);
      const vRoot =
        typeof vCfg['root'] === 'string' && vCfg['root'] !== ''
          ? realpathOrKeep(this.rawFs, vCfg['root'])
          : pRoot;

      if (isRecord(project) && project['vite'] !== undefined) {
        allowInBrowser(project['vite'], realpathOrKeep(this.rawFs, fileURLToPath(import.meta.url)));
        this.viteServers.push({ vite: project['vite'], root: vRoot });
        this.adapter.wrapServer(
          project['vite'],
          wrappedContainers,
          (res) => {
            this.viteResolutions.push(res);
          },
          vRoot,
          onRequest,
          (runner) => {
            this.viteRunners.push({ runner, root: vRoot });
          },
        );
        this.adapter.wrapImports(project, project['vite'], wrappedContainers, vRoot, onRequest);
        this.importOwners.push({ owner: project, root: vRoot });
      }
    }

    // The root's own project and `vitest` import files too, through the root's server.
    for (const owner of [rootProjectOf(ctx), ctx]) {
      if (isRecord(owner)) {
        this.adapter.wrapImports(owner, owner['vite'], wrappedContainers, this.root, onRequest);
        this.importOwners.push({ owner, root: this.root });
      }
    }
  }

  onAfterSuiteRun(meta: AfterSuiteMeta): void {
    if (!isRecord(meta.coverage)) {
      return;
    }
    const payload = meta.coverage as unknown as WindowPayload;
    if (payload.before !== null) {
      this.beforeBuffers.push(payload.before);
    }
    const project = meta.projectName ?? '';
    const projectRoot = this.projectRoots.get(project) ?? this.root;
    const testFiles = (meta.testFiles ?? []).map((file) =>
      realpathOrKeep(this.rawFs, resolve(projectRoot, file)),
    );
    const windowLine = {
      format: WINDOW_FORMAT,
      project,
      testFiles,
      scripts: payload.scripts,
      files: payload.files,
      resolutions: payload.resolutions,
      children: payload.children,
      natives: payload.natives,
      envRead: payload.envRead,
      environment: payload.environment,
      pid: payload.pid,
      threadId: payload.threadId,
      worker: payload.worker,
    };
    this.rawFs.appendFileSync(join(this.recordDir, 'windows.ndjson'), `${JSON.stringify(windowLine)}\n`);
  }

  generateCoverage(): void {
    const state = recorderState();
    const mainCaptured: Captured = state
      ? state.drain()
      : { files: [], resolutions: [], children: [], natives: [], builds: [], tsconfigs: [], envRead: [] };

    const rootConfig = isRecord(this.ctx) && isRecord(this.ctx['config']) ? this.ctx['config'] : {};
    const providerSelf = realpathOrKeep(this.rawFs, fileURLToPath(import.meta.url));
    // Vitest's own runners, the runners Vite made for a plugin, and `ssrLoadModule`'s.
    const runtimeImports = this.adapter.collectRuntimeImports([
      ...this.importOwners.map(({ owner, root }) => ({ runner: owner['runner'], root })),
      ...this.viteRunners,
      ...this.viteServers.map(({ vite, root }) => ({
        runner: isRecord(vite) ? vite['_ssrCompatModuleRunner'] : undefined,
        root,
      })),
    ]);
    const { transformed, excluded } = this.adapter.collectTransformed(
      this.viteServers,
      providerSelf,
      runtimeImports,
    );
    const requestedReads = this.adapter.collectRequestedReads(this.viteRequests, this.rawFs, runtimeImports);
    // Vite bundles each configuration file natively, so the root's own, which no project reports when
    // there are several, is read here with the files it imports (DECISIONS 66 item 17).
    const rootVite = isRecord(this.ctx) && isRecord(this.ctx['vite']) ? this.ctx['vite']['config'] : undefined;
    const rootConfigFile = isRecord(rootVite) && typeof rootVite['configFile'] === 'string' ? rootVite['configFile'] : null;
    const rootImports =
      rootConfigFile !== null && isRecord(rootVite) && Array.isArray(rootVite['configFileDependencies'])
        ? rootVite['configFileDependencies'].filter((dep): dep is string => typeof dep === 'string')
        : [];
    const rootConfigReads = (rootConfigFile === null ? [] : [rootConfigFile, ...rootImports])
      .map((file) => unmarkedReadEvent(resolve(this.root, file), 0, this.rawFs))
      .filter((event) => event !== null);
    const fileKey = (file: string): string => normalizePrefix(realpathOrKeep(this.rawFs, file));
    const configFiles = new Set(
      [rootConfigFile, ...this.projects.map((project) => project.reported.configFile)]
        .filter((file): file is string => file !== null)
        .map(fileKey),
    );
    // A build is Vite's own when every entry is a configuration file whose dependencies the run reports.
    const builds = mainCaptured.builds.map(({ tool, entries }) => ({
      reader: tool,
      allowed: entries !== null && entries.length > 0 && entries.every((entry) => configFiles.has(fileKey(entry))),
    }));
    // Rolldown names only the last file of each search for a TypeScript configuration.
    const tsconfigs = tsconfigReads(mainCaptured.tsconfigs, this.root, this.rawFs);
    if (!tsconfigs.complete) {
      builds.push({ reader: 'rolldown', allowed: false });
    }
    const runEvidence: Omit<RunEvidence, 'windows'> & { readonly format: typeof EVIDENCE_FORMAT } = {
      format: EVIDENCE_FORMAT,
      root: this.root,
      startedAt: this.startedAt,
      runner: `vitest ${this.vitestVersion}`,
      preload: this.preload,
      clearing: this.clearing,
      rootOptions: normalizeConfigValue(stripRuntimeOptions(rootConfig), this.root),
      projects: this.projects,
      files: [...mainCaptured.files, ...rootConfigReads, ...tsconfigs.events, ...requestedReads, ...this.beforeBuffers.flatMap((b) => b.files)],
      resolutions: [
        ...this.viteResolutions.filter(
          (r) =>
            !excluded.has(r.importer) &&
            !isGlobalSetupResolution(r, this.projects, this.projectRoots, this.rawFs),
        ),
        ...mainCaptured.resolutions,
        ...this.beforeBuffers.flatMap((b) => b.resolutions),
      ],
      transformed,
      children: [...mainCaptured.children, ...this.beforeBuffers.flatMap((b) => b.children)],
      natives: [...mainCaptured.natives, ...builds, ...this.beforeBuffers.flatMap((b) => b.natives)],
      recorderEntries: recorderEntries(this.rawFs),
      outcomes: collectOutcomes(this.ctx, this.rawFs),
      bookkeeping: collectBookkeeping(this.ctx, this.vitestVersion, mainCaptured.files, this.rawFs),
    };
    this.rawFs.writeFileSync(join(this.recordDir, 'run.json'), JSON.stringify(runEvidence));
  }
}

const recorder = {
  getProvider(): TrommelProvider {
    return new TrommelProvider();
  },
  startCoverage,
  takeCoverage,
  stopCoverage,
};

export default recorder;
