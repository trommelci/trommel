import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { parseRecords, type RecordsFile, type TestRecord } from '@trommel/core';

import { cleanEnv } from './helpers/clean-env.ts';
import { fixtureRepo } from './helpers/fixture-repo.ts';
import { packageDir } from './helpers/installed.ts';
import { vitestBin, vitestVersion } from './helpers/vitest-bin.ts';

const CLI_MAIN = resolve(import.meta.dirname, '..', '..', 'cli', 'src', 'main.ts');

interface Recorded {
  readonly status: number | null;
  readonly output: string;
  readonly file: RecordsFile | null;
}

function record(repo: string, args: readonly string[] = []): Recorded {
  const res = spawnSync(
    process.execPath,
    [CLI_MAIN, 'record', '--', 'node', vitestBin(), 'run', '--config', 'fixture.config.js', ...args],
    { cwd: repo, env: cleanEnv(), encoding: 'utf8' },
  );
  const path = join(repo, '.trommel', 'records.json');
  const file = fs.existsSync(path) ? parseRecords(fs.readFileSync(path, 'utf8')) : null;
  return { status: res.status, output: `${res.stderr}\n${res.stdout}`, file };
}

interface Case {
  readonly name: string;
  /** The body of the test, in which `data('x')` is `data/<name>/x`, relative to the root. */
  readonly code: string;
  /** Before the test. */
  readonly head?: string;
  /** Files of the repository; `data/` stands for the case's own folder there. */
  readonly files?: Readonly<Record<string, string>>;
  /** Nodes the record must hold, `data/` as above. */
  readonly holds?: readonly string[];
  /** Nodes it must not hold. */
  readonly leaves?: readonly string[];
  /** Its flags; none by default. */
  readonly flags?: readonly (readonly [string, string])[];
}

