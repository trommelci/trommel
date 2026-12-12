import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { dialectOf, lexImports, lexImportsFromBytes } from '../../src/lex/ts.ts';

describe('dialectOf', () => {
  it.each([
    ['a.ts', 'ts'],
    ['a.mts', 'ts'],
    ['a.cts', 'ts'],
    ['types.d.ts', 'ts'],
    ['a.tsx', 'tsx'],
    ['a.js', 'js'],
    ['a.mjs', 'js'],
    ['a.cjs', 'js'],
    ['a.jsx', 'js'],
  ] as const)('%s is %s', (path, dialect) => {
    expect(dialectOf(path)).toBe(dialect);
  });
});

describe('lexImports offsets', () => {
  it('spans the specifier literal, quotes included', () => {
    const [record] = lexImports("import a from './x';", 'ts').imports;
    expect([record!.start, record!.end]).toEqual([14, 19]);
  });

  it('spans the keyword when the specifier is not a literal', () => {
    const [record] = lexImports('await import(x);', 'ts').imports;
    expect([record!.start, record!.end]).toEqual([6, 12]);
  });
});

describe('lexImportsFromBytes', () => {
  it('ignores a byte-order mark', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("import './x';")]);
    expect(lexImportsFromBytes(bytes, 'ts').imports.map((r) => r.specifier)).toEqual(['./x']);
  });

  it('marks a file that is not valid UTF-8 as uncertain', () => {
    const bytes = new Uint8Array([...new TextEncoder().encode("import './x'; // "), 0xff, 0x0a]);
    const result = lexImportsFromBytes(bytes, 'ts');
    expect(result.uncertain).toBe(true);
    expect(result.diagnostics.map((d) => d.code)).toEqual(['invalid-utf8']);
    expect(result.imports.map((r) => r.specifier)).toEqual(['./x']);
  });
});

describe('JSX elements (DECISIONS 44)', () => {
  it('reports the line of the first JSX element, which the JSX automatic runtime needs', () => {
    expect(lexImports('const a = 1;\nconst v = <div>{a}</div>;\nconst w = <p />;\n', 'tsx').jsx).toBe(2);
    expect(lexImports('\n\nexport default () => <></>;\n', 'js').jsx).toBe(3);
    expect(lexImports('return cond && <A.B x="1" />;\n', 'js').jsx).toBe(1);
  });

  it('reports none where there is no element', () => {
    expect(lexImports('const a = b < c;\nconst s = "<div/>";\n// <div/>\n', 'js').jsx).toBeUndefined();
    expect(lexImports('const f = <T,>(x: T) => x;\nconst g = <T extends object>(x: T) => x;\n', 'tsx').jsx).toBeUndefined();
    expect(lexImports('const a = <div />;\n', 'ts').jsx).toBeUndefined();
  });

  it('reports it through lexImportsFromBytes, valid UTF-8 or not', () => {
    expect(lexImportsFromBytes(new TextEncoder().encode('const v = <div />;\n'), 'js').jsx).toBe(1);
    const bytes = new Uint8Array([...new TextEncoder().encode('const v = <div />; // '), 0xff, 0x0a]);
    expect(lexImportsFromBytes(bytes, 'js')).toMatchObject({ uncertain: true, jsx: 1 });
  });
});

describe('lexImports robustness', () => {
  it('never throws and is deterministic on arbitrary input', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 200 }), fc.constantFrom('ts' as const, 'tsx' as const, 'js' as const), (source, dialect) => {
        const first = lexImports(source, dialect);
        expect(lexImports(source, dialect)).toEqual(first);
      }),
      { numRuns: 3000 },
    );
  });

  it('handles deep bracket nesting without recursion', () => {
    expect(lexImports(`${'('.repeat(100_000)}${')'.repeat(100_000)}`, 'ts').diagnostics).toEqual([]);
  });

  it('reports pathological template nesting instead of overflowing the stack', () => {
    const depth = 1000;
    const result = lexImports(`const s = ${'`${'.repeat(depth)}1${'}`'.repeat(depth)};`, 'ts');
    expect(result.diagnostics.map((d) => d.code)).toContain('too-deep');
    expect(result.uncertain).toBe(true);
  });
});

