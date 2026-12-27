import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import type { ObservedResolution, ProjectEvidence, RunEvidence, Window } from '@trommel/core';

import { collectEnvironmentModules, wrapEnvironmentContainers, type ModuleRequest } from '../src/adapters/vite-env.ts';
import { ENV } from '../src/payload.ts';
import { isGlobalSetupResolution } from '../src/report-config.ts';
import { cleanEnv } from './helpers/clean-env.ts';
import { fixtureRepo } from './helpers/fixture-repo.ts';
import { vitestBin, vitestVersion } from './helpers/vitest-bin.ts';

const PROVIDER_PATH = resolve(import.meta.dirname, '..', 'src', 'provider.ts');
const PRELOAD_URL = pathToFileURL(resolve(import.meta.dirname, '..', 'src', 'preload.ts')).href;

type WindowLine = Window & { readonly format: string };
type RunJson = Omit<RunEvidence, 'windows'> & { readonly format: string };

function coverageFlags(): string[] {
  return [
    '--coverage.enabled=true',
    '--coverage.provider=custom',
    `--coverage.customProviderModule=${PROVIDER_PATH}`,
    '--coverage.reportOnFailure=true',
  ];
}

function runFixture(
  fixture: string,
  recordDir: string,
  options?: { withPreload?: boolean; extraEnv?: Record<string, string>; extraArgs?: string[] },
) {
  const env: Record<string, string> = {
    ...cleanEnv(),
    [ENV.dir]: recordDir,
    [ENV.root]: fixture,
    [ENV.track]: '[]',
    ...(options?.extraEnv ?? {}),
  };
  if (options?.withPreload !== false) {
    env['NODE_OPTIONS'] = `--import=${PRELOAD_URL}`;
    env[ENV.preload] = PRELOAD_URL;
  }
  return spawnSync(
    process.execPath,
    [vitestBin(), 'run', '--root', fixture, '--config', 'fixture.config.ts', ...coverageFlags(), ...(options?.extraArgs ?? [])],
    { cwd: fixture, env, encoding: 'utf8' },
  );
}

function readEvidenceFiles(recordDir: string): { readonly run: RunJson; readonly windows: WindowLine[] } {
  const run = JSON.parse(fs.readFileSync(join(recordDir, 'run.json'), 'utf8')) as RunJson;
  const ndjson = fs.readFileSync(join(recordDir, 'windows.ndjson'), 'utf8').trim();
  const windows = ndjson === '' ? [] : ndjson.split('\n').map((line) => JSON.parse(line) as WindowLine);
  return { run, windows };
}

function hasNoFunctions(value: unknown): boolean {
  if (typeof value === 'function') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.every(hasNoFunctions);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).every(hasNoFunctions);
  }
  return true;
}

describe('the one resolution of a globalSetup file that says nothing', () => {
  const root = resolve(tmpdir(), 'trommel-no-such-project');
  const setup = join(root, 'setup.js');
  const project = { name: 'p', reported: { globalSetup: [setup] } } as unknown as ProjectEvidence;
  const other = { name: 'q', reported: { globalSetup: [] } } as unknown as ProjectEvidence;
  const roots = new Map([
    ['p', root],
    ['q', join(root, 'q')],
  ]);
  const dropped = (importer: string, target: string | null): boolean => {
    const pair: ObservedResolution = { importer, specifier: 'x', target, via: 'vite' };
    return isGlobalSetupResolution(pair, [project, other], roots, fs);
  };

  it("is the project's root folder resolving a globalSetup file of that project", () => {
    expect(dropped(root, setup)).toBe(true);
  });

  it('is no other pair', () => {
    expect(dropped(root, join(root, 'src', 'theme.js'))).toBe(false);
    expect(dropped(root, null)).toBe(false);
    expect(dropped(join(root, 'test', 'a.test.js'), setup)).toBe(false);
    expect(dropped(join(root, 'q'), setup)).toBe(false);
  });
});