// Each is a test file of one recorded run. All pass without the recorder.
const CASES: readonly Case[] = [
  // What a test may do to its own process.
  {
    name: 'env',
    code: `
      process.env.A1 = 'x'; process.env.A1 = 'y'; expect(process.env.A1).toBe('y');
      const path = process.env.PATH; process.env.PATH = path; expect(process.env.PATH).toBe(path);
      const mode = process.env.NODE_ENV; process.env.NODE_ENV = 'production'; process.env.NODE_ENV = mode;
      Object.assign(process.env, { NODE_ENV: 'test', A2: 1 }); expect(process.env.A2).toBe('1');
      vi.stubEnv('NODE_ENV', 'production'); expect(process.env.NODE_ENV).toBe('production'); vi.unstubAllEnvs();
      expect(process.env.NODE_ENV).toBe('test');
      delete process.env.A1; expect('A1' in process.env).toBe(false); process.env.A1 = 'z';
      expect(Object.keys(process.env)).toContain('A1'); expect({ ...process.env }.A1).toBe('z');`,
  },
  {
    name: 'env-replaced',
    head: "import { value } from '../data/env-replaced/value.js';",
    code: "process.env = { ONLY: 'this' }; expect(value).toBe('dark');",
    files: { 'data/value.js': "export const value = 'dark';\n" },
    holds: ['f:data/value.js'],
  },
  {
    name: 'fake-timers',
    code: `
      const text = fs.readFileSync(data('store.json'), 'utf8');
      vi.useFakeTimers(); fs.writeFileSync(data('store.json'), text); vi.useRealTimers();`,
    files: { 'data/store.json': '{}\n' },
    holds: ['f:data/store.json'],
  },
  {
    name: 'mocked-clock',
    code: `
      const spy = vi.spyOn(process.hrtime, 'bigint').mockReturnValueOnce(0n).mockReturnValueOnce(5_000_000n);
      const start = process.hrtime.bigint(); fs.readFileSync(data('a.txt')); expect(process.hrtime.bigint() - start).toBe(5_000_000n);
      expect(spy).toHaveBeenCalledTimes(2);`,
    files: { 'data/a.txt': 'dark\n' },
    holds: ['f:data/a.txt'],
  },
  {
    name: 'mocked-cwd',
    code: `
      const root = process.cwd();
      const spy = vi.spyOn(process, 'cwd').mockReturnValue(path.join(root, 'data/mocked-cwd/sub'));
      expect(fs.readFileSync(data('a.txt'), 'utf8')).toBe('dark\\n');
      expect(spy).not.toHaveBeenCalled();
      expect(path.basename(fs.realpathSync('b.txt'))).toBe('b.txt'); expect(spy).toHaveBeenCalledTimes(1);`,
    files: { 'data/a.txt': 'dark\n', 'data/sub/b.txt': '' },
    holds: ['f:data/a.txt', 'f:data/sub/b.txt'],
  },
  {
    name: 'mocked-platform',
    code: `
      const own = Object.getOwnPropertyDescriptor(process, 'platform');
      Object.defineProperty(process, 'platform', { ...own, value: process.platform === 'win32' ? 'linux' : 'win32' });
      fs.readFileSync(data('a.txt')); Object.defineProperty(process, 'platform', own);`,
    files: { 'data/a.txt': 'dark\n' },
    holds: ['f:data/a.txt'],
  },
  {
    name: 'stubbed-url',
    code: `
      vi.stubGlobal('URL', { createObjectURL: vi.fn() });
      const fd = fs.openSync(data('out.txt'), 'w'); fs.writeFileSync(fd, 'x'); fs.closeSync(fd);
      fs.readFileSync(Buffer.from(data('a.txt')));`,
    files: { 'data/a.txt': 'dark\n' },
    holds: ['f:data/a.txt'],
  },
  // How a path or a callback may be given.
  {
    name: 'path-forms',
    head: "import { pathToFileURL } from 'node:url';",
    code: `
      fs.readFileSync(new Uint8Array(Buffer.from(data('bytes.txt'))));
      const url = pathToFileURL(data('url.txt'));
      fs.readFileSync(url);
      fs.readFileSync({ href: url.href.replace('url.txt', 'like.txt'), protocol: 'file:', hostname: '', pathname: url.pathname.replace('url.txt', 'like.txt') });`,
    files: { 'data/bytes.txt': '', 'data/url.txt': '', 'data/like.txt': '' },
    holds: ['f:data/bytes.txt', 'f:data/url.txt', 'f:data/like.txt'],
  },
  {
    name: 'callback-not-last',
    code: `
      await new Promise((done) => fs.stat(data('a.txt'), () => { fs.readFileSync(data('b.txt')); done(); }, undefined));
      await new Promise((done) => fs.readFile(data('a.txt'), () => { fs.readFileSync(data('c.txt')); done(); }, undefined));`,
    files: { 'data/a.txt': '', 'data/b.txt': '', 'data/c.txt': '' },
    holds: ['f:data/a.txt', 'f:data/b.txt', 'f:data/c.txt'],
  },
  // Streams.
  {
    name: 'streams',
    head: "import { text } from 'node:stream/consumers'; import { finished } from 'node:stream/promises';",
    code: `
      expect(await text(fs.createReadStream(data('a.txt')))).toBe('dark\\n');
      const handle = await fs.promises.open(data('b.txt'));
      expect(await text(fs.createReadStream(null, { fd: handle }))).toBe('dark\\n');
      const out = fs.createWriteStream(data('out.txt')); out.end('x'); await finished(out);
      expect(await text(fs.createReadStream(data('out.txt')))).toBe('x');
      const added = fs.createWriteStream(data('log.txt'), { flags: 'a' }); added.end('x'); await finished(added);
      vi.spyOn(fs, 'open').mockImplementation((...args) => args.at(-1)(new Error('mocked')));
      await expect(text(fs.createReadStream(data('a.txt')))).rejects.toThrow('mocked');`,
    files: { 'data/a.txt': 'dark\n', 'data/b.txt': 'dark\n', 'data/log.txt': '' },
    holds: ['f:data/a.txt', 'f:data/b.txt', 'f:data/log.txt'],
    leaves: ['f:data/out.txt'],
    flags: [['modified-read', 'data/log.txt']],
  },
  // Calls that keep what was there.
  {
    name: 'append-flag',
    code: `
      fs.writeFileSync(data('sync.txt'), '', { flag: 'a' }); fs.readFileSync(data('sync.txt'));
      await new Promise((done) => fs.writeFile(data('cb.txt'), '', { flag: 'a+' }, done)); fs.readFileSync(data('cb.txt'));
      await fs.promises.writeFile(data('promise.txt'), '', { flag: 'r+' }); fs.readFileSync(data('promise.txt'));
      fs.writeFileSync(data('new.txt'), 'x', 'utf8'); fs.readFileSync(data('new.txt'));`,
    files: { 'data/sync.txt': 'dark\n', 'data/cb.txt': 'dark\n', 'data/promise.txt': 'dark\n' },
    holds: ['f:data/sync.txt', 'f:data/cb.txt', 'f:data/promise.txt'],
    leaves: ['f:data/new.txt'],
  },
  {
    name: 'copy-into-folder',
    code: `
      fs.cpSync(data('from'), data('out'), { recursive: true });
      expect(fs.readFileSync(data('out/keep.txt'), 'utf8')).toBe('dark\\n');
      expect(fs.readFileSync(data('out/a.txt'), 'utf8')).toBe('a');
      expect(fs.readFileSync(data('out/sub/b.txt'), 'utf8')).toBe('b');`,
    files: { 'data/from/a.txt': 'a', 'data/from/sub/b.txt': 'b', 'data/out/keep.txt': 'dark\n' },
    holds: ['f:data/from/a.txt', 'f:data/from/sub/b.txt', 'f:data/out/keep.txt', 'f:data/out/sub', 'd:data/out/sub'],
    leaves: ['f:data/out/a.txt', 'f:data/out/sub/b.txt'],
  },
  {
    name: 'copy-that-skips',
    code: `
      fs.cpSync(data('example.json'), data('config.json'), { force: false });
      expect(fs.readFileSync(data('config.json'), 'utf8')).toBe('own\\n');
      await fs.promises.cp(data('from'), data('out'), { recursive: true, filter: (src) => !src.endsWith('a.txt') });
      expect(fs.readFileSync(data('out/a.txt'), 'utf8')).toBe('own\\n');`,
    files: { 'data/example.json': 'new\n', 'data/config.json': 'own\n', 'data/from/a.txt': 'new\n', 'data/out/a.txt': 'own\n' },
    holds: ['f:data/config.json', 'f:data/out/a.txt'],
  },
  // What is not there, and may come to be.
  {
    name: 'missing-folder',
    code: `
      expect(fs.existsSync(data('plugins'))).toBe(false);
      expect(() => fs.readdirSync(data('more'))).toThrow();`,
    holds: ['f:data/plugins', 'd:data/plugins', 'f:data/more', 'd:data/more'],
  },
  {
    name: 'made-folder',
    code: `
      fs.mkdirSync(data('made/deep'), { recursive: true }); expect(fs.readdirSync(data('made/deep'))).toEqual([]);
      fs.cpSync(data('from'), data('copied'), { recursive: true }); expect(fs.readdirSync(data('copied'))).toEqual(['a.txt']);
      fs.renameSync(data('copied'), data('moved')); expect(fs.readdirSync(data('moved'))).toEqual(['a.txt']);`,
    files: { 'data/from/a.txt': 'a' },
    holds: ['d:data/made', 'd:data/made/deep', 'd:data/copied', 'd:data/moved'],
  },
  {
    name: 'exclusive',
    code: `
      fs.writeFileSync(data('a.lock'), '', { flag: 'wx' }); fs.closeSync(fs.openSync(data('b.lock'), 'wx'));
      await (await fs.promises.open(data('c.lock'), 'wx')).close();
      fs.copyFileSync(data('taken.txt'), data('d.lock'), fs.constants.COPYFILE_EXCL);
      expect(() => fs.writeFileSync(data('taken.txt'), '', { flag: 'wx' })).toThrow();
      await expect(fs.promises.mkdir(data('taken'))).rejects.toThrow();
      expect(() => fs.unlinkSync(data('gone.txt'))).toThrow();`,
    files: { 'data/taken.txt': 'dark\n', 'data/taken/keep.txt': '' },
    holds: ['f:data/a.lock', 'f:data/b.lock', 'f:data/c.lock', 'f:data/d.lock', 'f:data/taken.txt', 'd:data/taken', 'f:data/gone.txt'],
  },
  {
    name: 'needs-folder',
    code: `
      fs.writeFileSync(data('out/x.txt'), 'x'); expect(fs.readFileSync(data('out/x.txt'), 'utf8')).toBe('x');
      fs.mkdirSync(data('cache/deep'), { recursive: true }); fs.writeFileSync(data('cache/deep/y.txt'), 'y');`,
    files: { 'data/out/keep.txt': '', 'data/cache/keep.txt': '' },
    holds: ['d:data/out', 'd:data/cache', 'd:data/cache/deep'],
    leaves: ['f:data/out/x.txt', 'f:data/cache/deep/y.txt'],
  },
  {
    name: 'calls-that-fail',
    code: `
      expect(() => fs.writeFileSync(data('gone/x.txt'), '')).toThrow();
      await expect(fs.promises.open(data('folder'), 'w')).rejects.toThrow();
      await new Promise((done) => fs.rename(data('from/a.txt'), data('full'), (error) => { expect(error).toBeTruthy(); done(); }));
      expect(() => fs.cpSync(data('from'), data('file.txt'), { recursive: true })).toThrow();
      expect(() => fs.truncateSync(data('none.txt'))).toThrow();
      expect(() => fs.utimesSync(data('no-time.txt'), 0, 0)).toThrow();
      await expect(fs.promises.chmod(data('no-mode.txt'), 0o600)).rejects.toThrow();`,
    files: { 'data/folder/keep.txt': '', 'data/from/a.txt': '', 'data/full/b.txt': '', 'data/file.txt': '' },
    holds: ['d:data/gone', 'd:data/folder', 'd:data/full', 'f:data/file.txt', 'f:data/none.txt', 'f:data/no-time.txt', 'f:data/no-mode.txt'],
  },
  {
    name: 'watchers',
    code: `
      fs.watch(data('dir')).close(); expect(() => fs.watch(data('gone'))).toThrow();
      fs.watchFile(data('a.txt'), () => {}); fs.unwatchFile(data('a.txt'));
      expect(fs.statfsSync(data('dir')).bsize).toBeGreaterThan(0);`,
    files: { 'data/dir/keep.txt': '', 'data/a.txt': '' },
    holds: ['d:data/dir', 'f:data/gone', 'd:data/gone', 'f:data/a.txt'],
  },
  // Code whose reads the hooks cannot see.
  {
    name: 'binding',
    code: "expect(process.binding('fs')).toBeTruthy(); process.binding('constants');",
    flags: [['native-read', 'process.binding']],
  },
  {
    name: 'child-class',
    head: "import { ChildProcess } from 'node:child_process';",
    code: `
      const child = new ChildProcess();
      child.spawn({ file: process.execPath, args: ['node', '-e', '0'], stdio: 'ignore' });
      await new Promise((done) => child.on('exit', done));`,
    flags: [['subprocess', 'node']],
  },
  {
    name: 'loader',
    head: "import { register } from 'node:module';",
    code: "register('data:text/javascript,export async function load(url, context, next) { return next(url, context); }');",
    flags: [['native-read', 'module.register']],
  },
  // What Vitest and Vite do for an ordinary test: no flag.
  {
    name: 'snapshot',
    code: 'expect({ a: 1 }).toMatchSnapshot(); globalThis.gc?.();',
    files: {
      'test/__snapshots__/snapshot.test.js.snap':
        '// Vitest Snapshot v1, https://vitest.dev/guide/snapshot.html\n\nexports[`snapshot 1`] = `\n{\n  "a": 1,\n}\n`;\n',
    },
    holds: ['f:test/__snapshots__/snapshot.test.js.snap'],
  },
  // Code made from a string: the read that gave the string is in the record.
  { name: 'new-function', code: "expect(new Function('exports', 'return 1')()).toBe(1);" },
  { name: 'eval', code: "expect((0, eval)('(function(){return 1})')()).toBe(1);" },
  {
    name: 'document-script',
    // jsdom gives an inline script the URL of its document.
    head: "import vm from 'node:vm';",
    code: `
      for (const filename of ['about:blank', 'http://localhost:3000/', 'https://example.com/a.b/page?x=y.js']) {
        expect(vm.runInNewContext('1 + 1', {}, { filename })).toBe(2);
      }`,
  },
  {
    name: 'vm-script',
    head: "import vm from 'node:vm';",
    code: "expect(vm.runInNewContext('(function(){return 1})()')).toBe(1);",
  },
  {
    name: 'compiled-template',
    code: "expect(new Function(fs.readFileSync(data('t.txt'), 'utf8'))()).toBe(1);",
    files: { 'data/t.txt': 'return 1' },
    holds: ['f:data/t.txt'],
  },
  // A script that names itself may be a file the recorder failed to place.
  {
    name: 'self-named',
    code: "expect(new Function('return 1\\n//# sourceURL=made-up.js')()).toBe(1);",
    flags: [['unmapped-script', 'made-up.js']],
  },
  {
    name: 'fetched-script',
    head: "import vm from 'node:vm';",
    code: "expect(vm.runInNewContext('1 + 1', {}, { filename: 'http://localhost:3000/app.js' })).toBe(2);",
    flags: [['unmapped-script', 'http://localhost:3000/app.js']],
  },
  {
    name: 'assets',
    head: "import icon from '../data/assets/i.svg'; import raw from '../data/assets/raw.md?raw'; import own from '../data/assets/own.js';",
    code: "expect(icon).toBeTruthy(); expect(raw).toBe('dark\\n'); expect(own).toBe(1);",
    files: { 'data/i.svg': '<svg/>\n', 'data/raw.md': 'dark\n', 'data/own.js': 'export default 1;\n' },
    holds: ['f:data/i.svg', 'f:data/raw.md', 'f:data/own.js'],
  },
];