// Generated programs bury real imports among strings, comments, templates, regexes and
// divisions full of quote, slash and import-like text. Every real import must come out, in
// order, and nothing else; the noise is valid syntax, so no diagnostic may appear.
describe('generated programs', () => {
  const NOISE_CHARS = ['a', 'Z', '0', ' ', '"', "'", '`', '/', '*', '$', '{', '}', '(', ')', '[', ']', ';', '<', '>', '#'];
  const PIECES = [...NOISE_CHARS, "import('./nope')", 'require("./nope")'];
  /** Noise text that contains none of the excluded characters, so the surrounding literal stays valid. */
  const text = (exclude: string[]) =>
    fc
      .array(fc.constantFrom(...PIECES.filter((piece) => !exclude.some((ch) => piece.includes(ch)))), { maxLength: 8 })
      .map((parts) => parts.join(''));

  const noise = fc.oneof(
    text(["'"]).map((t) => `const s = '${t}\\'';`),
    text(['"']).map((t) => `const s = "${t}";`),
    text([]).map((t) => `// ${t}`),
    text(['*']).map((t) => `/* ${t} */`),
    fc.tuple(text(['`', '$']), text(["'"]), text(['`', '$'])).map(([a, b, c]) => `const t = \`${a}\${'${b}'}\${\`${c}\\\`\`}\`;`),
    text(['/', '[', '*']).map((t) => `const re = /${t.replace(/\\/g, '')}\\/[/'"]/g;`),
    fc.constant('const d = a / b / c;'),
    fc.constant('if (ok) /x/.test(y);'),
    fc.constant('function f() { return { a: 1 }; }'),
    fc.constant('const j = <T,>(x: T) => x;'),
    fc.constant('const bang = a! / 2;'),
    fc.constant('const pfx = !/x/.test(y);'),
    fc.constant('if (ok) {} /x/.test(y);'),
    fc.constant('const o = {}\nconst c = o / 2;'),
    fc.constant('type Str = string\n/x/.test(y);'),
  );

  const real = fc
    .tuple(
      fc.constantFrom(
        'static',
        'side-effect',
        'reexport',
        'dynamic',
        'require',
        'require-opt',
        'require-asi',
        'require-resolve-opt',
        'actual-generic',
        'vitest-mock',
        'jest-dont-mock',
        'jest-unstable-mock',
      ),
      fc.integer({ min: 0, max: 999 }),
    )
    .map(([kindKey, n]) => {
      const specifier = `./m${n}`;
      const entries = {
        static: { kind: 'static', code: `import x${n} from '${specifier}';` },
        'side-effect': { kind: 'side-effect', code: `import "${specifier}";` },
        reexport: { kind: 'reexport', code: `export * from '${specifier}';` },
        dynamic: { kind: 'dynamic', code: `const v${n} = await import(\`${specifier}\`);` },
        require: { kind: 'require', code: `const r${n} = require('${specifier}');` },
        'require-opt': { kind: 'require', code: `const ro${n} = require?.('${specifier}');` },
        'require-asi': { kind: 'require', code: `require('${specifier}')\n{ const a${n} = 1; }` },
        'require-resolve-opt': { kind: 'require-resolve', code: `const rr${n} = require.resolve?.('${specifier}');` },
        'actual-generic': { kind: 'actual', code: `const va${n} = vi.importActual<Record<string, Array<number>>>('${specifier}');` },
        'vitest-mock': { kind: 'mock', code: `vitest.mock('${specifier}');` },
        'jest-dont-mock': { kind: 'mock', code: `jest.dontMock('${specifier}');` },
        'jest-unstable-mock': { kind: 'mock', code: `jest.unstable_mockModule('${specifier}', () => ({}));` },
      } as const;
      const entry = entries[kindKey];
      return { kind: entry.kind, specifier, code: entry.code };
    });

  it('finds exactly the real imports, in order, with no diagnostics', () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof({ arbitrary: noise.map((code) => ({ code })), weight: 3 }, { arbitrary: real, weight: 1 }), { maxLength: 25 }),
        fc.constantFrom('\n', '\r\n'),
        fc.constantFrom('ts' as const, 'tsx' as const),
        (statements, newline, dialect) => {
          const source = statements.map((s) => s.code).join(newline);
          const result = lexImports(source, dialect);
          const wanted = statements.filter((s): s is { kind: string; specifier: string; code: string } => 'kind' in s);
          expect(result.diagnostics).toEqual([]);
          expect(result.imports.map((r) => [r.kind, r.specifier])).toEqual(wanted.map((s) => [s.kind, s.specifier]));
        },
      ),
      { numRuns: 2000 },
    );
  });
});

