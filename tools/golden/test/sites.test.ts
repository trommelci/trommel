import { describe, expect, it } from 'vitest';
import { importSites } from '../src/oracle/sites.ts';

const kinds = (src: string, path = 'a.ts') => importSites(path, src).sites.map((s) => [s.kind, s.specifier]);

describe('importSites', () => {
  it('reads the twelve kinds', () => {
    expect(
      kinds(
        [
          "import a from './a'",
          "import './side'",
          "export * from './re'",
          "import x = require('./eq')",
          "require('./r')",
          "require.resolve('./rr')",
          "await import('./dyn')",
          "import.meta.resolve('./mr')",
          "import.meta.glob('./g/*.ts')",
          "new URL('./u.json', import.meta.url)",
          "vi.mock('./m')",
          "vi.importActual('./act')",
        ].join(';\n'),
      ),
    ).toEqual([
      ['static', './a'],
      ['side-effect', './side'],
      ['reexport', './re'],
      ['import-equals', './eq'],
      ['require', './r'],
      ['require-resolve', './rr'],
      ['dynamic', './dyn'],
      ['meta-resolve', './mr'],
      ['glob', null],
      ['url', './u.json'],
      ['mock', './m'],
      ['actual', './act'],
    ]);
  });

  it('skips what never runs', () => {
    expect(
      kinds(
        "import type { A } from './t';\nexport type { B } from './t2';\ntype Q = typeof import('./t4');\ndeclare module '../..' { interface X {} import('./inside'); }\n// require('./c')\nconst s = \"require('./s')\";",
      ),
    ).toEqual([]);
  });

  it('keeps an import whose names are all inline types', () => { expect(kinds("import { type A } from './inline';")).toEqual([['static', './inline']]); });

  it('keeps a re-export of an inline type and a namespace re-export', () => { expect(kinds("export { type T } from './rt';\nexport * as ns from './ns';\nexport { a } from './a';")).toEqual([
      ['reexport', './rt'],
      ['reexport', './ns'],
      ['reexport', './a'],
    ]); });

  it('reads non-literal and template specifiers', () => {
    expect(kinds('require(name);\nimport(`./${x}`);\nrequire(`./nt`);')).toEqual([
      ['require', null],
      ['dynamic', null],
      ['require', './nt'],
    ]);
  });

  it('takes the first argument when import and require.resolve carry options', () => {
    expect(kinds("import('./x', { with: { type: 'json' } });\nrequire.resolve('y', { paths: [] });")).toEqual([
      ['dynamic', './x'],
      ['require-resolve', 'y'],
    ]);
  });

  it('counts require and module.require, but not obj.require', () => {
    expect(kinds("module.require('./m');\nobj.require('./no');")).toEqual([['require', './m']]);
  });

  it('gives both a mock and a dynamic site for vi.mock(import())', () => {
    expect(kinds("vi.mock(import('./x'), () => ({}));")).toEqual([
      ['mock', './x'],
      ['dynamic', './x'],
    ]);
  });

  it('reads createRequire under any name', () => {
    expect(
      importSites('a.mjs', "const load = createRequire(import.meta.url);\nload('./x');\ncreateRequire(u).resolve('y');").sites,
    ).toEqual([
      expect.objectContaining({ kind: 'require', specifier: './x', viaCreateRequire: true }),
      expect.objectContaining({ kind: 'require-resolve', specifier: 'y', viaCreateRequire: true }),
    ]);
  });

  it('reads createRequire through a typed binding, an exported binding and a renamed import', () => {
    const src = [
      "import { createRequire as mk } from 'node:module';",
      'const a: NodeJS.Require = mk(import.meta.url);',
      "export const b = mod.createRequire(import.meta.url);",
      "a('./typed');",
      "b.resolve('./exported');",
      "mk(u)('./direct');",
      'a(name);',
    ].join('\n');
    expect(importSites('a.ts', src).sites.map((s) => [s.kind, s.specifier, s.viaCreateRequire])).toEqual([
      ['static', 'node:module', undefined],
      ['require', './typed', true],
      ['require-resolve', './exported', true],
      ['require', './direct', true],
      ['require', null, true],
    ]);
  });

  it('reads both runners documented calls', () => {
    expect(
      kinds("jest.dontMock('./d'); jest.deepUnmock('./du'); jest.requireActual('./ra'); vi.doUnmock('./vu'); other.mock('./no');"),
    ).toEqual([
      ['mock', './d'],
      ['mock', './du'],
      ['actual', './ra'],
      ['mock', './vu'],
    ]);
  });

  it('reads globEager and glob arrays', () => {
    const sites = importSites(
      'a.ts',
      "import.meta.globEager('./e/*.ts');\nimport.meta.glob(['./a/*.ts', './b/*.ts']);\nimport.meta.glob(['./a/*.ts', dyn]);\nimport.meta.glob(p);",
    ).sites;
    expect(sites.map((s) => [s.kind, s.specifier, s.patterns])).toEqual([
      ['glob', null, ['./e/*.ts']],
      ['glob', null, ['./a/*.ts', './b/*.ts']],
      ['glob', null, null],
      ['glob', null, null],
    ]);
  });

  it('reads new URL only against import.meta.url', () => {
    expect(kinds("new URL('./a', import.meta.url);\nnew URL('./b', base);\nnew URL(`./${x}`, import.meta.url);")).toEqual([
      ['url', './a'],
      ['url', null],
    ]);
  });

  it('records the line a site starts on', () => {
    expect(importSites('a.ts', "const a = 1;\n\nrequire('./x');").sites[0]?.line).toBe(3);
  });

  it('counts parse errors (Flow)', () => { expect(importSites('f.js', 'type A = {| a: number |};').parseErrors).toBeGreaterThan(0); });

  it('parses JSX elements with type arguments', () => {
    expect(
      importSites('c.tsx', "import X from './x';\nconst e = <RadioSelection<StrokeWidthKey> group=\"s\" />;").parseErrors,
    ).toBe(0);
  });

  it('reads a one-line minified bundle', () => {
    expect(kinds('var a=require("fs"),b=require("path");function c(){return require("./d")}', 'r.cjs')).toEqual([
      ['require', 'fs'],
      ['require', 'path'],
      ['require', './d'],
    ]);
  });
});