describe("a module graph's maps and etag lookup", () => {
  function wrappedGraph() {
    const node = { file: resolve(tmpdir(), 'x.js'), importedModules: new Set() };
    const graph = {
      idToModuleMap: new Map([['x', node]]),
      urlToModuleMap: new Map(),
      fileToModulesMap: new Map(),
      etagToModuleMap: new Map(),
      _unresolvedUrlToModuleMap: new Map(),
      getModuleByEtag: (): unknown => node,
    };
    const vite = { environments: { ssr: { moduleGraph: graph } } };
    const requests: ModuleRequest[] = [];
    wrapEnvironmentContainers(vite, new WeakSet(), () => undefined, tmpdir(), (request) => {
      requests.push(request);
    });
    return { node, graph, vite, requests };
  }

  it.each([
    'idToModuleMap',
    'urlToModuleMap',
    'fileToModulesMap',
    'etagToModuleMap',
    '_unresolvedUrlToModuleMap',
  ] as const)('counts a read of %s by other code once, for the whole graph', (name) => {
    const { graph, requests } = wrappedGraph();
    const map = graph[name];
    expect(graph[name]).toBe(map);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.wholeGraph).toBe(true);
  });

  it('keeps the map enumerable and writable', () => {
    const { graph } = wrappedGraph();
    expect(Object.keys(graph)).toContain('idToModuleMap');
    const next: typeof graph.idToModuleMap = new Map();
    graph.idToModuleMap = next;
    expect(graph.idToModuleMap).toBe(next);
  });

  it('counts the module that getModuleByEtag gives', () => {
    const { node, graph, requests } = wrappedGraph();
    expect(graph.getModuleByEtag()).toBe(node);
    expect(requests.map((request) => request.moduleNode)).toEqual([node]);
  });

  it("does not count the recorder's own reads", () => {
    const { vite, requests } = wrappedGraph();
    collectEnvironmentModules(vite, new WeakSet(), tmpdir(), new Map());
    expect(requests).toEqual([]);
  });
});

