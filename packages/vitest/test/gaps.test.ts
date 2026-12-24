import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { parseRecords, type RecordsFile } from '@trommel/core';

import { cleanEnv } from './helpers/clean-env.ts';
import { fixtureRepo } from './helpers/fixture-repo.ts';
import { vitestBin, vitestVersion } from './helpers/vitest-bin.ts';

const CLI_MAIN = resolve(import.meta.dirname, '..', '..', 'cli', 'src', 'main.ts');

function recordFixture(
  repo: string,
  args: readonly string[] = [],
): { readonly status: number | null; readonly stderr: string; readonly file: RecordsFile } {
  const res = spawnSync(
    process.execPath,
    [CLI_MAIN, 'record', '--', 'node', vitestBin(), 'run', '--config', 'fixture.config.js', ...args],
    { cwd: repo, env: cleanEnv(), encoding: 'utf8' },
  );
  if (res.status !== 0) {
    throw new Error(`trommel record failed (${res.status}):\n${res.stderr}\n${res.stdout}`);
  }
  const file = parseRecords(fs.readFileSync(join(repo, '.trommel', 'records.json'), 'utf8'));
  return { status: res.status, stderr: res.stderr, file };
}

describe('the three gaps of DECISIONS 59', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('gap 1: a package that requires an undeclared workspace name', { timeout: 120_000 }, () => {
    const repo = fixtureRepo('gap-workspace', {
      extra: {
        'node_modules/third/package.json': '{"name":"third","version":"1.0.0","main":"index.js"}\n',
        'node_modules/third/index.js': "module.exports = require('member');\n",
      },
      links: {
        'node_modules/member': 'packages/member',
      },
    });
    dirs.push(repo);

    const { status, file } = recordFixture(repo);
    expect(status).toBe(0);
    expect(file.records).toHaveLength(1);
    const rec = file.records[0]!;
    const keys = rec.closure.map(([k]) => k);
    const hasMemberClosure = keys.includes('f:packages/member/index.js');
    const hasMemberMismatch = rec.flags.some(([kind, detail]) => kind === 'resolution-mismatch' && detail.includes('member'));
    expect(hasMemberClosure || hasMemberMismatch).toBe(true);
    expect(rec.flags).not.toContainEqual(['unexplained-load', 'packages/member/index.js']);
  });

  it("gap 2: a stylesheet's load path", { timeout: 120_000 }, () => {
    const repo = fixtureRepo('gap-stylesheet');
    dirs.push(repo);

    const { status, file } = recordFixture(repo);
    expect(status).toBe(0);
    expect(file.records).toHaveLength(2);
    const rec = file.records.find((r) => r.test === 'test/style.test.js')!;
    expect(rec.closure.map(([k]) => k)).toContain('f:styles/partials/_theme.fsass');
  });

  it('gap 3: an alias the config does not declare', { timeout: 120_000 }, () => {
    const repo = fixtureRepo('gap-alias', {
      extra: {
        'node_modules/shared/package.json': '{"name":"shared","version":"1.0.0","type":"module","main":"index.js"}\n',
        'node_modules/shared/index.js': "export default 'package';\n",
      },
    });
    dirs.push(repo);

    const { status, file } = recordFixture(repo);
    expect(status).toBe(0);
    expect(file.records).toHaveLength(1);
    const rec = file.records[0]!;
    expect(rec.flags).toContainEqual(['resolution-mismatch', 'test/alias.test.js shared']);
    const cfgDigest = rec.environment['runner-config'];
    expect(cfgDigest).toBeTruthy();
    const stored = file.configs[cfgDigest!]!;
    expect(stored.alias).toContainEqual(expect.objectContaining({ find: 'shared', replacement: './src/shared-local.js' }));
  });

  it.each([
    {
      name: 'a read in transform',
      plugin: `{ name: 'inline', transform(code) { if (code.includes(MARK)) return code.replace(MARK, dark(fs.readFileSync(theme, 'utf8'))); } }`,
    },
    {
      name: 'one read that is then cached',
      plugin: `{ name: 'memo', transform(code) { if (code.includes(MARK)) { text ??= fs.readFileSync(theme, 'utf8'); return code.replace(MARK, dark(text)); } } }`,
    },
    {
      name: 'a read in configResolved',
      plugin: `{ name: 'start', configResolved() { text = fs.readFileSync(theme, 'utf8'); }, transform(code) { if (code.includes(MARK)) return code.replace(MARK, dark(text)); } }`,
    },
    {
      name: 'a read after an await',
      plugin: `{ name: 'async', async transform(code) { if (code.includes(MARK)) { await null; return code.replace(MARK, dark(await fs.promises.readFile(theme, 'utf8'))); } } }`,
    },
    {
      name: 'server.transformRequest',
      plugin: `{ name: 'request', configureServer(s) { server = s; }, async transform(code) { if (code.includes(MARK)) { const r = await server.transformRequest(theme, { ssr: true }); return code.replace(MARK, dark(r.code)); } } }`,
    },
    {
      name: 'ssrLoadModule',
      plugin: `{ name: 'ssrLoad', configureServer(s) { server = s; }, async transform(code) { if (code.includes(MARK)) { const m = await server.ssrLoadModule(theme); return code.replace(MARK, m.theme); } } }`,
    },
  ])('plugin reads of another transformed module stay in run scope: $name', { timeout: 120_000 }, ({ plugin }) => {
    const repo = fixtureRepo('plugin-reads', {
      extra: {
        'test/app.test.js': "import { app } from '../src/app.js';\ntest('app', () => { expect(app).toBe('dark'); });\n",
        'test/other.test.js': "import { other } from '../src/other.js';\ntest('other', () => { expect(other).toBe('dark'); });\n",
        'fixture.config.js': [
          "import fs from 'node:fs';",
          "import path from 'node:path';",
          "const theme = path.resolve(import.meta.dirname, 'src/theme.js').replaceAll('\\\\', '/');",
          "const MARK = '__THEME__';",
          "const dark = (s) => (s.includes('dark') ? 'dark' : 'none');",
          'let text;',
          'let server;',
          'export default {',
          `  plugins: [${plugin}],`,
          '  test: { globals: true },',
          '};',
          '',
        ].join('\n'),
      },
    });
    dirs.push(repo);

    const { status, file } = recordFixture(repo);
    expect(status).toBe(0);
    expect(file.records).toHaveLength(3);
    const appRec = file.records.find((r) => r.test === 'test/app.test.js')!;
    const otherRec = file.records.find((r) => r.test === 'test/other.test.js')!;
    expect(appRec.closure.map(([k]) => k)).toContain('f:src/theme.js');
    expect(otherRec.closure.map(([k]) => k)).toContain('f:src/theme.js');
  });

  it('precision check: no plugin leaves another transformed module out of unrelated records', { timeout: 120_000 }, () => {
    const repo = fixtureRepo('plugin-reads');
    dirs.push(repo);

    const { status, file } = recordFixture(repo);
    expect(status).toBe(0);
    expect(file.records).toHaveLength(3);
    const appRec = file.records.find((r) => r.test === 'test/app.test.js')!;
    const otherRec = file.records.find((r) => r.test === 'test/other.test.js')!;
    expect(appRec.closure.map(([k]) => k)).not.toContain('f:src/theme.js');
    expect(otherRec.closure.map(([k]) => k)).not.toContain('f:src/theme.js');
  });
});

