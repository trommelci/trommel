import { describe, expect, it } from 'vitest';

import { canonicalJson } from '../../src/canonical-json.ts';
import { unlexedCause } from '../../src/graph/loaded.ts';
import { analyzeStatic, buildStaticMap, CLEARABLE, type StaticInput } from '../../src/graph/static.ts';
import type { FakeFile } from '../git/fake-tree.ts';
import { fakeRepo } from './fake-repo.ts';

const kinds = (files: Record<string, string | FakeFile>, options: Partial<StaticInput> = {}) => {
  const repo = fakeRepo(files);
  const { map, causeKinds } = analyzeStatic({
    objectFormat: 'sha1',
    index: repo.index,
    vfs: repo.vfs,
    sources: repo.sources,
    tests: [],
    ...options,
  });
  return Object.fromEntries(
    Object.entries(map.uncertain).map(([key, causes]) => [key, causes.map((cause, i) => [causeKinds[key]![i], cause] as const)]),
  );
};

const EMPTY_LOCK = JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'app' } } });

const REPOS: readonly { readonly name: string; readonly files: Record<string, string | FakeFile>; readonly options?: Partial<StaticInput> }[] = [
  { name: 'lexer', files: { 'src/a.ts': "import './b';\nconst s = 'open", 'src/b.ts': '' } },
  { name: 'non-literal', files: { 'src/a.ts': 'export const load = (name: string) => import(name);' } },
  { name: 'resolution', files: { 'src/a.ts': "import './missing';" } },
  { name: 'unlexed', files: { 'src/a.ts': "import './C.vue';", 'src/C.vue': '<template/>' } },
  {
    name: 'symlink',
    files: { 'src/a.ts': "import './s.css';", 'src/s.css': { mode: '120000', content: 'real.css' }, 'src/real.css': '' },
  },
  { name: 'jsx-runtime', files: { 'package-lock.json': EMPTY_LOCK, 'src/a.tsx': 'export const x = <div/>;' } },
  {
    name: 'alias',
    files: { 'src/a.ts': "import '@/../../x';" },
    options: { aliases: [{ find: '@', replacement: './nowhere' }] },
  },
  {
    name: 'stylesheet',
    files: { 'src/a.ts': "import './s.css';\nimport './bad.css';", 'src/s.css': "@import 'missing.css';", 'src/bad.css': '/* open' },
  },
  {
    name: 'nested-lockfile',
    files: { 'tools/x/package-lock.json': EMPTY_LOCK, 'tools/x/a.ts': "import 'lodash';" },
  },
  {
    name: 'glob',
    files: { 'src/a.ts': "import.meta.glob('./x/{a,b/*.ts');\nimport.meta.glob('../../outside/*.ts');" },
  },
];