describe('createRequire', () => {
  const specs = (src: string) => lexImports(src, 'js').imports.map((r) => [r.kind, r.specifier]);

  it('records calls through a bound name (the review probe)', () => {
    expect(specs("const load = createRequire(import.meta.url);\nload('./x.cjs');\nload.resolve('./y.cjs');")).toEqual([['require', './x.cjs'], ['require-resolve', './y.cjs']]);
  });
  it('records a call chained on createRequire (hono, vuejs/core)', () => {
    expect(specs("createRequire(import.meta.url).resolve('typescript/bin/tsc');")).toEqual([['require-resolve', 'typescript/bin/tsc']]);
    expect(specs("createRequire(import.meta.url)('../package.json').version;")).toEqual([['require', '../package.json']]);
  });
  it('treats module.createRequire and m.createRequire alike', () => {
    expect(specs("const load = m.createRequire(__filename);\nload('./z');")).toEqual([['require', './z']]);
  });
  it('reads a property that shares an alias name as no call of it', () => {
    expect(specs("const load = createRequire(import.meta.url);\nobj.load('./x');\nload('./a');")).toEqual([['require', './a']]);
  });
  it('binds no alias to the result of a chained call', () => {
    expect(specs("const pkg = createRequire(import.meta.url)('./package.json');\npkg('./x');")).toEqual([['require', './package.json']]);
  });
  it('gives a non-literal record for a non-literal call (es-toolkit SDK)', () => {
    expect(specs('const absRequire = createRequire(p);\nabsRequire(p2).setup();')).toEqual([['require', null]]);
  });
  it('gives a non-literal record when the function escapes', () => {
    expect(specs('const r = createRequire(u);\nuse(r);')).toEqual([['require', null]]);
    expect(specs('module.exports = createRequire(import.meta.url);')).toEqual([['require', null]]);
  });
  it('leaves `const require = createRequire(…)` as it was', () => {
    expect(specs("const require = createRequire(import.meta.url);\nrequire('./a');")).toEqual([['require', './a']]);
  });
  it('ignores an import of createRequire that is never called', () => {
    expect(specs("import { createRequire } from 'node:module';")).toEqual([['static', 'node:module']]);
  });
  it('gives a non-literal record for an exported binding, and keeps literal records for calls in the same file', () => {
    expect(specs("export const load = createRequire(import.meta.url);\nload('./a');")).toEqual([['require', null], ['require', './a']]);
    expect(specs("export let load = createRequire(import.meta.url);\nload('./a');")).toEqual([['require', null], ['require', './a']]);
  });
  it('follows createRequire imported under another name', () => {
    const imp = "import { createRequire as cr } from 'node:module';\n";
    expect(specs(imp + "const load = cr(import.meta.url);\nload('./x.cjs');")).toEqual([['static', 'node:module'], ['require', './x.cjs']]);
    expect(specs(imp + "cr(import.meta.url).resolve('./y.cjs');")).toEqual([['static', 'node:module'], ['require-resolve', './y.cjs']]);
  });
  it('gives a non-literal record for any other reference to createRequire', () => {
    expect(specs("const cr = createRequire;\ncr(u)('./x');")).toContainEqual(['require', null]);
    expect(specs('use(createRequire);')).toEqual([['require', null]]);
    expect(specs('const cr = m.createRequire;')).toEqual([['require', null]]);
  });
  it('gives literal records only when the base is import.meta.url, import.meta.filename or __filename', () => {
    expect(specs("createRequire(import.meta.filename)('./a');")).toEqual([['require', './a']]);
    expect(specs("createRequire(__filename).resolve('./b');")).toEqual([['require-resolve', './b']]);
    expect(specs("createRequire(other)('./a');")).toEqual([['require', null]]);
    expect(specs("const load = createRequire(base);\nload('./c');")).toEqual([['require', null]]);
    expect(specs("const load = createRequire(base);\nload.resolve('./c');")).toEqual([['require-resolve', null]]);
    expect(specs("import { createRequire as cr } from 'node:module';\ncr(base)('./a');")).toEqual([['static', 'node:module'], ['require', null]]);
    expect(specs("const require = createRequire(base);\nrequire('./a');")).toEqual([['require', null]]);
  });
});

describe('new URL(…, import.meta.url)', () => {
  const specs = (src: string) => lexImports(src, 'js').imports.map((r) => [r.kind, r.specifier]);

  it('gives a non-literal record for a computed path (prettier eslint.config.js)', () => {
    expect(specs('new URL(x, import.meta.url);')).toEqual([['url', null]]);
    expect(specs("new URL(a + '/b.json', import.meta.url);")).toEqual([['url', null]]);
  });
  it('ends the first argument at its own nesting depth', () => {
    expect(specs('new URL(f(1, 2), import.meta.url);')).toEqual([['url', null]]);
    expect(specs('new URL(g([1, 2], { a: 1, b: 2 }), import.meta.url);')).toEqual([['url', null]]);
  });
  it('is not fooled by a comma inside type arguments', () => {
    const ts = (src: string) => lexImports(src, 'ts').imports.map((r) => [r.kind, r.specifier]);
    expect(ts('new URL(f<A, B>(x), import.meta.url);')).toEqual([['url', null]]);
    expect(ts('new URL(x as Map<A, B>, import.meta.url);')).toEqual([['url', null]]);
  });
  it('allows a trailing comma, a line break and a comment between the arguments', () => {
    expect(specs('new URL(x, import.meta.url,);')).toEqual([['url', null]]);
    expect(specs('new URL(\n  x, // the path\n  /* base */ import.meta.url,\n);')).toEqual([['url', null]]);
  });
  it('keeps the literal cases', () => {
    expect(specs("new URL('./c.json', import.meta.url);")).toEqual([['url', './c.json']]);
    expect(specs('new URL(`./c/${x}.json`, import.meta.url);')).toEqual([['url', null]]);
  });
  it('gives nothing for a call that is not module-relative', () => {
    expect(specs('new URL(x);')).toEqual([]);
    expect(specs('new URL(x, base);')).toEqual([]);
    expect(specs('new URL(f(1, import.meta.url), base);')).toEqual([]);
  });
});

