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
  );

  const real = fc.tuple(fc.constantFrom('static', 'side-effect', 'reexport', 'dynamic', 'require'), fc.integer({ min: 0, max: 999 })).map(([kind, n]) => {
    const specifier = `./m${n}`;
    const code = {
      static: `import x${n} from '${specifier}';`,
      'side-effect': `import "${specifier}";`,
      reexport: `export * from '${specifier}';`,
      dynamic: `const v${n} = await import(\`${specifier}\`);`,
      require: `const r${n} = require('${specifier}');`,
    }[kind];
    return { kind, specifier, code };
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