describe('cause kinds beside the static map', () => {
  it('tags a lexer diagnostic lexer', () => {
    const causes = kinds({ 'src/a.ts': "import './b';\nconst s = 'open", 'src/b.ts': '' })['u:src/a.ts'] ?? [];
    const lexer = causes.filter(([, cause]) => cause.includes(': lexer '));
    expect(lexer.length).toBeGreaterThan(0);
    for (const [kind] of lexer) {
      expect(kind).toBe('lexer');
    }
  });

  it('tags a non-literal import non-literal', () => {
    expect(kinds({ 'src/a.ts': 'export const load = (name: string) => import(name);' })['u:src/a.ts']).toEqual([
      ['non-literal', expect.stringContaining('non-literal specifier')],
    ]);
  });

  it('tags an unresolved literal import resolution', () => {
    expect(kinds({ 'src/a.ts': "import './missing';" })['u:src/a.ts']).toEqual([
      ['resolution', expect.stringContaining('./missing is unresolved')],
    ]);
  });

  it('tags a glob it cannot expand resolution', () => {
    expect(kinds({ 'src/a.ts': "import.meta.glob('./x/{a,b/*.ts');" })['u:src/a.ts']).toEqual([
      ['resolution', expect.stringContaining('unsupported glob')],
    ]);
  });

  it('tags a glob that leaves the repository resolution', () => {
    expect(kinds({ 'src/a.ts': "import.meta.glob('../../outside/*.ts');" })['u:src/a.ts']).toEqual([
      ['resolution', expect.stringContaining('outside repository')],
    ]);
  });

  it('tags a loaded file that is not lexed unlexed', () => {
    expect(kinds({ 'src/a.ts': "import './C.vue';", 'src/C.vue': '<template/>' })['u:src/C.vue']).toEqual([
      ['unlexed', unlexedCause('src/C.vue')],
    ]);
  });

  it('tags a loaded file behind a symlink symlink', () => {
    const result = kinds({
      'src/a.ts': "import './s.css';",
      'src/s.css': { mode: '120000', content: 'real.css' },
      'src/real.css': '',
    });
    expect(result['u:src/s.css']).toEqual([['symlink', unlexedCause('src/s.css')]]);
  });

  it('tags a code file behind a symlink symlink', () => {
    const result = kinds({
      'src/a.ts': "import './C.vue';",
      'src/C.vue': { mode: '120000', content: 'real.vue' },
      'src/real.vue': '<template/>',
    });
    expect(result['u:src/C.vue']).toEqual([['symlink', unlexedCause('src/C.vue')]]);
  });

  it("tags the JSX automatic runtime's causes jsx-runtime", () => {
    const causes = kinds({ 'package-lock.json': EMPTY_LOCK, 'src/a.tsx': 'export const x = <div/>;' })['u:src/a.tsx'] ?? [];
    const jsx = causes.filter(([, cause]) => cause.includes('JSX automatic runtime: '));
    expect(jsx.length).toBeGreaterThan(0);
    for (const [kind] of jsx) {
      expect(kind).toBe('jsx-runtime');
    }

    const badTsconfig =
      kinds({
        'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'app' }, 'node_modules/react': { version: '19.0.0', integrity: 'sha512-R' } } }),
        'tsconfig.json': '{',
        'src/a.tsx': 'export const x = <div/>;',
      })['u:src/a.tsx'] ?? [];
    const badJsx = badTsconfig.filter(([, cause]) => cause.includes('JSX automatic runtime: '));
    expect(badJsx.length).toBeGreaterThan(0);
    for (const [kind] of badJsx) {
      expect(kind).toBe('jsx-runtime');
    }
  });

  it('tags an alias that names nothing alias', () => {
    const causes = kinds({ 'src/a.ts': "import '@/../../x';" }, { aliases: [{ find: '@', replacement: './nowhere' }] })['u:src/a.ts'] ?? [];
    const aliased = causes.filter(([, cause]) => cause.includes('through the alias'));
    expect(aliased.length).toBeGreaterThan(0);
    for (const [kind] of aliased) {
      expect(kind).toBe('alias');
    }
  });

  it('tags every cause of a stylesheet stylesheet', () => {
    const result = kinds({
      'src/a.ts': "import './s.css';\nimport './bad.css';",
      'src/s.css': "@import 'missing.css';",
      'src/bad.css': '/* open',
    });
    const sCauses = result['u:src/s.css'] ?? [];
    expect(sCauses.length).toBeGreaterThan(0);
    for (const [kind] of sCauses) {
      expect(kind).toBe('stylesheet');
    }
    const badCauses = result['u:src/bad.css'] ?? [];
    expect(badCauses.length).toBeGreaterThan(0);
    for (const [kind] of badCauses) {
      expect(kind).toBe('stylesheet');
    }
  });

  it('tags a bare import below a nested lockfile nested-lockfile', () => {
    const causes = kinds({ 'tools/x/package-lock.json': EMPTY_LOCK, 'tools/x/a.ts': "import 'lodash';" })['u:tools/x/a.ts'] ?? [];
    const nested = causes.filter(([, cause]) => cause.includes('has its own lockfile'));
    expect(nested.length).toBeGreaterThan(0);
    for (const [kind] of nested) {
      expect(kind).toBe('nested-lockfile');
    }
  });

  it.each(REPOS)('gives every cause one kind, and leaves the map as buildStaticMap builds it ($name)', ({ files, options }) => {
    const repo = fakeRepo(files);
    const input: StaticInput = {
      objectFormat: 'sha1',
      index: repo.index,
      vfs: repo.vfs,
      sources: repo.sources,
      tests: [],
      ...options,
    };
    const { map, causeKinds } = analyzeStatic(input);
    expect(Object.keys(causeKinds).sort()).toEqual(Object.keys(map.uncertain).sort());
    for (const key of Object.keys(map.uncertain)) {
      expect(causeKinds[key]).toHaveLength(map.uncertain[key]!.length);
    }
    expect(canonicalJson(map)).toBe(canonicalJson(buildStaticMap(input)));
  });

  it('clears only lexer, non-literal and unlexed causes', () => {
    expect([...CLEARABLE].sort()).toEqual(['lexer', 'non-literal', 'unlexed']);
  });
});