describe('type arguments and vitest receiver (F1, X2)', () => {
  const ts = (src: string) => lexImports(src, 'ts');
  const specs = (src: string, dialect: 'ts' | 'tsx' | 'js' = 'ts') =>
    lexImports(src, dialect).imports.map((r) => [r.kind, r.specifier]);

  it('skips balanced type arguments before ( on mock/actual and import.meta calls', () => {
    expect(specs("const a = await vi.importActual<typeof import('./x')>('./x');")).toEqual([
      ['actual', './x'],
      ['dynamic', './x'],
    ]);
    expect(specs("vi.mock<typeof import('./x')>('./x', () => ({}));")).toEqual([
      ['mock', './x'],
      ['dynamic', './x'],
    ]);
    expect(specs("vi.doMock<Plugin>('./x', () => ({}));")).toEqual([['mock', './x']]);
    expect(specs("jest.requireActual<typeof Real>('./x');")).toEqual([['actual', './x']]);
    expect(specs("jest.requireMock<typeof Real>('./x');")).toEqual([['mock', './x']]);
    expect(specs("jest.createMockFromModule<typeof Real>('./x');")).toEqual([['mock', './x']]);
    expect(specs("jest.genMockFromModule<typeof Real>('./x');")).toEqual([['mock', './x']]);
    expect(specs("import.meta.resolve<string>('./x');")).toEqual([['meta-resolve', './x']]);
    const globRes = ts("export const mods = import.meta.glob<{ default: Plugin }>('./plugins/*.ts', { eager: true });");
    expect(globRes.imports.map((r) => ({ kind: r.kind, patterns: r.patterns }))).toEqual([
      { kind: 'glob', patterns: ['./plugins/*.ts'] },
    ]);
    const eagerRes = ts("export const mods = import.meta.globEager<{ default: Plugin }>('./plugins/*.ts');");
    expect(eagerRes.imports.map((r) => ({ kind: r.kind, patterns: r.patterns }))).toEqual([
      { kind: 'glob', patterns: ['./plugins/*.ts'] },
    ]);
  });

  it('handles nested >>, >>>, semicolons inside braces, arrow types, and template literals in type args', () => {
    expect(specs("vi.importActual<Record<string, number>>('./a');")).toEqual([['actual', './a']]);
    expect(specs("vi.importActual<Record<string, Array<number>>>('./b');")).toEqual([['actual', './b']]);
    expect(specs("vi.importActual<{ a: string; b: number }>('./c');")).toEqual([['actual', './c']]);
    expect(specs("vi.importActual<() => Array<number>>('./d');")).toEqual([['actual', './d']]);
    expect(specs("vi.importActual<`./${string}`>('./e');")).toEqual([['actual', './e']]);
  });

  it('accepts vitest alongside vi and jest, and works in .js and .tsx dialects', () => {
    expect(specs("vitest.mock('./a');")).toEqual([['mock', './a']]);
    expect(specs("vitest.doMock('./b');")).toEqual([['mock', './b']]);
    expect(specs("vitest.unmock('./c');")).toEqual([['mock', './c']]);
    expect(specs("vitest.doUnmock('./d');")).toEqual([['mock', './d']]);
    expect(specs("vitest.importMock('./e');")).toEqual([['mock', './e']]);
    expect(specs("vitest.importActual<typeof Real>('./f');")).toEqual([['actual', './f']]);
    expect(specs("vi.importActual<T>('./g');", 'js')).toEqual([['actual', './g']]);
    const tsxRes = lexImports("vi.importActual?.<Foo>('./h');", 'tsx');
    expect(tsxRes.uncertain).toBe(false);
    expect(tsxRes.imports.map((r) => [r.kind, r.specifier])).toEqual([['actual', './h']]);
  });

  it('does not treat comparisons or .d.ts signatures as generic calls', () => {
    expect(specs("if (vi.mock < 1) { require('./a'); }", 'js')).toEqual([['require', './a']]);
    expect(specs("const x = vi.mock < a; const y = b > ('./c');", 'js')).toEqual([]);
    expect(specs('interface R { import<T>(id: string): Promise<T>; require<T>(id: string): T; }')).toEqual([]);
  });
});

describe('jest mock methods and optional calls (D3, F12)', () => {
  const specs = (src: string, dialect: 'ts' | 'js' = 'ts') =>
    lexImports(src, dialect).imports.map((r) => [r.kind, r.specifier]);

  it('records dontMock, deepUnmock, and unstable_mockModule', () => {
    expect(specs("jest.dontMock('./a');\njest.deepUnmock('./b');\njest.unstable_mockModule('./c', () => ({}));")).toEqual([
      ['mock', './a'],
      ['mock', './b'],
      ['mock', './c'],
    ]);
  });

  it('records optional-chained require, require.resolve, module.require, import.meta, mocks, and createRequire', () => {
    expect(specs("require?.('./a');", 'js')).toEqual([['require', './a']]);
    expect(specs("require?.resolve('./b');", 'js')).toEqual([['require-resolve', './b']]);
    expect(specs("require.resolve?.('./c');", 'js')).toEqual([['require-resolve', './c']]);
    expect(specs("require?.resolve?.('./d');", 'js')).toEqual([['require-resolve', './d']]);
    expect(specs("module?.require('./e');", 'js')).toEqual([['require', './e']]);
    expect(specs("module?.require?.('./f');", 'js')).toEqual([['require', './f']]);
    expect(specs("module?.require?.resolve?.('./g');", 'js')).toEqual([['require-resolve', './g']]);
    expect(specs("import.meta?.resolve('./h');")).toEqual([['meta-resolve', './h']]);
    expect(specs("import.meta.resolve?.('./i');")).toEqual([['meta-resolve', './i']]);
    expect(specs("vi?.mock('./j');\nvi.mock?.('./k');\nvitest?.mock?.('./l');")).toEqual([
      ['mock', './j'],
      ['mock', './k'],
      ['mock', './l'],
    ]);
    expect(specs("jest?.requireActual?.<T>('./m');\nvi.importActual<T>?.('./n');")).toEqual([
      ['actual', './m'],
      ['actual', './n'],
    ]);
    const globRes = lexImports("import.meta?.glob?.('./*.ts');\nimport.meta?.globEager?.('./*.js');", 'ts');
    expect(globRes.imports.map((r) => [r.kind, r.patterns])).toEqual([
      ['glob', ['./*.ts']],
      ['glob', ['./*.js']],
    ]);
    expect(specs("createRequire?.(import.meta.url)?.('./o');", 'js')).toEqual([['require', './o']]);
    expect(specs("createRequire(import.meta.url)?.resolve?.('./p');", 'js')).toEqual([['require-resolve', './p']]);
    expect(specs("const load = createRequire?.(import.meta.url);\nload?.('./q');\nload?.resolve?.('./r');", 'js')).toEqual([
      ['require', './q'],
      ['require-resolve', './r'],
    ]);
    expect(specs("const m = createRequire(import.meta.url)?.('./s');", 'js')).toEqual([['require', './s']]);
    expect(specs("const p = createRequire(import.meta.url)?.resolve?.('./t');", 'js')).toEqual([['require-resolve', './t']]);
  });
});