describe('provider', () => {
  const dirs: string[] = [];

  const makeTmp = (): string => {
    const dir = fs.mkdtempSync(join(tmpdir(), 'trommel-provider-'));
    dirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes one window per test file and run.json for the run', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir);
    expect(res.status).toBe(0);

    const { run, windows } = readEvidenceFiles(outDir);
    expect(windows).toHaveLength(2);
    const testA = fs.realpathSync.native(join(fixture, 'test', 'a.test.ts'));
    const testB = fs.realpathSync.native(join(fixture, 'test', 'b.test.ts'));
    const srcA = fs.realpathSync.native(join(fixture, 'src', 'a.ts'));
    const srcB = fs.realpathSync.native(join(fixture, 'src', 'b.ts'));
    const dataJson = fs.realpathSync.native(join(fixture, 'data.json'));

    for (const w of windows) {
      expect(w.testFiles).toHaveLength(1);
      expect(w.project).toBe('');
    }
    expect(windows[0]!.worker).not.toBe(windows[1]!.worker);
    const winA = windows.find((w) => w.testFiles[0] === testA)!;
    expect(winA.scripts).toContain(srcA);
    expect(winA.scripts).toContain(srcB);
    expect(winA.files.some((e) => e.op === 'read' && e.real === dataJson)).toBe(true);

    expect(run.root).toBe(fixture);
    expect(run.runner).toBe(`vitest ${vitestVersion()}`);
    expect(run.preload).toBe(true);
    expect(run.recorderEntries).toEqual([PROVIDER_PATH, fileURLToPath(PRELOAD_URL)].map((file) => fs.realpathSync.native(file)));
    expect(run.projects).toHaveLength(1);
    expect(run.projects[0]!.isolated).toBe(true);
    expect(run.projects[0]!.reported.configFile).toMatch(/fixture\.config\.ts$/);
    expect(run.projects[0]!.reported.setupFiles.some((f) => f.endsWith('setup.ts'))).toBe(true);
    expect(run.outcomes).toHaveLength(2);
    for (const outcome of run.outcomes) {
      expect(outcome.state).toBe('pass');
    }
    expect(run.resolutions).toContainEqual({
      importer: testA,
      specifier: '../src/a',
      target: srcA,
      via: 'vite',
    });
    expect(run.transformed.some((m) => m.file === srcA)).toBe(true);
    expect(run.bookkeeping.length).toBeGreaterThan(0);
    expect(run.outcomes).toContainEqual(expect.objectContaining({ test: testA, state: 'pass' }));
    expect(run.outcomes).toContainEqual(expect.objectContaining({ test: testB, state: 'pass' }));
    expect(hasNoFunctions(run.rootOptions)).toBe(true);
  });

  // Vite bundles a configuration file natively. No project reports the root's own when there are several.
  it("reports the files the root's configuration imports, as reads of the run", { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic', {
      extra: {
        'conf/root.ts': "export const name = 'root';\n",
        'fixture.config.ts': "import { name } from './conf/root';\nexport default { define: { NAME: JSON.stringify(name) }, test: { projects: ['./p/vite.a.config.ts'] } };\n",
        'p/vite.a.config.ts': "export default { test: { name: 'a', root: '.', globals: true, include: ['**/*.none'], passWithNoTests: true } };\n",
      },
    });
    dirs.push(fixture);
    const outDir = makeTmp();

    runFixture(fixture, outDir, { extraArgs: ['--passWithNoTests'] });
    const { run } = readEvidenceFiles(outDir);
    for (const file of ['fixture.config.ts', 'conf/root.ts']) {
      const real = fs.realpathSync.native(join(fixture, file));
      expect(run.files.some((e) => e.op === 'read' && e.real === real && e.by === undefined), file).toBe(true);
    }
  });

  it('sets preload false when the preload did not run', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir, { withPreload: false });
    expect(res.status).toBe(0);
    const { run } = readEvidenceFiles(outDir);
    expect(run.preload).toBe(false);
  });

  it('still writes run.json when a test file fails', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir, { extraEnv: { FAIL_B: '1' } });
    expect(res.status).toBe(1);
    const { run } = readEvidenceFiles(outDir);
    const testB = fs.realpathSync.native(join(fixture, 'test', 'b.test.ts'));
    expect(run.outcomes.find((o) => o.test === testB)?.state).toBe('fail');
  });

  it('refuses to run outside trommel record', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);

    const res = spawnSync(
      process.execPath,
      [vitestBin(), 'run', '--root', fixture, '--config', 'fixture.config.ts', ...coverageFlags()],
      { cwd: fixture, env: cleanEnv(), encoding: 'utf8' },
    );
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('trommel record');
  });

  it('produces the same Tests summary line as a plain run', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();

    const plain = spawnSync(
      process.execPath,
      [vitestBin(), 'run', '--root', fixture, '--config', 'fixture.config.ts'],
      { cwd: fixture, env: cleanEnv(), encoding: 'utf8' },
    );
    const recorded = runFixture(fixture, outDir);
    expect(plain.status).toBe(0);
    expect(recorded.status).toBe(0);

    const esc = String.fromCharCode(27);
    const ansiRe = new RegExp(`${esc}\\[[0-9;]*m`, 'g');
    const testsLine = (text: string): string | undefined =>
      text
        .replace(ansiRe, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.startsWith('Tests '));

    expect(testsLine(recorded.stdout)).toBeDefined();
    expect(testsLine(recorded.stdout)).toBe(testsLine(plain.stdout));
  });

  const major = Number(vitestVersion().split('.')[0]);
  it.skipIf(major < 4)('a warm module cache hides no import', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();
    const cacheFlag = major === 4 ? '--experimental.fsModuleCache=true' : '--fsModuleCache=true';

    const warm = spawnSync(
      process.execPath,
      [vitestBin(), 'run', '--root', fixture, '--config', 'fixture.config.ts', cacheFlag],
      { cwd: fixture, env: cleanEnv(), encoding: 'utf8' },
    );
    expect(warm.status).toBe(0);

    const recorded = runFixture(fixture, outDir, { extraArgs: [cacheFlag] });
    expect(recorded.status).toBe(0);

    const { run } = readEvidenceFiles(outDir);
    const testA = fs.realpathSync.native(join(fixture, 'test', 'a.test.ts'));
    const srcA = fs.realpathSync.native(join(fixture, 'src', 'a.ts'));
    const srcB = fs.realpathSync.native(join(fixture, 'src', 'b.ts'));
    expect(run.resolutions).toContainEqual({ importer: testA, specifier: '../src/a', target: srcA, via: 'vite' });
    expect(run.resolutions).toContainEqual({ importer: srcA, specifier: './b', target: srcB, via: 'vite' });
    const cacheDirName = major === 4 ? '.experimental-vitest-cache' : '.vitest-cache';
    expect(run.bookkeeping.some((entry) => entry.replaceAll('\\', '/').endsWith(cacheDirName))).toBe(true);
  });

  it('keeps dynamically imported cyclic user modules and their resolutions while excluding the provider subgraph', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic', {
      extra: {
        'test/c.test.ts': [
          "test('loads a cycle through a variable import', async () => {",
          "  const p = '../src/cx.ts';",
          '  const m = (await import(/* @vite-ignore */ p)) as { x: () => number };',
          '  expect(m.x()).toBe(2);',
          '});',
          '',
        ].join('\n'),
        'src/cx.ts': [
          "import { y } from './cy';",
          'export const one = 1;',
          'export function x(): number {',
          '  return y() + 1;',
          '}',
          '',
        ].join('\n'),
        'src/cy.ts': [
          "import { one } from './cx';",
          "import { z } from './cz';",
          'export function y(): number {',
          '  return one + z - 1;',
          '}',
          '',
        ].join('\n'),
        'src/cz.ts': 'export const z = 1;\n',
      },
    });
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir);
    expect(res.status).toBe(0);

    const { run } = readEvidenceFiles(outDir);
    const cx = fs.realpathSync.native(join(fixture, 'src', 'cx.ts'));
    const cy = fs.realpathSync.native(join(fixture, 'src', 'cy.ts'));
    const cz = fs.realpathSync.native(join(fixture, 'src', 'cz.ts'));
    const transformedFiles = run.transformed.map((m) => m.file);
    expect(transformedFiles).toContain(cx);
    expect(transformedFiles).toContain(cy);
    expect(transformedFiles).toContain(cz);
    expect(transformedFiles).not.toContain(fs.realpathSync.native(PROVIDER_PATH));
    expect(transformedFiles).not.toContain(fs.realpathSync.native(resolve(import.meta.dirname, '..', 'src', 'report-config.ts')));

    expect(run.resolutions).toContainEqual({ importer: cx, specifier: './cy', target: cy, via: 'vite' });
    expect(run.resolutions).toContainEqual({ importer: cy, specifier: './cx', target: cx, via: 'vite' });
    expect(run.resolutions).toContainEqual({ importer: cy, specifier: './cz', target: cz, via: 'vite' });
  });

  it.each([
    {
      name: 'server.transformRequest',
      plugin: `{ name: 'req', configureServer(s) { server = s; }, async transform(code) { if (code.includes('__THEME__')) { const r = await server.transformRequest(theme, { ssr: true }); return code.replace('__THEME__', r && r.code.includes('theme') ? 'dark' : 'none'); } } }`,
    },
    {
      name: 'environment.transformRequest',
      plugin: `{ name: 'req', configureServer(s) { server = s; }, async transform(code) { if (code.includes('__THEME__')) { const r = await server.environments.ssr.transformRequest(theme); return code.replace('__THEME__', r && r.code.includes('theme') ? 'dark' : 'none'); } } }`,
    },
    {
      name: 'server.ssrLoadModule',
      plugin: `{ name: 'req', configureServer(s) { server = s; }, async transform(code) { if (code.includes('__THEME__')) { const m = await server.ssrLoadModule(theme); return code.replace('__THEME__', m.theme); } } }`,
    },
    {
      name: 'environment.fetchModule',
      plugin: `{ name: 'req', configureServer(s) { server = s; }, async transform(code) { if (code.includes('__THEME__')) { const r = await server.environments.ssr.fetchModule(theme); return code.replace('__THEME__', r && 'code' in r && r.code.includes('theme') ? 'dark' : 'none'); } } }`,
    },
    {
      name: 'server.warmupRequest',
      plugin: `{ name: 'req', configureServer(s) { server = s; }, async transform(code) { if (code.includes('__THEME__')) { await server.warmupRequest(theme, { ssr: true }); return code.replace('__THEME__', 'dark'); } } }`,
    },
    {
      name: 'environment.warmupRequest',
      plugin: `{ name: 'req', configureServer(s) { server = s; }, async transform(code) { if (code.includes('__THEME__')) { await server.environments.ssr.warmupRequest(theme); return code.replace('__THEME__', 'dark'); } } }`,
    },
    {
      name: 'environment.runner.import',
      plugin: `{ name: 'req', configureServer(s) { server = s; }, async transform(code) { if (code.includes('__THEME__')) { const m = await server.environments.ssr.runner.import(theme); return code.replace('__THEME__', m.theme); } } }`,
    },
  ])('logs unmarked read of requested module and its imports for $name', { timeout: 120_000 }, ({ plugin }) => {
    const fixture = fixtureRepo('basic', {
      extra: {
        'src/sub.ts': "export const sub = 'dark';\n",
        'src/theme.ts': "import { sub } from './sub';\nexport const theme = sub;\n",
        'src/app.ts': "export const app = '__THEME__';\n",
        'test/a.test.ts': "import { app } from '../src/app';\ntest('app', () => { expect(app).toBe('dark'); });\n",
        'test/b.test.ts': "import { theme } from '../src/theme';\ntest('theme', () => { expect(theme).toBe('dark'); });\n",
        'fixture.config.ts': [
          "import path from 'node:path';",
          "const theme = path.resolve(import.meta.dirname, 'src/theme.ts').replaceAll('\\\\', '/');",
          'let server: any;',
          'export default {',
          `  plugins: [${plugin}],`,
          '  test: { globals: true },',
          '};',
          '',
        ].join('\n'),
      },
    });
    dirs.push(fixture);
    const outDir = makeTmp();

    const before = Number(process.hrtime.bigint()) / 1e6;
    const res = runFixture(fixture, outDir);
    const after = Number(process.hrtime.bigint()) / 1e6;
    expect(res.status).toBe(0);

    const { run } = readEvidenceFiles(outDir);
    const themeReal = fs.realpathSync.native(join(fixture, 'src', 'theme.ts'));
    const subReal = fs.realpathSync.native(join(fixture, 'src', 'sub.ts'));

    const unmarkedTheme = run.files.filter((e) => e.op === 'read' && e.real === themeReal && e.by === undefined);
    const unmarkedSub = run.files.filter((e) => e.op === 'read' && e.real === subReal && e.by === undefined);
    expect(unmarkedTheme.length).toBeGreaterThanOrEqual(1);
    expect(unmarkedSub.length).toBeGreaterThanOrEqual(1);
    expect(unmarkedTheme[0]!.t).toBeGreaterThanOrEqual(before);
    expect(unmarkedTheme[0]!.t).toBeLessThanOrEqual(after);
    expect(unmarkedSub[0]!.t).toBe(unmarkedTheme[0]!.t);
  });

  it('passes imports through a virtual module without a file when requested by a plugin', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic', {
      extra: {
        'src/sub.ts': "export const sub = 'dark';\n",
        'src/app.ts': "export const app = '__THEME__';\n",
        'test/a.test.ts': "import { app } from '../src/app';\ntest('app', () => { expect(app).toBe('ok'); });\n",
        'test/b.test.ts': "import { sub } from '../src/sub';\ntest('sub', () => { expect(sub).toBe('dark'); });\n",
        'fixture.config.ts': [
          "import path from 'node:path';",
          "const sub = path.resolve(import.meta.dirname, 'src/sub.ts').replaceAll('\\\\', '/');",
          'let server: any;',
          'export default {',
          '  plugins: [{',
          "    name: 'virtual-req',",
          '    configureServer(s: any) { server = s; },',
          "    resolveId(id: string) { if (id === 'virtual:entry') return '\\0virtual:entry'; },",
          "    load(id: string) { if (id === '\\0virtual:entry') return `import { sub } from ${JSON.stringify(sub)}; export const v = sub;`; },",
          '    async transform(code: string) {',
          "      if (code.includes('__THEME__')) {",
          "        const r = await server.transformRequest('virtual:entry', { ssr: true });",
          "        return code.replace('__THEME__', r && r.code.includes('v') ? 'ok' : 'bad');",
          '      }',
          '    },',
          '  }],',
          '  test: { globals: true },',
          '};',
          '',
        ].join('\n'),
      },
    });
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir);
    expect(res.status).toBe(0);

    const { run } = readEvidenceFiles(outDir);
    const subReal = fs.realpathSync.native(join(fixture, 'src', 'sub.ts'));
    expect(run.files.some((e) => e.op === 'read' && e.real === subReal && e.by === undefined)).toBe(true);
    expect(run.files.some((e) => e.path.includes('\0'))).toBe(false);
  });

  it.each([
    { name: 'server.moduleGraph.getModuleById', expr: 'server.moduleGraph.getModuleById(theme)' },
    { name: 'server.moduleGraph.getModuleByUrl', expr: 'await server.moduleGraph.getModuleByUrl(themeUrl)' },
    { name: 'server.moduleGraph.getModulesByFile', expr: 'server.moduleGraph.getModulesByFile(theme)?.values().next().value' },
    { name: 'env.moduleGraph.getModuleById', expr: 'server.environments.ssr.moduleGraph.getModuleById(theme)' },
    { name: 'env.moduleGraph.getModuleByUrl', expr: 'await server.environments.ssr.moduleGraph.getModuleByUrl(themeUrl)' },
    { name: 'env.moduleGraph.getModulesByFile', expr: 'server.environments.ssr.moduleGraph.getModulesByFile(theme)?.values().next().value' },
  ])('logs unmarked read when plugin takes transformed module via $name', { timeout: 120_000 }, ({ expr }) => {
    const fixture = fixtureRepo('basic', {
      extra: {
        'src/sub.ts': "export const sub = 'dark';\n",
        'src/theme.ts': "import { sub } from './sub';\nexport const theme = sub;\n",
        'src/app.ts': "export const app = '__THEME__';\n",
        'test/1-theme.test.ts': "import { theme } from '../src/theme';\ntest('theme', () => { expect(theme).toBe('dark'); });\n",
        'test/2-app.test.ts': "import { app } from '../src/app';\ntest('app', () => { expect(app).toBe('ok'); });\n",
        'fixture.config.ts': [
          "import path from 'node:path';",
          "const theme = path.resolve(import.meta.dirname, 'src/theme.ts').replaceAll('\\\\', '/');",
          "const themeUrl = '/src/theme.ts';",
          'let server: any;',
          'class PathSequencer {',
          "  async sort(files: any[]) { const key = (x: any) => String(x?.moduleId ?? x?.[1] ?? ''); return [...files].sort((a, b) => key(a).localeCompare(key(b))); }",
          '  async shard(files: any[]) { return files; }',
          '}',
          'export default {',
          '  plugins: [{',
          "    name: 'mg-read',",
          '    configureServer(s: any) { server = s; },',
          '    async transform(code: string) {',
          "      if (code.includes('__THEME__')) {",
          `        const mod = ${expr};`,
          "        const got = mod?.transformResult?.code ?? mod?.ssrTransformResult?.code ?? '';",
          "        return code.replace('__THEME__', got.includes('theme') ? 'ok' : 'missing');",
          '      }',
          '    },',
          '  }],',
          "  test: { globals: true, include: ['test/*-*.test.ts'], fileParallelism: false, maxWorkers: 1, sequence: { sequencer: PathSequencer } },",
          '};',
          '',
        ].join('\n'),
      },
    });
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir);
    expect(res.status).toBe(0);

    const { run } = readEvidenceFiles(outDir);
    const themeReal = fs.realpathSync.native(join(fixture, 'src', 'theme.ts'));
    const subReal = fs.realpathSync.native(join(fixture, 'src', 'sub.ts'));
    expect(run.files.some((e) => e.op === 'read' && e.real === themeReal && e.by === undefined)).toBe(true);
    expect(run.files.some((e) => e.op === 'read' && e.real === subReal && e.by === undefined)).toBe(true);
  });

  it('leaves zero unmarked main-process reads of transformed modules when no plugin reads or requests them', { timeout: 120_000 }, () => {
    const fixture = fixtureRepo('basic');
    dirs.push(fixture);
    const outDir = makeTmp();

    const res = runFixture(fixture, outDir);
    expect(res.status).toBe(0);

    const { run } = readEvidenceFiles(outDir);
    const transformedSet = new Set(run.transformed.map((m) => m.file).filter((f) => f.startsWith(fixture)));
    const unmarkedTransformedReads = run.files.filter(
      (e) => (e.op === 'read' || e.op === 'stat') && e.by === undefined && e.real !== null && transformedSet.has(e.real),
    );
    expect(unmarkedTransformedReads).toEqual([]);
  });
});
