import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { parseRecords, type RecordsFile } from '@trommel/core';

import { cleanEnv } from './helpers/clean-env.ts';
import { fixtureRepo } from './helpers/fixture-repo.ts';
import { vitestBin } from './helpers/vitest-bin.ts';

const CLI_MAIN = resolve(import.meta.dirname, '..', '..', 'cli', 'src', 'main.ts');

function recordFixture(repo: string): { readonly status: number | null; readonly stderr: string; readonly file: RecordsFile } {
  const res = spawnSync(
    process.execPath,
    [CLI_MAIN, 'record', '--', 'node', vitestBin(), 'run', '--config', 'fixture.config.js'],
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
