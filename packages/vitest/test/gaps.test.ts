import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { parseRecords, type RecordsFile } from '@trommel/core';

import { cleanEnv } from './helpers/clean-env.ts';
import { fixtureRepo } from './helpers/fixture-repo.ts';
import { installedPackages, packageDir } from './helpers/installed.ts';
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

/** What `recordFixture` does, beside other tests: the records file, once the run has passed. */
async function recordConcurrently(repo: string): Promise<RecordsFile> {
  await new Promise<void>((done, fail) => {
    execFile(
      process.execPath,
      [CLI_MAIN, 'record', '--', 'node', vitestBin(), 'run', '--config', 'fixture.config.js'],
      { cwd: repo, env: cleanEnv(), encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error === null) {
          done();
        } else {
          fail(new Error(`trommel record failed:\n${stderr}\n${stdout}`));
        }
      },
    );
  });
  return parseRecords(fs.readFileSync(join(repo, '.trommel', 'records.json'), 'utf8'));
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

  it('gap 2 with the real Sass: a load path decides the partial', { timeout: 120_000 }, (context) => {
    const sass = installedPackages(['sass']);
    if (sass === null) {
      context.skip('no sass beside this Vitest');
      return;
    }
    const repo = fixtureRepo('caller-rule', {
      installed: true,
      remove: ['test/other.test.js', 'test/theme.test.js'],
      extra: {
        ...sass.files,
        'fixture.config.js': [
          "import { resolve } from 'node:path';",
          "const paths = [resolve('styles/first'), resolve('styles/partials')];",
          '// Sass reads the first of the two in its present API, and the second in its legacy one.',
          'const scss = { loadPaths: paths, includePaths: paths };',
          'export default { css: { preprocessorOptions: { scss } }, test: { globals: true, css: true } };',
          '',
        ].join('\n'),
        'styles/first/.gitkeep': '',
        'styles/partials/_theme.scss': '$c: dark;\n',
        'styles/main.scss': "@use 'theme';\na { content: theme.$c; }\n",
        'test/sass.test.js': "import css from '../styles/main.scss?inline';\ntest('t', () => { expect(css).toContain('dark'); });\n",
      },
    });
    dirs.push(repo);
    sass.copyInto(repo);

    const rec = recordFixture(repo).file.records.find((r) => r.test === 'test/sass.test.js')!;
    const keys = rec.closure.map(([key]) => key);
    expect(keys).toContain('f:styles/partials/_theme.scss');
    // A partial added to the earlier load path would win, so its absence or that folder is in the record.
    expect(keys.some((key) => key === 'f:styles/first/_theme.scss' || key === 'd:styles/first')).toBe(true);
    expect(rec.flags).toEqual([]);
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
      installed: true,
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
    const repo = fixtureRepo('plugin-reads', { installed: true });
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

describe("the project's own extensions", () => {
  const closureWith = (extensions: readonly string[]): readonly string[] => {
    const repo = fixtureRepo('gap-workspace', {
      installed: true,
      extra: {
        'fixture.config.js':
          `export default { resolve: { extensions: ${JSON.stringify(extensions)} }, test: { globals: true, dir: 'test', include: ['**/*.test.js'] } };\n`,
        'src/deep/c.js': "export const c = 'one';\n",
        'test/uses-third.test.js': "import { c } from '../src/deep/c';\ntest('t', () => { expect(c).toBe('one'); });\n",
      },
    });
    try {
      const rec = recordFixture(repo).file.records.find((r) => r.test === 'test/uses-third.test.js')!;
      expect(rec.flags).toEqual([]);
      return rec.closure.map(([key]) => key);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  };

  // Vite 8 tries them inside Rolldown, where no event shows it.
  it('holds the file that an earlier one of them would find', { timeout: 120_000 }, () => {
    expect(closureWith(['.web.js', '.js'])).toContain('f:src/deep/c.web.js');
  });

  it("adds nothing for a list of Vite's own ones, whose places the static resolver tries", { timeout: 120_000 }, () => {
    const closure = closureWith(['.js', '.mjs', '.ts', '.json']);
    expect(closure).toContain('r:src/deep/c');
    expect(closure).not.toContain('f:src/deep/c.json');
  });
});

// The package `third` loads a workspace member by name, which it does not declare. What chose the member's file
// must be in the record: each `holds` names a node that an edit changes when it makes `third` load another file
// (DECISIONS 67). The search for test files reads `test/` alone, so it lists none of the member's folders.
describe('gap 1: what chose the file of a workspace member', () => {
  interface Case {
    readonly name: string;
    readonly member: object;
    readonly files: Readonly<Record<string, string>>;
    readonly holds: readonly string[];
    /** The text of `third`; `require('member')` without it. */
    readonly third?: string;
    /** The name `third` imports as an ES module, which makes it one. */
    readonly esm?: string;
    readonly remove?: readonly string[];
    readonly links?: Readonly<Record<string, string>>;
  }

  const VALUE = { json: '"one"\n', cjs: "module.exports = 'one';\n" };
  const MEMBER = 'f:packages/member/package.json';
  const THIRD = 'node_modules/third/index.js';
  const AWAITS_THIRD =
    "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\ntest('t', async () => { expect((await require('third')).default).toBe('one'); });\n";
  const PNPM_LOCK = [
    "lockfileVersion: '9.0'",
    '',
    'settings:',
    '  autoInstallPeers: true',
    '  excludeLinksFromLockfile: false',
    '',
    'importers:',
    '',
    '  .:',
    '    dependencies:',
    '      third:',
    '        specifier: ^1.0.0',
    '        version: 1.0.0',
    '',
    '  packages/member: {}',
    '',
    'packages:',
    '',
    '  third@1.0.0:',
    '    resolution: {integrity: sha512-AAAA==}',
    '',
    'snapshots:',
    '',
    '  third@1.0.0: {}',
    '',
  ].join('\n');

  it.concurrent.each<Case>([
    {
      name: 'a JSON entry',
      member: { main: 'a.json' },
      files: { 'packages/member/a.json': VALUE.json },
      holds: [MEMBER],
    },
    {
      name: 'a JSON file behind exports, imported as an ES module',
      member: { type: 'module', exports: { './d.json': './d.json' } },
      files: { 'packages/member/d.json': VALUE.json },
      esm: 'member/d.json',
      holds: [MEMBER],
    },
    {
      name: 'an entry without an extension, JSON',
      member: { main: './a' },
      files: { 'packages/member/a.json': VALUE.json },
      holds: ['d:packages/member'],
    },
    {
      name: 'an entry without an extension, script',
      member: { main: './a' },
      files: { 'packages/member/a.js': VALUE.cjs, 'packages/member/tsconfig.json': '{}\n' },
      holds: ['d:packages/member'],
    },
    {
      name: 'an entry that is a folder',
      member: { main: './lib' },
      files: {
        'packages/member/lib/index.js': VALUE.cjs,
        'packages/member/lib/package.json': '{}\n',
        'packages/member/tsconfig.json': '{}\n',
      },
      holds: [MEMBER, 'd:packages/member', 'd:packages/member/lib'],
    },
    {
      // Node looks for it from the link, so it finds the one of `node_modules/other`.
      name: 'an entry outside the member',
      member: { main: '../other/a.js' },
      files: {
        'packages/other/a.js': VALUE.cjs,
        'packages/other/package.json': '{"name":"other","version":"1.0.0"}\n',
        'package-lock.json': `${JSON.stringify({
          name: 'gap-workspace',
          version: '1.0.0',
          lockfileVersion: 3,
          packages: {
            '': { name: 'gap-workspace', version: '1.0.0', workspaces: ['packages/*'] },
            'node_modules/member': { resolved: 'packages/member', link: true },
            'node_modules/other': { resolved: 'packages/other', link: true },
            'node_modules/third': { version: '1.0.0', integrity: 'sha512-AAAA==' },
            'packages/member': { version: '1.0.0' },
            'packages/other': { version: '1.0.0' },
          },
        })}\n`,
      },
      links: { 'node_modules/member': 'packages/member', 'node_modules/other': 'packages/other' },
      holds: [MEMBER],
    },
    {
      name: 'a folder of the member that points at another one',
      member: { main: './index.js' },
      files: { 'packages/member/server/package.json': '{"main":"../src/a.json"}\n', 'packages/member/src/a.json': VALUE.json },
      third: "module.exports = require('member/server');\n",
      holds: ['f:packages/member/server/package.json'],
    },
    {
      // The member's own test imports the file through Vite, in the same run.
      name: 'a file that another test imports',
      member: { type: 'module', exports: { './d.json': './d.json' } },
      files: {
        'packages/member/d.json': VALUE.json,
        'test/member.test.js': "import value from '../packages/member/d.json';\ntest('own', () => { expect(value).toBe('one'); });\n",
      },
      esm: 'member/d.json',
      holds: [MEMBER],
    },
    {
      name: 'a script that another test imports',
      member: { type: 'module', exports: './lib/a.js' },
      files: {
        'packages/member/lib/a.js': "export default 'one';\n",
        'packages/member/lib/package.json': '{"type":"module"}\n',
        'test/member.test.js': "import value from '../packages/member/lib/a.js';\ntest('own', () => { expect(value).toBe('one'); });\n",
      },
      esm: 'member',
      holds: [MEMBER],
    },
    {
      name: 'a file of the member that is not there',
      member: { main: './index.js' },
      files: { 'packages/member/lib/other.js': VALUE.cjs },
      third: "let value = 'one';\ntry { value = require('member/plugin'); } catch {}\nmodule.exports = value;\n",
      holds: [MEMBER, 'd:packages/member', 'd:packages/member/lib'],
    },
    {
      name: 'a file at a path that is not there',
      member: { main: './index.js' },
      files: {},
      third: "let value = 'one';\ntry { value = require(process.cwd() + '/tool/x.config.js'); } catch {}\nmodule.exports = value;\n",
      holds: ['d:tool'],
    },
    {
      name: 'a file that a package looks for from another folder',
      member: { main: './index.js' },
      files: {},
      third: "let value = 'one';\ntry { value = require(require.resolve('./tool/x.config.js', { paths: [process.cwd()] })); } catch {}\nmodule.exports = value;\n",
      holds: ['d:tool'],
    },
    {
      name: 'a file of the member that an import does not find',
      member: { type: 'module', exports: './index.js' },
      files: {
        'packages/member/plugin.js': "export default 'two';\n",
        'node_modules/third/index.js':
          "let value = 'one';\ntry { value = (await import('member/plugin')).default; } catch {}\nexport default value;\n",
      },
      esm: 'member',
      holds: [MEMBER, 'd:packages/member'],
    },
    {
      name: 'a file that an import does not find at a path',
      member: { type: 'module', exports: './index.js' },
      files: {
        'node_modules/third/index.js':
          "let value = 'one';\ntry { value = (await import(new URL('../../tool/x.config.js', import.meta.url).href)).default; } catch {}\nexport default value;\n",
      },
      esm: 'member',
      holds: ['d:tool'],
    },
    {
      name: 'a script imported by generated code',
      member: { type: 'module', exports: './lib/a.js' },
      files: { 'packages/member/lib/a.js': "export default 'one';\n", 'test/uses-third.test.js': AWAITS_THIRD },
      third: "module.exports = new Function('u', 'return import(u)')('member');\n",
      holds: ['f:packages/member/lib/a.js', MEMBER],
    },
    {
      name: 'a JSON file imported by generated code',
      member: { type: 'module', exports: { './d.json': './d.json' } },
      files: { 'packages/member/d.json': VALUE.json, 'test/uses-third.test.js': AWAITS_THIRD },
      third: "module.exports = new Function('u', 'return import(u, { with: { type: \"json\" } })')('member/d.json');\n",
      holds: ['f:packages/member/d.json', MEMBER],
    },
    {
      name: 'an import that finds a file it cannot load',
      member: { type: 'module', main: './src/index.tsx' },
      files: {
        'packages/member/src/index.tsx': "export default 'two';\n",
        'packages/member/src/package.json': '{"type":"module"}\n',
        [THIRD]: "let value = 'one';\ntry { value = (await import('member')).default; } catch {}\nexport default value;\n",
      },
      esm: 'member',
      holds: [MEMBER],
    },
    {
      name: 'a file that import.meta.resolve finds, and a package reads',
      member: { type: 'module', exports: { './page': './a.yaml' } },
      files: {
        'packages/member/a.yaml': 'one',
        [THIRD]: "import fs from 'node:fs';\nexport default fs.readFileSync(new URL(import.meta.resolve('member/page')), 'utf8');\n",
      },
      esm: 'member',
      holds: [MEMBER],
    },
    {
      name: 'a file that import.meta.resolve finds, and nothing reads',
      member: { type: 'module', exports: { './page': './lib/one.js' } },
      files: {
        'packages/member/lib/one.js': '',
        'packages/member/lib/package.json': '{"type":"module"}\n',
        [THIRD]: "export default import.meta.resolve('member/page').split('/').at(-1).slice(0, 3);\n",
      },
      esm: 'member',
      holds: [MEMBER],
    },
    {
      // How a config loader asks: from a path of the working directory, where there need be no file.
      name: 'a file found from the working directory',
      member: { exports: { './page': './a.yaml' } },
      files: { 'packages/member/a.yaml': 'one' },
      third:
        "const { createRequire } = require('node:module');\nconst path = createRequire(process.cwd() + '/noop.js').resolve('member/page');\nmodule.exports = require('node:fs').readFileSync(path, 'utf8');\n",
      holds: [MEMBER],
    },
    {
      name: 'an entry that names no file, with an index.js beside it',
      member: { main: './lib/main.js' },
      files: { 'packages/member/index.js': VALUE.cjs, 'packages/member/lib/other.js': '' },
      holds: ['d:packages/member/lib'],
    },
    {
      name: 'a folder whose entry names no file',
      member: { main: './index.js' },
      files: { 'tool/package.json': '{"main":"./lib/main.js"}\n', 'tool/lib/other.js': '' },
      third: "let value = 'one';\ntry { value = require(process.cwd() + '/tool'); } catch {}\nmodule.exports = value;\n",
      holds: ['d:tool/lib'],
    },
    {
      name: 'a missing file of a member linked under another name',
      member: { main: './index.js' },
      files: {
        'package-lock.json': `${JSON.stringify({
          name: 'gap-workspace',
          version: '1.0.0',
          lockfileVersion: 3,
          packages: {
            '': { name: 'gap-workspace', version: '1.0.0', dependencies: { other: 'file:packages/member' } },
            'node_modules/other': { resolved: 'packages/member', link: true },
            'node_modules/third': { version: '1.0.0', integrity: 'sha512-AAAA==' },
            'packages/member': { name: 'member', version: '1.0.0' },
          },
        })}\n`,
      },
      third: "let value = 'one';\ntry { value = require('other/plugin'); } catch {}\nmodule.exports = value;\n",
      links: { 'node_modules/other': 'packages/member' },
      holds: ['d:packages/member'],
    },
    {
      // CommonJS code keeps a native import() this way. V8 gives such code no address, and Node says its file asked.
      name: 'a missing file that generated code of the repository imports',
      member: { main: './index.js' },
      files: {
        'tools/load.cjs':
          "const { pathToFileURL } = require('node:url');\nconst load = new Function('url', 'return import(url)');\nmodule.exports = async () => {\n  try { return (await load(pathToFileURL(process.cwd() + '/conf/local.mjs').href)).default; } catch { return 'one'; }\n};\n",
        'test/uses-third.test.js':
          "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\ntest('t', async () => { expect(await require('../tools/load.cjs')()).toBe('one'); });\n",
      },
      holds: ['d:conf'],
    },
    {
      // Node looks from the working directory for a script that names no file.
      name: 'a missing file that a node:vm script imports',
      member: { main: './index.js' },
      files: {
        'tools/load.cjs':
          "const vm = require('node:vm');\nmodule.exports = async () => {\n  const script = new vm.Script(\"import('./conf/local.mjs')\", { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });\n  try { return (await script.runInThisContext()).default; } catch { return 'one'; }\n};\n",
        'test/uses-third.test.js':
          "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\ntest('t', async () => { expect(await require('../tools/load.cjs')()).toBe('one'); });\n",
      },
      holds: ['d:conf'],
    },
    {
      name: 'a file loaded from globalSetup',
      member: { main: 'a.json' },
      files: {
        'packages/member/a.json': VALUE.json,
        'setup.js': "import third from 'third';\nexport default () => { process.env.THIRD = third; };\n",
        'fixture.config.js':
          "export default { test: { globals: true, dir: 'test', include: ['**/*.test.js'], globalSetup: ['./setup.js'] } };\n",
        'test/uses-third.test.js': "test('t', () => { expect(process.env.THIRD).toBe('one'); });\n",
      },
      holds: [MEMBER],
    },
    {
      name: 'a pnpm workspace',
      member: { main: 'a.json' },
      files: {
        'packages/member/a.json': VALUE.json,
        'package.json': '{"name":"gap-workspace","version":"1.0.0","private":true,"dependencies":{"third":"^1.0.0"}}\n',
        'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
        'pnpm-lock.yaml': PNPM_LOCK,
      },
      remove: ['package-lock.json'],
      links: {
        'node_modules/third': 'node_modules/.pnpm/third@1.0.0/node_modules/third',
        // Where pnpm puts what no package declares, workspace members included.
        'node_modules/.pnpm/node_modules/member': 'packages/member',
      },
      holds: [MEMBER],
    },
  ])('$name', { timeout: 120_000 }, async ({ member, files, holds, third, esm, remove, links }) => {
    const at = links?.['node_modules/third'] ?? 'node_modules/third';
    const repo = fixtureRepo('gap-workspace', {
      remove: ['packages/member/index.js', ...(remove ?? [])],
      extra: {
        [`${at}/package.json`]: `${JSON.stringify({ name: 'third', version: '1.0.0', ...(esm === undefined ? { main: 'index.js' } : { type: 'module', exports: './index.js' }) })}\n`,
        [`${at}/index.js`]:
          esm === undefined
            ? (third ?? "module.exports = require('member');\n")
            : `import value from '${esm}'${esm.endsWith('.json') ? " with { type: 'json' }" : ''};\nexport default value;\n`,
        'packages/member/package.json': `${JSON.stringify({ name: 'member', version: '1.0.0', ...member })}\n`,
        'fixture.config.js': "export default { test: { globals: true, dir: 'test', include: ['**/*.test.js'] } };\n",
        'test/uses-third.test.js':
          esm === undefined
            ? "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\ntest('t', () => { expect(require('third')).toBe('one'); });\n"
            : "import value from 'third';\ntest('t', () => { expect(value).toBe('one'); });\n",
        ...files,
      },
      links: links ?? { 'node_modules/member': 'packages/member' },
    });
    try {
      const file = await recordConcurrently(repo);
      const rec = file.records.find((r) => r.test === 'test/uses-third.test.js')!;
      expect(rec.closure.map(([key]) => key)).toEqual(expect.arrayContaining([...holds]));
      expect(rec.flags).toEqual([]);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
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
    const repo = fixtureRepo('caller-rule', { installed: true, extra: { ...extra, ...shape.files } });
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

  // `vite-node` is Vitest's only on Vitest 3, and only as Vitest's own server (DECISIONS 66 item 17).
  it('the Vite server as other code takes it from project.vitenode', { timeout: 120_000 }, () => {
    const setup = 'async (project) => { const server = project.vitenode ? project.vitenode.server : project.vite; put((await server.transformRequest(theme, { ssr: true })).code); }';
    expect(closureOfOther(recordShape({ name: 'held', setup }))).toContain('f:src/theme.js');
  });

  it("a vite-node server that a plugin runs over Vitest's Vite server", { timeout: 120_000 }, (context) => {
    const viteNode = packageDir('vite-node');
    if (viteNode === null) {
      context.skip('vite-node is not installed beside this Vitest');
      return;
    }
    const server = JSON.stringify(pathToFileURL(join(viteNode, 'dist', 'server.mjs')).href);
    const plugin = `{ name: 'p', configureServer(s) { globalThis.server = s; }, async transform(code) { if (code.includes('__THEME__')) { const { ViteNodeServer } = await import(${server}); const r = await new ViteNodeServer(globalThis.server).transformRequest(theme); return code.replace('__THEME__', r.code.includes('dark') ? 'dark' : 'none'); } } }`;
    expect(closureOfOther(recordShape({ name: 'vite-node', plugin }))).toContain('f:src/theme.js');
  });

  it("a vite-node server that other code makes from Vitest's own", { timeout: 120_000 }, (context) => {
    const viteNode = packageDir('vite-node');
    if (viteNode === null) {
      context.skip('vite-node is not installed beside this Vitest');
      return;
    }
    const server = JSON.stringify(pathToFileURL(join(viteNode, 'dist', 'server.mjs')).href);
    const setup = `async (project) => { const { ViteNodeServer } = await import(${server}); put((await new ViteNodeServer(project.vitenode.server).transformRequest(theme)).code); }`;
    expect(closureOfOther(recordShape({ name: 'vite-node-own', setup }))).toContain('f:src/theme.js');
  });

  it('leaves src/theme.js out, with no flag, when nothing reads it for that test', { timeout: 120_000 }, () => {
    const file = recordShape({ name: 'nothing', setup: "() => { process.env.THEME = 'dark'; }" });
    expect(closureOfOther(file)).not.toContain('f:src/theme.js');
    expect(file.records.map((r) => r.flags)).toEqual([[], []]);
  });
});

// Code that reads in native code leaves no event, so its scope is flagged (DECISIONS 66 item 17). The
// lockfile lists the packages: without it each record is flagged for the package, which hides the result.
describe('native readers: a file that native code opens is in the record or the record is flagged', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0, dirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  interface Native {
    readonly name: string;
    /** Packages the shape imports; it is skipped where the Vitest under test has none. */
    readonly packages?: readonly string[];
    readonly files: Readonly<Record<string, string>>;
  }

  const vitePackage = createRequire(fs.realpathSync.native(vitestBin())).resolve('vite/package.json');
  const viteMajor = Number((JSON.parse(fs.readFileSync(vitePackage, 'utf8')) as { version: string }).version.split('.')[0]);

  const CONFIG = 'fixture.config.js';
  const config = (test: string, rest = ''): string => `export default { test: { globals: true${test} }${rest} };\n`;
  const PLAIN_OTHER = "export const other = process.env.THEME ?? 'dark';\n";

  /** `setup.js` as the config's `globalSetup`, which puts `text` into the environment. */
  const setup = (head: string, body: string): Record<string, string> => ({
    'src/other.js': PLAIN_OTHER,
    [CONFIG]: config(", globalSetup: ['./setup.js']"),
    'setup.js': `import path from 'node:path';\n${head}\nconst theme = path.resolve('src/theme.js');\nexport default async () => { ${body} process.env.THEME = String(text).includes('dark') ? 'dark' : 'none'; };\n`,
  });
  /** A plugin whose transform of `src/other.js` puts `text` into it. */
  const plugin = (head: string, body: string): Record<string, string> => ({
    'src/other.js': "export const other = '__THEME__';\n",
    [CONFIG]: `import path from 'node:path';\n${head}\nconst theme = path.resolve('src/theme.js');\n${config('', `, plugins: [{ name: 'p', async transform(code) { if (code.includes('__THEME__')) { ${body} return code.replace('__THEME__', String(text).includes('dark') ? 'dark' : 'none'); } } }]`)}`,
  });
  const inTest = (head: string, body: string): Record<string, string> => ({
    'src/other.js': PLAIN_OTHER,
    [CONFIG]: config(''),
    'test/other.test.js': `import path from 'node:path';\nimport { other } from '../src/other.js';\n${head}\nconst theme = path.resolve('src/theme.js');\ntest('other', async () => { ${body} expect(String(text) + other).toContain('dark'); });\n`,
  });

  const esbuild = [
    "import { build } from 'esbuild';",
    'const r = await build({ entryPoints: [theme], bundle: true, write: false }); const text = r.outputFiles[0].text;',
  ] as const;
  const rolldown = [
    "import { rolldown } from 'rolldown';",
    "const b = await rolldown({ input: theme }); const text = (await b.generate({ format: 'esm' })).output[0].code; await b.close();",
  ] as const;

  function record(shape: Native): { readonly skipped: true } | { readonly skipped: false; readonly file: RecordsFile } {
    const installed = installedPackages(shape.packages ?? []);
    if (installed === null) {
      return { skipped: true };
    }
    const repo = fixtureRepo('caller-rule', { installed: true, extra: { ...installed.files, 'src/other.js': PLAIN_OTHER, ...shape.files } });
    dirs.push(repo);
    installed.copyInto(repo);
    return { skipped: false, file: recordFixture(repo).file };
  }

  const other = (file: RecordsFile): RecordsFile['records'][number] => file.records.find((r) => r.test === 'test/other.test.js')!;

  it.for<Native & { readonly flag: string | RegExp }>([
    { name: 'an esbuild build in globalSetup', packages: ['esbuild'], files: setup(...esbuild), flag: 'esbuild' },
    { name: 'an esbuild build in a plugin', packages: ['esbuild'], files: plugin(...esbuild), flag: 'esbuild' },
    {
      name: 'an esbuild build with stdin contents',
      packages: ['esbuild'],
      files: setup(
        "import { build } from 'esbuild';",
        "const r = await build({ stdin: { contents: \"export * from './src/theme.js'\", resolveDir: '.' }, bundle: true, write: false, format: 'esm' }); const text = r.outputFiles[0].text;",
      ),
      flag: 'esbuild',
    },
    {
      name: 'an esbuild build of the config file that injects another file',
      packages: ['esbuild'],
      files: {
        'src/side.js': "globalThis.side = 'dark';\n",
        ...setup(
          "import { build } from 'esbuild';",
          "const r = await build({ entryPoints: [path.resolve('fixture.config.js')], inject: [path.resolve('src/side.js')], bundle: true, write: false, platform: 'node' }); const text = r.outputFiles[0].text;",
        ),
      },
      flag: 'esbuild',
    },
    { name: 'a Rolldown build in globalSetup', packages: ['rolldown'], files: setup(...rolldown), flag: 'rolldown' },
    { name: 'a Rolldown build in a plugin', packages: ['rolldown'], files: plugin(...rolldown), flag: 'rolldown' },
    { name: 'a Rolldown build in a test', packages: ['rolldown'], files: inTest(...rolldown), flag: /^@rolldown\/binding-/ },
    {
      name: "Rolldown's resolver in a plugin",
      packages: ['rolldown'],
      files: plugin(
        "import { ResolverFactory } from 'rolldown/experimental';",
        "const r = new ResolverFactory({ extensions: ['.local.js', '.js'] }).sync(path.resolve('src'), './theme'); const text = r.path.endsWith('theme.js') ? 'dark' : 'none';",
      ),
      flag: 'rolldown',
    },
    {
      name: "a plugin's own copy of Vite's resolver",
      packages: ['rolldown'],
      files: plugin(
        "import { viteResolvePlugin } from 'rolldown/experimental';",
        "viteResolvePlugin({ resolveOptions: { isBuild: false, isBundled: false, isProduction: false, asSrc: true, preferRelative: false, root: path.resolve('.'), scan: false, mainFields: ['main'], conditions: [], externalConditions: [], extensions: ['.local.js', '.js'], tryIndex: true, preserveSymlinks: false, tsconfigPaths: false }, environmentConsumer: 'server', environmentName: 'ssr', convertExternalRequire: false, builtins: [], external: [], noExternal: [], dedupe: [], disableCache: true, legacyInconsistentCjsInterop: false, resolveSubpathImports: () => undefined }); const text = 'dark';",
      ),
      flag: 'rolldown',
    },
    {
      name: 'an unreadable tsconfig.json',
      packages: ['rolldown'],
      files: {
        'src/other.js': "export { other } from './typed.ts';\n",
        'src/typed.ts': "export const other: string = 'dark';\n",
        'src/tsconfig.json': '{}\n',
        'tsconfig.json': '{ "extends": \n',
        [CONFIG]: config(''),
      },
      flag: 'rolldown',
    },
    {
      name: 'node:sqlite in a test',
      files: inTest(
        "import { createRequire } from 'node:module';\nconst { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');",
        "const db = new DatabaseSync(':memory:'); db.close(); const text = 'dark';",
      ),
      flag: 'node:sqlite',
    },
  ])('flags $name', { timeout: 120_000 }, (shape, context) => {
    const result = record(shape);
    if (result.skipped) {
      context.skip(`${shape.packages!.join(', ')} is not installed beside this Vite`);
      return;
    }
    const details = other(result.file).flags.filter(([kind]) => kind === 'native-read').map(([, detail]) => detail);
    expect(details).toContainEqual(typeof shape.flag === 'string' ? shape.flag : expect.stringMatching(shape.flag));
  });

  it('holds the file process.loadEnvFile reads in a test', { timeout: 120_000 }, () => {
    const result = record({
      name: 'loadEnvFile',
      files: {
        'conf/theme.env': 'THEME_X=dark\n',
        ...inTest('', "process.loadEnvFile(path.resolve('conf/theme.env')); const text = process.env.THEME_X;"),
      },
    });
    const rec = other((result as { readonly file: RecordsFile }).file);
    expect(rec.closure.map(([k]) => k)).toContain('f:conf/theme.env');
    expect(rec.flags).toEqual([]);
  });

  // Vite 8 has Rolldown look for a module's tsconfig.json; Vite 6 reads it through `fs`. Both hold every file.
  const APP_OPTIONS = '"compilerOptions": { "composite": true, "useDefineForClassFields": false }';
  const SOLUTION = {
    'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.node.json" }] }\n',
    'tsconfig.app.json': `{ "extends": "./conf/shared.json", ${APP_OPTIONS}, "include": ["src"] }\n`,
    'tsconfig.node.json': '{ "compilerOptions": { "composite": true }, "include": ["vite.config.ts"] }\n',
    'conf/shared.json': '{ "compilerOptions": { "target": "ES2020" } }\n',
  };
  const TS_OTHER = {
    'src/other.js': "export { other } from './typed.ts';\n",
    'src/typed.ts': "class Base {}\nexport class Typed extends Base { field?: string; }\nexport const other: string = 'dark';\n",
  };
  it.for<Native & { readonly holds: readonly string[] }>([
    { name: "the solution that Vite's template makes", files: { ...TS_OTHER, ...SOLUTION, [CONFIG]: config('') }, holds: Object.keys(SOLUTION) },
    {
      name: 'a configuration above one that leaves the module out',
      files: {
        ...TS_OTHER,
        'src/tsconfig.json': '{ "include": ["lib"] }\n',
        'tsconfig.json': '{ "extends": "./conf/shared.json", "include": ["src"] }\n',
        'conf/shared.json': SOLUTION['conf/shared.json'],
        [CONFIG]: config(''),
      },
      holds: ['src/tsconfig.json', 'tsconfig.json', 'conf/shared.json'],
    },
    ...(viteMajor === 6
      ? []
      : [
          {
            name: 'the file that the tsconfig option names',
            files: { ...TS_OTHER, 'conf/ts.json': '{ "extends": "./shared.json" }\n', 'conf/shared.json': SOLUTION['conf/shared.json'], [CONFIG]: config('', ", tsconfig: 'conf/ts.json'") },
            holds: ['conf/ts.json', 'conf/shared.json'],
          },
          {
            name: 'the one a plugin has Rolldown look for',
            packages: ['rolldown'],
            files: {
              'conf/tsconfig.json': '{ "extends": "./shared.json" }\n',
              'conf/shared.json': SOLUTION['conf/shared.json'],
              ...plugin("import { transformSync } from 'rolldown/utils';", "const text = transformSync(path.resolve('conf/x.ts'), \"export const a = 'dark'\", {}).code;"),
            },
            holds: ['conf/tsconfig.json', 'conf/shared.json'],
          },
          {
            name: 'the ones that tsconfigPaths searches for a JavaScript module',
            files: { ...SOLUTION, [CONFIG]: config('', ', resolve: { tsconfigPaths: true }') },
            holds: Object.keys(SOLUTION),
          },
        ]),
  ])('holds a TypeScript configuration, with no flag: $name', { timeout: 120_000 }, (shape, context) => {
    const result = record(shape);
    if (result.skipped) {
      context.skip(`${shape.packages!.join(', ')} is not installed beside this Vite`);
      return;
    }
    const rec = other(result.file);
    expect(rec.closure.map(([k]) => k)).toEqual(expect.arrayContaining(shape.holds.map((name) => `f:${name}`)));
    expect(rec.flags).toEqual([]);
  });

  // The configuration bundle is the one build an ordinary run makes: Vite's own, through esbuild or Rolldown.
  const HELPER = { 'conf/helper.js': "export const name = 'helper';\n" };
  const useHelper = "import { name } from './conf/helper.js';\n";
  it.for<Native>([
    { name: 'nothing but a config file', files: { [CONFIG]: config('') } },
    { name: 'a config file that imports another', files: { ...HELPER, [CONFIG]: `${useHelper}${config('', ', define: { NAME: JSON.stringify(name) }')}` } },
    {
      name: 'a config in TypeScript',
      files: {
        'conf/helper.ts': "export const name: string = 'helper';\n",
        [CONFIG]: "export { default } from './fixture.config.ts';\n",
        'fixture.config.ts': `import { name } from './conf/helper.ts';\nexport default { test: { globals: true }, define: { NAME: JSON.stringify(name) } };\n`,
      },
    },
    {
      name: 'two projects with config files of their own',
      files: {
        ...HELPER,
        // Only the root's configuration imports this one, and no project reports it.
        'conf/root.js': "export const name = 'root';\n",
        [CONFIG]: `${useHelper.replace('helper', 'root')}export default { define: { NAME: JSON.stringify(name) }, test: { projects: ['./p/vite.a.config.js', './p/vite.b.config.js'] } };\n`,
        'vitest.workspace.js': "export default ['./p/vite.a.config.js', './p/vite.b.config.js'];\n",
        'p/vite.a.config.js': `import path from 'node:path';\n${useHelper.replace('./', '../')}export default { define: { NAME: JSON.stringify(name) }, test: { name: 'a', root: path.resolve(import.meta.dirname, '..'), globals: true, include: ['test/other.test.js'] } };\n`,
        'p/vite.b.config.js': `import path from 'node:path';\nexport default { test: { name: 'b', root: path.resolve(import.meta.dirname, '..'), globals: true, include: ['test/theme.test.js'] } };\n`,
      },
    },
    {
      name: 'a project that extends another config file',
      files: {
        ...HELPER,
        [CONFIG]: "export default { test: { projects: [{ extends: './p/vite.base.config.js', test: { name: 'a', include: ['test/*.test.js'] } }] } };\n",
        'vitest.workspace.js': "export default [{ extends: './p/vite.base.config.js', test: { name: 'a', include: ['test/*.test.js'] } }];\n",
        'p/vite.base.config.js': `${useHelper.replace('./', '../')}export default { define: { NAME: JSON.stringify(name) }, test: { globals: true } };\n`,
      },
    },
    {
      name: 'esbuild and Rolldown used on text alone',
      packages: viteMajor === 6 ? ['esbuild'] : ['rolldown'],
      files: plugin(
        viteMajor === 6 ? "import { transform } from 'esbuild';" : "import { parseAst } from 'rolldown/parseAst';",
        viteMajor === 6 ? "const text = (await transform(\"const a = 'dark'\")).code;" : "const text = JSON.stringify(parseAst(\"const a = 'dark'\"));",
      ),
    },
  ])('leaves an ordinary project unflagged: $name', { timeout: 120_000 }, (shape, context) => {
    const result = record(shape);
    if (result.skipped) {
      context.skip(`${shape.packages!.join(', ')} is not installed beside this Vite`);
      return;
    }
    expect(result.file.records.flatMap((r) => r.flags)).toEqual([]);
    expect(result.file.records.length).toBeGreaterThanOrEqual(2);
    // What a configuration file imports is in the record of each test it configures.
    for (const helper of Object.keys(shape.files).filter((name) => name.startsWith('conf/'))) {
      expect(other(result.file).closure.map(([k]) => k)).toContain(`f:${helper}`);
    }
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
      installed: true,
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