describe('ASI block after call and require.resolve second argument (F11, F10)', () => {
  const specs = (src: string) => lexImports(src, 'js').imports.map((r) => [r.kind, r.specifier]);

  it('recognizes calls with string/template arguments followed by a block statement', () => {
    expect(specs("require('./a')\n{\n  const x = 1\n}")).toEqual([['require', './a']]);
    expect(specs('require(`./b`)\n{}')).toEqual([['require', './b']]);
    expect(specs("require('./a' + b)\n{}")).toEqual([['require', null]]);
    expect(specs('require(`${d}/x`)\n{}')).toEqual([['require', null]]);
    expect(specs("import('./c')\n{}")).toEqual([['dynamic', './c']]);
    expect(specs("require.resolve('./d')\n{}")).toEqual([['require-resolve', './d']]);
    expect(specs("import.meta.resolve('./e')\n{}")).toEqual([['meta-resolve', './e']]);
  });

  it('still treats method definitions with parameter lists as non-calls', () => {
    expect(specs('class C { foo(a) {} require(a) {} require(a, b) {} require({ a }) {} }')).toEqual([]);
  });

  it('makes relative or /-rooted require.resolve with a second argument uncertain, keeping bare and trailing commas', () => {
    expect(specs("require.resolve('./x', { paths: ['/tmp'] });")).toEqual([['require-resolve', null]]);
    expect(specs("require.resolve('../x', opts);")).toEqual([['require-resolve', null]]);
    expect(specs("require.resolve('.', opts);")).toEqual([['require-resolve', null]]);
    expect(specs("require.resolve('..', opts);")).toEqual([['require-resolve', null]]);
    expect(specs("require.resolve('/abs/x', opts);")).toEqual([['require-resolve', null]]);
    expect(specs("createRequire(import.meta.url).resolve('./x', { paths });")).toEqual([['require-resolve', null]]);
    expect(specs("require.resolve('./x', );")).toEqual([['require-resolve', './x']]);
    expect(specs("require.resolve('pkg', { paths: ['/tmp'] });")).toEqual([['require-resolve', 'pkg']]);
    expect(specs("import.meta.resolve('./x', parent);")).toEqual([['meta-resolve', './x']]);
  });
});

describe('import.meta.glob caseSensitive: false (F3c)', () => {
  const globOf = (src: string) => {
    const [rec] = lexImports(src, 'ts').imports;
    return rec;
  };

  it('folds ASCII letters outside braces and classes, and handles negated globs', () => {
    expect(globOf("import.meta.glob('./plugins/a*.ts', { eager: true, caseSensitive: false });")?.patterns).toEqual([
      './[pP][lL][uU][gG][iI][nN][sS]/[aA]*.[tT][sS]',
    ]);
    expect(globOf("import.meta.glob(['./a.ts', '!./Draft-*.ts'], { caseSensitive: false });")?.patterns).toEqual([
      './[aA].[tT][sS]',
      '!./[dD][rR][aA][fF][tT]-*.[tT][sS]',
    ]);
  });

  it('expands small flat braces without [ and preserves [!...] / [^...] and same-case ranges', () => {
    expect(globOf("import.meta.glob('./*.{ts,mts}', { caseSensitive: false });")?.patterns).toEqual([
      './*.{ts,tS,Ts,TS,mts,mtS,mTs,mTS,Mts,MtS,MTs,MTS}',
    ]);
    expect(globOf("import.meta.glob('./[a-c].ts', { caseSensitive: false });")?.patterns).toEqual(['./[a-cA-C].[tT][sS]']);
    expect(globOf("import.meta.glob('./[!a-c].ts', { caseSensitive: false });")?.patterns).toEqual(['./[!a-cA-C].[tT][sS]']);
    expect(globOf("import.meta.glob('./[^A-C].ts', { caseSensitive: false });")?.patterns).toEqual(['./[^a-cA-C].[tT][sS]']);
    expect(globOf("import.meta.glob('./[a].ts', { caseSensitive: false });")?.patterns).toEqual(['./[aA].[tT][sS]']);
  });

  it('falls back to patterns: null on cross-case ranges, unclosed brackets, nested/wildcard/large braces', () => {
    expect(globOf("import.meta.glob('./[A-f].ts', { caseSensitive: false });")?.patterns).toBeNull();
    expect(globOf("import.meta.glob('./[a.ts', { caseSensitive: false });")?.patterns).toBeNull();
    expect(globOf("import.meta.glob('./{a,{b,c}}.ts', { caseSensitive: false });")?.patterns).toBeNull();
    expect(globOf("import.meta.glob('./{*.ts,*.js}', { caseSensitive: false });")?.patterns).toBeNull();
    expect(globOf("import.meta.glob('./{abcdefg}.ts', { caseSensitive: false });")?.patterns).toBeNull();
  });

  it('treats non-literal caseSensitive as false, keeps explicit true case-sensitive, and ignores nested keys', () => {
    expect(globOf("import.meta.glob('./a.ts', { caseSensitive: flag });")?.patterns).toEqual(['./[aA].[tT][sS]']);
    expect(globOf("import.meta.glob('./a.ts', { caseSensitive: !0 });")?.patterns).toEqual(['./[aA].[tT][sS]']);
    expect(globOf("import.meta.glob('./a.ts', { caseSensitive });")?.patterns).toEqual(['./[aA].[tT][sS]']);
    expect(globOf("import.meta.glob('./a.ts', { caseSensitive: true });")?.patterns).toEqual(['./a.ts']);
    const nested = globOf("import.meta.glob('./a.ts', { other: { base: 'x', caseSensitive: false } });");
    expect(nested?.base).toBeUndefined();
    expect(nested?.patterns).toEqual(['./a.ts']);
  });

  it('folds base when caseSensitive: false, or falls back to patterns: null when base has glob metachars', () => {
    const withBase = globOf("import.meta.glob('./*.ts', { base: './Plugins', caseSensitive: false });");
    expect(withBase?.base).toBe('./[pP][lL][uU][gG][iI][nN][sS]');
    expect(withBase?.patterns).toEqual(['./*.[tT][sS]']);
    expect(globOf("import.meta.glob('./*.ts', { base: './Plugins/*', caseSensitive: false });")?.patterns).toBeNull();
  });
});