// The test/other.test.js of each shape gets the text of src/theme.js only through globalSetup or a
// plugin, while test/theme.test.js runs src/theme.js as a module (DECISIONS 66 item 15). No `vitest`
// import and `globals: true`, so no flag of the fixture's own can hide a lost dependency.
describe('the caller rule: every way a test can get a module text stays in its record', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  interface Shape {
    readonly name: string;
    /** The default export of `setup.js`, the config's `globalSetup` file. */
    readonly setup?: string;
    /** A plugin, whose transform replaces `__THEME__` in `src/other.js`. */
    readonly plugin?: string;
    /** More files of the repository. */
    readonly files?: Readonly<Record<string, string>>;
  }

  function recordShape(shape: Shape): RecordsFile {
    // The Vite of the Vitest under test, which a fixture in the temp directory cannot import by name.
    const vitePackage = createRequire(fs.realpathSync.native(vitestBin())).resolve('vite/package.json');
    const vite = JSON.stringify(pathToFileURL(join(dirname(vitePackage), 'dist', 'node', 'index.js')).href);
    const head = [
      "import fs from 'node:fs';",
      "import path from 'node:path';",
      `const VITE = ${vite};`,
      "const theme = path.resolve('src/theme.js');",
    ];
    const extra: Record<string, string> =
      shape.plugin === undefined
        ? {
            'src/other.js': 'export const other = process.env.THEME;\n',
            'fixture.config.js': "export default { test: { globals: true, globalSetup: ['./setup.js'] } };\n",
            'setup.js': [
              ...head,
              "const put = (t) => { process.env.THEME = String(t).includes('dark') ? 'dark' : 'none'; };",
              `export default ${shape.setup};`,
              '',
            ].join('\n'),
          }
        : {
            'src/other.js': "export const other = '__THEME__';\n",
            'fixture.config.js': [
              ...head,
              `export default { test: { globals: true }, plugins: [${shape.plugin}] };`,
              '',
            ].join('\n'),
          };
    const repo = fixtureRepo('caller-rule', { extra: { ...extra, ...shape.files } });
    dirs.push(repo);
    return recordFixture(repo).file;
  }

  const closureOfOther = (file: RecordsFile): readonly string[] =>
    file.records.find((r) => r.test === 'test/other.test.js')!.closure.map(([k]) => k);

  const OWN_SERVER =
    "{ configFile: false, logLevel: 'silent', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } }";

  it.each<Shape>([
    {
      name: 'a read as a bare .then callback',
      setup: '() => Promise.resolve(theme).then(fs.promises.readFile).then(put)',
    },
    {
      name: 'a plugin stat as a bare .then callback',
      plugin: `{ name: 'p', transform(code) { if (code.includes('__THEME__')) return Promise.resolve(theme).then(fs.promises.stat).then((s) => code.replace('__THEME__', s.size > 0 ? 'dark' : 'none')); } }`,
    },
    {
      name: 'a server that globalSetup starts',
      setup: `async () => { const { createServer } = await import(VITE); const s = await createServer(${OWN_SERVER}); put((await s.transformRequest('/src/theme.js')).code); await s.close(); }`,
    },
    {
      name: 'runnerImport in globalSetup',
      setup: 'async () => { const { runnerImport } = await import(VITE); put((await runnerImport(theme)).module.theme); }',
    },
    {
      name: 'a server that a plugin starts',
      plugin: `{ name: 'p', async transform(code) { if (code.includes('__THEME__')) { const { createServer } = await import(VITE); const s = await createServer(${OWN_SERVER}); const r = await s.transformRequest('/src/theme.js'); await s.close(); return code.replace('__THEME__', r.code.includes('dark') ? 'dark' : 'none'); } } }`,
    },
    // Vitest's own ways to import a file. `project.runner` and `project.vitenode` are in no public
    // type, and only Vitest 3 has `vitenode`.
    {
      name: 'project.import',
      setup: 'async (project) => { put((await project.import(theme)).theme); }',
    },
    {
      name: 'vitest.import',
      setup: 'async (project) => { put((await project.vitest.import(theme)).theme); }',
    },
    {
      name: "the project's module runner",
      setup: 'async ({ runner }) => { put((await (runner.executeId ? runner.executeId(theme) : runner.import(theme))).theme); }',
    },
    {
      name: "vite-node's server",
      setup: 'async (project) => { put(project.vitenode ? (await project.vitenode.transformRequest(theme)).code : (await project.import(theme)).theme); }',
    },
    // A module graph's maps: a read of one counts for every module the graph holds at the end of
    // the run, so the map need not hold src/theme.js yet.
    ...['idToModuleMap', 'urlToModuleMap', 'fileToModulesMap', 'etagToModuleMap'].map((map) => ({
      name: `the ssr graph's ${map}`,
      setup: `(project) => { put(project.vite.environments.ssr.moduleGraph.${map}.size >= 0 ? 'dark' : ''); }`,
    })),
    {
      name: "the server graph's idToModuleMap",
      setup: "(project) => { put(project.vite.moduleGraph.idToModuleMap.size >= 0 ? 'dark' : ''); }",
    },
    // An import of a variable is in no module graph: only the runner that ran it knows the edge.
    {
      name: 'an import of a variable in globalSetup',
      setup: "async () => { put((await import('./src/' + 'theme.js')).theme); }",
    },
    {
      name: 'an import of an absolute path in globalSetup',
      setup: 'async () => { put((await import(theme)).theme); }',
    },
    {
      name: 'ssrLoadModule, import(variable)',
      files: { 'src/load.js': "const name = 'theme';\nexport const loaded = (await import('/src/' + name + '.js')).theme;\n" },
      plugin: `{ name: 'p', configureServer(s) { globalThis.server = s; }, async transform(code) { if (code.includes('__THEME__')) return code.replace('__THEME__', (await globalThis.server.ssrLoadModule('/src/load.js')).loaded); } }`,
    },
    // Its transport calls the environment's `fetchModule` from inside Vite.
    {
      name: "a plugin's own module runner",
      plugin: `{ name: 'p', configureServer(s) { globalThis.server = s; }, async transform(code) { if (code.includes('__THEME__')) { const { createServerModuleRunner } = await import(VITE); const runner = createServerModuleRunner(globalThis.server.environments.ssr, { hmr: false }); return code.replace('__THEME__', (await runner.import('/src/theme.js')).theme); } } }`,
    },
  ])('$name', { timeout: 120_000 }, (shape) => {
    expect(closureOfOther(recordShape(shape))).toContain('f:src/theme.js');
  });

  it('leaves src/theme.js out, with no flag, when nothing reads it for that test', { timeout: 120_000 }, () => {
    const file = recordShape({ name: 'nothing', setup: "() => { process.env.THEME = 'dark'; }" });
    expect(closureOfOther(file)).not.toContain('f:src/theme.js');
    expect(file.records.map((r) => r.flags)).toEqual([[], []]);
  });
});