describe('what a test may do, and what its record then says', () => {
  let repo: string;
  let run: Recorded;

  beforeAll(() => {
    const extra: Record<string, string> = {
      'fixture.config.js': [
        '// A plugin that watches the module it transforms, as those of many frameworks do.',
        "const watch = { name: 'watch', transform(code, id) { if (id.includes('own.js')) this.addWatchFile(id); } };",
        'export default { test: { globals: true }, plugins: [watch] };',
        '',
      ].join('\n'),
    };
    for (const { name, code, head = '', files = {} } of CASES) {
      extra[`test/${name}.test.js`] = [
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        head,
        `const data = (file) => 'data/${name}/' + file;`,
        'afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });',
        `test('${name}', async () => {${code}\n});`,
        'void path;',
        '',
      ].join('\n');
      // Every case has its folder, so that no test changes what another lists.
      extra[`data/${name}/.gitkeep`] = '';
      for (const [path, text] of Object.entries(files)) {
        extra[path.replace(/^data\//, `data/${name}/`)] = text;
      }
    }
    repo = fixtureRepo('test-code', { extra });
    run = record(repo);
  }, 240_000);

  afterAll(() => {
    fs.rmSync(repo, { recursive: true, force: true });
  });

  it('every test passes, and has a record', () => {
    expect(run.status, run.output).toBe(0);
    expect(run.file!.records.map((r) => r.test)).toEqual(CASES.map(({ name }) => `test/${name}.test.js`).sort());
  });

  it.each(CASES)('$name', ({ name, holds = [], leaves = [], flags = [] }) => {
    const own = (node: string): string => node.replace(/^([df]:data)\//, `$1/${name}/`);
    const found: TestRecord = run.file!.records.find((r) => r.test === `test/${name}.test.js`)!;
    const nodes = found.closure.map(([node]) => node);
    expect(nodes).toEqual(expect.arrayContaining(holds.map(own)));
    expect(nodes.filter((node) => leaves.map(own).includes(node))).toEqual([]);
    expect(found.flags).toEqual(flags.map(([flag, detail]) => [flag, detail.replace(/^data\//, `data/${name}/`)]));
  });
});

describe('projects a test shares', () => {
  const dirs: string[] = [];

  afterAll(() => {
    for (const dir of dirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function recordFiles(extra: Record<string, string>, args: readonly string[] = []): Recorded {
    const repo = fixtureRepo('test-code', { extra });
    dirs.push(repo);
    return record(repo, args);
  }

  it('a worker that starts without the preload is flagged', { timeout: 120_000 }, () => {
    const { status, output, file } = recordFiles({
      'fixture.config.js': "export default { test: { globals: true, env: { NODE_OPTIONS: '--max-old-space-size=2048' } } };\n",
      'test/a.test.js': "test('a', () => {});\n",
    });
    expect(status, output).toBe(0);
    expect(file!.records.map((r) => r.flags)).toEqual([[['native-read', 'worker-start']]]);
  });

  // As Vitest runs jsdom and happy-dom. There Vite loads no file outside the project, such as the recorder's.
  it('a test environment that Vite serves as a browser is recorded', { timeout: 120_000 }, () => {
    const mode = vitestVersion().startsWith('3.') ? "transformMode: 'web'" : "viteEnvironment: 'client'";
    const { status, output, file } = recordFiles({
      'fixture.config.js': "export default { test: { globals: true, environment: './page.js' } };\n",
      'page.js': `export default { name: 'page', ${mode}, setup: () => ({ teardown() {} }) };\n`,
      'src/a.js': 'export const a = 1;\n',
      'test/a.test.js': "import { a } from '../src/a.js';\ntest('a', () => expect(a).toBe(1));\n",
    });
    expect(status, output).toBe(0);
    expect(file!.records.map((r) => [r.test, r.flags])).toEqual([['test/a.test.js', []]]);
    const nodes = file!.records[0]!.closure.map(([node]) => node);
    expect(nodes).toEqual(expect.arrayContaining(['f:page.js', 'f:src/a.js']));
  });

  // What an app's tests do there: Vite answers for Node's modules and for a computed import with code of its own.
  it('an ordinary test in such an environment is not flagged', { timeout: 120_000 }, () => {
    const mode = vitestVersion().startsWith('3.') ? "transformMode: 'web'" : "viteEnvironment: 'client'";
    const { status, output, file } = recordFiles({
      'fixture.config.js': `import { fileURLToPath } from 'node:url';
export default {
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { globals: true, environment: './page.js' },
};
`,
      'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] }, "allowJs": true } }\n',
      'page.js': `export default { name: 'page', ${mode}, setup: () => ({ teardown() {} }) };\n`,
      'src/a.js': "import fs from 'node:fs';\nimport util from 'util';\nimport './a.css';\nimport { b } from '@/deep/b';\nexport const a = (lang) => (void fs, void util, b, import(`./lang/${lang}.js`));\n",
      'src/a.css': 'a { color: red }\n',
      'src/deep/b.js': 'export const b = 1;\n',
      'src/lang/en.js': "export default 'en';\n",
      'src/lang/de.js': "export default 'de';\n",
      'test/a.test.js': "import { a } from '@/a';\ntest('a', async () => expect((await a('en')).default).toBe('en'));\n",
    });
    expect(status, output).toBe(0);
    expect(file!.records.map((r) => [r.test, r.flags])).toEqual([['test/a.test.js', []]]);
    const nodes = file!.records[0]!.closure.map(([node]) => node);
    // A package named `util` would be loaded before Vite's own answer.
    expect(nodes).toEqual(expect.arrayContaining(['f:src/a.js', 'f:src/deep/b.js', 'f:src/lang/en.js', 'd:src/lang', 'p:npm:node_modules/util']));
  });

  it('a folder git ignores flags a record only when more than the search for test files lists it', { timeout: 240_000 }, () => {
    const files = {
      '.gitignore': 'node_modules\n.trommel\nbuilt/\n',
      'fixture.config.js': 'export default { test: { globals: true } };\n',
      'src/a.js': 'export const a = 1;\n',
      'test/a.test.js': "import { a } from '../src/a.js';\ntest('a', () => expect(a).toBe(1));\n",
    };
    const build = (repo: string): void => {
      fs.mkdirSync(join(repo, 'built', 'deep'), { recursive: true });
      fs.writeFileSync(join(repo, 'built', 'deep', 'a.js'), '');
    };
    const flagsOf = ({ status, output, file }: Recorded): unknown => {
      expect(status, output).toBe(0);
      return file!.records.map((r) => r.flags);
    };
    const plain = fixtureRepo('test-code', { extra: files });
    dirs.push(plain);
    build(plain);
    expect(flagsOf(record(plain))).toEqual([[]]);
    // The first recording left its own folder.
    expect(flagsOf(record(plain))).toEqual([[]]);

    const lists = "{ name: 'p', transform(code, id) { if (id.endsWith('/src/a.js')) return code + '// ' + fs.readdirSync('built/deep').length; } }";
    const plugin = fixtureRepo('test-code', {
      extra: { ...files, 'fixture.config.js': `import fs from 'node:fs';\nexport default { test: { globals: true }, plugins: [${lists}] };\n` },
    });
    dirs.push(plugin);
    build(plugin);
    expect(flagsOf(record(plugin))).toEqual([[['untracked-read', 'd:built/deep']]]);
  });

  it('a file that is type-checked beside the tests has no record, and the tests have theirs', { timeout: 240_000 }, () => {
    const typescript = packageDir('typescript', join(import.meta.dirname, 'x.ts'))!;
    const checker = join(dirname(typescript), '.bin', 'tsc').replaceAll('\\', '/');
    const { status, output, file } = recordFiles({
      'fixture.config.js': `export default { test: { globals: true, typecheck: { enabled: true, checker: ${JSON.stringify(checker)}, include: ['test/**/*.test-d.ts'] } } };\n`,
      'tsconfig.json': '{ "compilerOptions": { "strict": true, "noEmit": true, "skipLibCheck": true, "types": [] }, "include": ["test"] }\n',
      'test/types.test-d.ts': "declare const test: (n: string, f: () => void) => void;\ntest('t', () => { const a: string = 'x'; void a; });\n",
      'test/a.test.js': "test('a', () => {});\n",
    });
    expect(status, output).toBe(0);
    expect(file!.records.map((r) => [r.test, r.flags])).toEqual([['test/a.test.js', []]]);
    expect(output).toContain('1 unrecorded');
  });
});