describe('require used as a value (HANDOFF §8 item 6)', () => {
  const specs = (src: string, dialect: 'ts' | 'tsx' | 'js' = 'ts') =>
    lexImports(src, dialect).imports.map((r) => [r.kind, r.specifier]);

  it('emits a non-literal require record for bare value uses', () => {
    expect(specs("const r = require; r('./x');", 'js')).toEqual([['require', null]]);
    expect(specs('let r; r = require;', 'js')).toEqual([['require', null]]);
    expect(specs('foo(require);', 'js')).toEqual([['require', null]]);
    expect(specs('foo(a, require);', 'js')).toEqual([['require', null]]);
    expect(specs("const scss = (source, map, options, load = require) => load('sass');", 'ts')).toEqual([['require', null]]);
    expect(specs('const x = cond ? f : require;', 'js')).toEqual([['require', null]]);
    expect(specs('const x = cond ? require : f;', 'js')).toEqual([['require', null]]);
    expect(specs('const x = { require };', 'js')).toEqual([['require', null]]);
    expect(specs('foo({ require });', 'js')).toEqual([['require', null]]);
    expect(specs('const x = { r: require };', 'js')).toEqual([['require', null]]);
    expect(specs('const x = [require];', 'js')).toEqual([['require', null]]);
    expect(specs('function f() { return require; }', 'js')).toEqual([['require', null]]);
    expect(specs('const f = () => require;', 'js')).toEqual([['require', null]]);
    expect(specs('module.exports = require;', 'js')).toEqual([['require', null]]);
    expect(specs('export default require;', 'js')).toEqual([['require', null]]);
    expect(specs('export { require };', 'js')).toEqual([['require', null]]);
    expect(specs("const x = (require)('./x');", 'js')).toEqual([['require', null]]);
    expect(specs('switch (x) { case require: break; }', 'js')).toEqual([['require', null]]);
    expect(specs('const s = `${require}`;', 'js')).toEqual([['require', null]]);
    expect(specs('const el = <Comp req={require} />;', 'tsx')).toEqual([['require', null]]);
    expect(specs('class C { x = require; m() { return require; } }', 'ts')).toEqual([
      ['require', null],
      ['require', null],
    ]);
    expect(specs('type Str = string\nfoo(require)', 'ts')).toEqual([['require', null]]);
    expect(specs('const o = { type: 1, const: 2, require };', 'js')).toEqual([['require', null]]);
    expect(specs('const { a = require } = obj;', 'js')).toEqual([['require', null]]);
    expect(specs('function f({ a = require } = {}) {}', 'js')).toEqual([['require', null]]);
  });

  it('handles the Yarn esbuild require shim, Function methods, indexing, module.require, and require.main.require', () => {
    const yarnShim =
      'var Ae=(t=>typeof require<"u"?require:typeof Proxy<"u"?new Proxy(t,{get:(e,r)=>(typeof require<"u"?require:e)[r]}):t)(function(t){if(typeof require<"u")return require.apply(this,arguments);});';
    expect(specs(yarnShim, 'js')).toEqual([
      ['require', null],
      ['require', null],
      ['require', null],
    ]);
    expect(specs('require.call(null, "./x");', 'js')).toEqual([['require', null]]);
    expect(specs('const bound = require.bind(null);', 'js')).toEqual([['require', null]]);
    expect(specs("require['resolve']('./x');", 'js')).toEqual([['require', null]]);
    expect(specs("require[fn]('./x');", 'js')).toEqual([['require', null]]);
    expect(specs('const r = module.require; foo(module.require);', 'js')).toEqual([
      ['require', null],
      ['require', null],
    ]);
    expect(specs("require.main.require('./x');", 'js')).toEqual([['require', null]]);
    expect(specs('const r = require.main.require;', 'js')).toEqual([['require', null]]);
    expect(specs('const r = require.resolve;', 'js')).toEqual([['require', null]]);
  });

  it('does not flag typeof, safe members, object keys, bindings, imports/exports, enums, class fields, labels, or types', () => {
    const nonValues = [
      'if (typeof require < "u") {}',
      'const isFn = typeof require === "function";',
      'type R = typeof require;',
      'const m = typeof module.require;',
      'obj.require; obj.require("./x"); window.require.config({});',
      'global.process?.mainModule?.require?.("node:async_hooks");',
      'delete require.cache[id]; Object.keys(require.cache);',
      'if (require.main === module) {}',
      'require.extensions[".custom"] = fn;',
      'require.resolve.paths("./x");',
      'const o = { require: 1, other: () => ({ require: "off" }) };',
      'type M = { mainModule?: { require?: (s: string) => void }; require: string };',
      'interface I { require: number; p: require; }',
      'const require = 1; let a = 1, require = 2; var require;',
      'const require = createRequire(import.meta.url);',
      'function require(x: string) {} export function require() {} function* require() {}',
      'const { __dirname, require } = createEsmUtils(import.meta.url);',
      'const { require: req } = obj; const { a: require } = obj; const { a: { require } } = obj;',
      'const [require] = arr; ({ require } = obj); ([require] = arr);',
      'const f1 = (require) => 1; const f2 = require => 1; const f3 = (require: any) => 1;',
      'const f4 = ({ require }) => 1; const f5 = ({ require = fn }) => 1;',
      'function f6(require, { a: require }: { require: number }, x: require): require { return x; }',
      'for (const require of xs) {} for (const { require } of xs) {} for ({ require } of xs) {}',
      'try {} catch (require) {} try {} catch ({ require }) {}',
      'export type { require }; export { type require };',
      'type require = number; var a: require = 42; let b: require | null = null;',
      'const c = x as require; const d = x satisfies require;',
      'enum UnderscoreOptions { forbid = 1, allow, require }',
      'class C { require: string; require = 1; require?: number; require!: string; }',
      'require: while (0) { break require; continue require; }',
      'new require(/* comment */); require();',
    ];
    for (const code of nonValues) {
      expect(specs(code, 'ts'), code).toEqual([]);
    }
    expect(
      specs('import { require } from "mod"; import require from "mod"; import * as require from "mod"; import { x as require } from "mod";', 'ts'),
    ).toEqual([
      ['static', 'mod'],
      ['static', 'mod'],
      ['static', 'mod'],
      ['static', 'mod'],
    ]);
    expect(specs('export { require } from "mod"; export { x as require } from "mod";', 'ts')).toEqual([
      ['reexport', 'mod'],
      ['reexport', 'mod'],
    ]);
    expect(specs('const x = <Comp a={type} b={module} />;', 'tsx')).toEqual([]);
    expect(specs("const require = createRequire(import.meta.url);\nrequire('./a');", 'js')).toEqual([['require', './a']]);
  });
});