// A custom reporter loads before the provider's `initialize`, so only the command line can keep its
// imports out of Vitest's persistent module cache (DECISIONS 66 item 1). A module from the cache is
// not transformed, and the plugin's read of data/theme.txt then never happens.
describe("Vitest's module cache is off from the start of a recorded run", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  const major = Number(vitestVersion().split('.')[0]);
  // How a user's own command turns the cache on. Vitest 3 has no such option.
  const ownFlag = major >= 5 ? ['--fsModuleCache'] : major === 4 ? ['--experimental.fsModuleCache=true'] : [];

  it.each([
    { name: 'a warm cache', args: [] },
    { name: "a warm cache and the user's own flag", args: ownFlag },
  ])('keeps a read behind a reporter that puts a module value into the environment: $name', { timeout: 120_000 }, ({ args }) => {
    const repo = fixtureRepo('caller-rule', {
      extra: {
        'data/theme.txt': 'dark\n',
        'src/other.js': "export const other = '__THEME__';\n",
        'rep.js': "import { other } from './src/other.js';\nprocess.env.THEME = other;\nexport default class {}\n",
        'test/other.test.js': "test('other', () => expect(process.env.THEME).toBe('dark'));\n",
        'fixture.config.js': [
          "import fs from 'node:fs';",
          "import path from 'node:path';",
          "const theme = path.resolve('data/theme.txt');",
          'export default {',
          `  test: { globals: true, reporters: ['default', './rep.js']${major === 4 ? ', experimental: { fsModuleCache: true }' : ''} },`,
          "  plugins: [{ name: 'p', transform(code) { if (code.includes('__THEME__')) return code.replace('__THEME__', fs.readFileSync(theme, 'utf8').trim()); } }],",
          '};',
          '',
        ].join('\n'),
      },
    });
    dirs.push(repo);
    const plain = spawnSync(process.execPath, [vitestBin(), 'run', '--config', 'fixture.config.js'], { cwd: repo, env: cleanEnv(), encoding: 'utf8' });
    expect(plain.status).toBe(0);
    // The first recorded run writes its own cache entries on Vitest 4, whose key tells a coverage run apart.
    recordFixture(repo, args);
    const { file } = recordFixture(repo, args);
    expect(file.records.find((r) => r.test === 'test/other.test.js')!.closure.map(([k]) => k)).toContain('f:data/theme.txt');
  });
});

// A shard, a reporter or a filter decides which tests run or how they are shown, not what a test sees,
// so it leaves the `runner-config` digest alone (DECISIONS 64 item 4).
describe('the runner-config digest', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is the same for a shard, a reporter and a filter, and another for a test timeout', { timeout: 300_000 }, () => {
    const repo = fixtureRepo('plugin-reads');
    dirs.push(repo);
    const digests = (...args: string[]): string[] => Object.keys(recordFixture(repo, args).file.configs);

    const plain = digests();
    expect(plain).toHaveLength(1);
    expect(digests('--shard=1/3')).toEqual(plain);
    expect(digests('--reporter=dot')).toEqual(plain);
    expect(digests('other')).toEqual(plain);
    expect(digests('--testTimeout=1234')).not.toEqual(plain);
  });
});