describe('regex state after postfix !, }, and ASI (F8, D8)', () => {
  const specs = (src: string, dialect: 'ts' | 'tsx' | 'js' = 'ts') =>
    lexImports(src, dialect).imports.map((r) => [r.kind, r.specifier]);

  it('keeps regexOk false after TypeScript postfix ! in ts and tsx (F8)', () => {
    const bangRel = 'const a: number | null = 10;\nconst ratio = a! / 2; const mod = require("../src/secret.ts"); // ok\n';
    expect(lexImports(bangRel, 'ts')).toMatchObject({
      uncertain: false,
      diagnostics: [],
    });
    expect(specs(bangRel, 'ts')).toEqual([['require', '../src/secret.ts']]);
    expect(specs(bangRel, 'tsx')).toEqual([['require', '../src/secret.ts']]);

    const bangBare = 'const ratio = a! / 2; const mod = require("secret-pkg"); // ok\n';
    expect(specs(bangBare, 'ts')).toEqual([['require', 'secret-pkg']]);
    expect(lexImports(bangBare, 'ts').diagnostics).toEqual([]);

    const postfixForms = [
      'const r = foo()! / 2; require("./a"); // ok',
      'const r = arr[0]! / 2; require("./a"); // ok',
      'const r = (a)! / 2; require("./a"); // ok',
      'const r = this.#x! / 2; require("./a"); // ok',
      'const r = x!! / 2; require("./a"); // ok',
      'const r = "s"! / 2; require("./a"); // ok',
      'const r = 1! / 2; require("./a"); // ok',
    ];
    for (const code of postfixForms) {
      const res = lexImports(code, 'ts');
      expect(res.diagnostics, code).toEqual([]);
      expect(res.imports.map((r) => [r.kind, r.specifier]), code).toEqual([['require', './a']]);
    }

    const tsxCompare = lexImports('const ok = a! < b; import("./x");', 'tsx');
    expect(tsxCompare.diagnostics).toEqual([]);
    expect(tsxCompare.imports.map((r) => [r.kind, r.specifier])).toEqual([['dynamic', './x']]);
  });

  it('keeps regexOk true after prefix ! (including ASI newline and JS dialect)', () => {
    const prefixForms: [string, 'ts' | 'tsx' | 'js'][] = [
      ['const m = !/x/.test(s); import("./a");', 'ts'],
      ['if (!/\'/.test(s)) import("./a");', 'ts'],
      ['if (ok) !/"/.test(s); import("./a");', 'ts'],
      ['const m = a + !/"/.test(s); import("./a");', 'tsx'],
      ['const m = !!/\'"/.test(s); import("./a");', 'ts'],
      ['const m = a !== /"/.source; import("./a");', 'ts'],
      ['const a = 1\n!/"/.test(s); import("./a");', 'ts'],
      ['const m = !/"/.test(s); import("./a");', 'js'],
    ];
    for (const [code, dialect] of prefixForms) {
      const res = lexImports(code, dialect);
      expect(res.diagnostics, code).toEqual([]);
      expect(res.imports.map((r) => [r.kind, r.specifier]), code).toEqual([['dynamic', './a']]);
    }
  });

  it('emits ambiguous-slash when / after } swallows quotes, backticks, or import/require', () => {
    const braceRel = lexImports('const c = {} / 2; const mod = require("../src/brace.ts"); // ok\n', 'js');
    expect(braceRel.uncertain).toBe(true);
    expect(braceRel.diagnostics.map((d) => d.code)).toContain('ambiguous-slash');

    const braceBare = lexImports('const c = {} / 2; const mod = require("secret-pkg"); // ok\n', 'js');
    expect(braceBare.uncertain).toBe(true);
    expect(braceBare.diagnostics).toEqual([{ code: 'ambiguous-slash', line: 1 }]);

    const braceNoQuote = lexImports('const c = {} / 2; const mod = require(x); // ok\n', 'js');
    expect(braceNoQuote.uncertain).toBe(true);
    expect(braceNoQuote.diagnostics).toEqual([{ code: 'ambiguous-slash', line: 1 }]);

    const castBeforeSlash = lexImports(
      'const a = {} as any / 2; const b = {}\nconst c = b / 2; const mod = require("../src/brace.ts"); // ok\n',
      'ts',
    );
    expect(castBeforeSlash.uncertain).toBe(false);
    expect(castBeforeSlash.imports.map((r) => [r.kind, r.specifier])).toEqual([['require', '../src/brace.ts']]);

    const cleanBlockRegex = lexImports('if (ok) { a(); } /x/.test(y); import("./a");', 'js');
    expect(cleanBlockRegex.uncertain).toBe(false);
    expect(cleanBlockRegex.imports.map((r) => [r.kind, r.specifier])).toEqual([['dynamic', './a']]);
  });

  it('handles ASI line-initial regexes and emits ambiguous-slash across quotes and backticks (F8, D8)', () => {
    const asiQuote = lexImports('type Str = string\n/"/.test("x"); const mod = require("../src/asi.ts"); /"/.test("y")\n', 'ts');
    expect(asiQuote.uncertain).toBe(true);
    expect(asiQuote.diagnostics).toEqual([{ code: 'ambiguous-slash', line: 2 }]);
    expect(asiQuote.imports.map((r) => [r.kind, r.specifier])).toEqual([['require', '../src/asi.ts']]);

    const asiImport = lexImports(
      "import x from '../src/brace.ts'\n/'/.test(x); const mod = require('../src/asi-import.ts'); /'/.test(x)\n",
      'js',
    );
    expect(asiImport.uncertain).toBe(true);
    expect(asiImport.diagnostics).toEqual([{ code: 'ambiguous-slash', line: 2 }]);
    expect(asiImport.imports.map((r) => [r.kind, r.specifier])).toEqual([
      ['static', '../src/brace.ts'],
      ['require', '../src/asi-import.ts'],
    ]);

    const asiTick = lexImports("type T = string\n/`/.test('a')\nimport { s } from '../src/tick.ts'\nconst t = /`/\n", 'ts');
    expect(asiTick.uncertain).toBe(true);
    expect(asiTick.diagnostics).toEqual([{ code: 'ambiguous-slash', line: 2 }]);
    expect(asiTick.imports.map((r) => [r.kind, r.specifier])).toEqual([['static', '../src/tick.ts']]);

    const cleanAsi = lexImports('type S = string\n/abc/.test(x); import("./a");', 'ts');
    expect(cleanAsi.uncertain).toBe(false);
    expect(cleanAsi.imports.map((r) => [r.kind, r.specifier])).toEqual([['dynamic', './a']]);

    const typedVar = lexImports('let s: string\n/"/.test(x); import("./b");', 'ts');
    expect(typedVar.uncertain).toBe(true);
    expect(typedVar.diagnostics).toEqual([{ code: 'ambiguous-slash', line: 2 }]);
    expect(typedVar.imports.map((r) => [r.kind, r.specifier])).toEqual([['dynamic', './b']]);

    const multilineDiv = lexImports("const k = x // ' comment\n  / 2; import('./r11'); const k2 = 2 / 3;", 'ts');
    expect(multilineDiv.uncertain).toBe(false);
    expect(multilineDiv.imports.map((r) => [r.kind, r.specifier])).toEqual([['dynamic', './r11']]);
  });
});
