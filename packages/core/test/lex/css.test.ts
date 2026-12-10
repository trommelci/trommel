import { describe, expect, it } from 'vitest';

import { isStylesheet, scanStylesheet, styleDialectOf, type StyleDialect, type StyleRecord } from '../../src/lex/css.ts';

const scan = (text: string, dialect: StyleDialect = 'css') => scanStylesheet(text, dialect);
const specs = (records: readonly StyleRecord[]) => records.map((record) => [record.kind, record.specifier, record.line]);

describe('styleDialectOf', () => {
  it.each([
    ['a.css', 'css'],
    ['a.module.css', 'css'],
    ['a.pcss', 'css'],
    ['a.postcss', 'css'],
    ['a.SCSS', 'scss'],
    ['a.sass', 'sass'],
    ['a.less', 'less'],
    ['a.styl', null],
    ['a.ts', null],
    ['css', null],
  ])('%s is %s', (path, dialect) => {
    expect(styleDialectOf(path)).toBe(dialect);
    expect(isStylesheet(path)).toBe(dialect !== null);
  });
});

describe('scanStylesheet', () => {
  it('reads every form of a CSS @import, and not the media queries after it', () => {
    const { records, diagnostics } = scan(
      [
        '@import "a.css";',
        "@import 'b.css' screen;",
        '@import url(c.css);',
        '@import url("d.css") print;',
        "@import url( 'e.css' ) projection, tv;",
        '@import "f.css" layer(base) supports(display: grid), screen;',
      ].join('\n'),
    );
    expect(diagnostics).toEqual([]);
    expect(specs(records)).toEqual([
      ['import', 'a.css', 1],
      ['import', 'b.css', 2],
      ['import', 'c.css', 3],
      ['import', 'd.css', 4],
      ['import', 'e.css', 5],
      ['import', 'f.css', 6],
    ]);
  });

  it("reads Sass's @use, @forward, a list of @imports and meta.load-css", () => {
    const text = [
      '@use "sass:math";',
      '@use "./vars" as v with (',
      '  $a: 1,',
      '  $b: 2',
      ');',
      '@forward "src/list" hide list-reset, $horizontal-list-gap;',
      '@import "rounded-corners", "text-shadow";',
      '.a { @include meta.load-css("theme/dark", $with: ("x": 1)); }',
    ].join('\n');
    expect(specs(scan(text, 'scss').records)).toEqual([
      ['use', 'sass:math', 1],
      ['use', './vars', 2],
      ['forward', 'src/list', 6],
      ['import', 'rounded-corners', 7],
      ['import', 'text-shadow', 7],
      ['load-css', 'theme/dark', 8],
    ]);
  });

  it('ends a statement at the line in the indented syntax, unless a bracket is open', () => {
    const text = ['@use "a"', '.x', '  color: red', '@use "b" with (', '  $c: 1)', '@forward "d"'].join('\n');
    expect(specs(scan(text, 'sass').records)).toEqual([
      ['use', 'a', 1],
      ['use', 'b', 4],
      ['forward', 'd', 6],
    ]);
  });

  it('skips comments and strings, and reads // as a comment only where the dialect has one', () => {
    const text = ['/* @import "no-1.css"; */', '.a { content: "@import \'no-2.css\'"; }', '// @import "scss-comment";', '@import "yes.css";'].join('\n');
    expect(specs(scan(text, 'scss').records)).toEqual([['import', 'yes.css', 4]]);
    expect(specs(scan(text, 'less').records)).toEqual([['import', 'yes.css', 4]]);
    // Plain CSS has no line comments: the extra record is an extra edge, never a missed one.
    expect(specs(scan(text, 'css').records)).toEqual([
      ['import', 'scss-comment', 3],
      ['import', 'yes.css', 4],
    ]);
  });

  it('reads url() in values, quoted or not, and keeps a // inside it', () => {
    const text = [
      '.a { background: url(img/a.png) no-repeat; }',
      ".b { background: url('b.png'); }",
      '.c { src: url(  "../fonts/c.woff2"  ) format("woff2"); }',
      '.d { background: url(http://x.example/d.png); } // a comment',
      '.e { background: url("data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\'/>"); }',
    ].join('\n');
    expect(specs(scan(text, 'scss').records)).toEqual([
      ['url', 'img/a.png', 1],
      ['url', 'b.png', 2],
      ['url', '../fonts/c.woff2', 3],
      ['url', 'http://x.example/d.png', 4],
      ['url', "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>", 5],
    ]);
  });

  it('gives a null specifier for what it cannot read: interpolation, variables and expressions', () => {
    const scss = ['@import $file;', '@use foo;', '@import "a-#{$b}";', '.x { background: url($img); }', '.y { background: url(#{$base}/y.png); }', '.z { background: url("a" + $b); }', '@include meta.load-css($theme);', '@import;'].join('\n');
    expect(specs(scan(scss, 'scss').records)).toEqual([
      ['import', null, 1],
      ['use', null, 2],
      ['import', null, 3],
      ['url', null, 4],
      ['url', null, 5],
      ['url', null, 6],
      ['load-css', null, 7],
      ['import', null, 8],
    ]);
    const less = ['@import "@{themes}/tidal-wave.less";', '.a { background: url("@{base}/a.png"); }', '.b { background: url(@img); }'].join('\n');
    expect(specs(scan(less, 'less').records)).toEqual([
      ['import', null, 1],
      ['url', null, 2],
      ['url', null, 3],
    ]);
    // Only Sass and Less interpolate inside strings.
    expect(specs(scan('@import "a-#{b}.css";', 'css').records)).toEqual([['import', 'a-#{b}.css', 1]]);
  });

  it("reads Less's import options and @plugin, and takes a variable named like a rule for a variable", () => {
    const text = ['@import (reference, optional) "foo";', '@import (css) url("bar.css");', '@plugin "my-plugin";', '@config: { a: b; }', '@import: 1;'].join('\n');
    expect(specs(scan(text, 'less').records)).toEqual([
      ['import', 'foo', 1],
      ['import', 'bar.css', 2],
      ['plugin', 'my-plugin', 3],
    ]);
  });

  it('reads CSS modules: composes … from and @value … from', () => {
    const text = [
      '.a { composes: b c from "./x.css"; }',
      '.d { composes: e from global; }',
      '.f { composes: g; }',
      ".h { composes: i from './y.css'; color: red; }",
      '.j { composes: k from $z; }',
      '@value primary, secondary from "./colors.css";',
      '@value small: (max-width: 599px);',
      '@value big from breakpoints;',
    ].join('\n');
    expect(specs(scan(text).records)).toEqual([
      ['composes', './x.css', 1],
      ['composes', './y.css', 4],
      ['composes', null, 5],
      ['value', './colors.css', 6],
      ['value', null, 8],
    ]);
  });

  it("reads Tailwind's @config, @plugin and @reference", () => {
    const text = ['@import "tailwindcss";', '@config "./tailwind.config.js";', '@plugin "@tailwindcss/forms";', '@reference "../app.css";'].join('\n');
    expect(specs(scan(text).records)).toEqual([
      ['import', 'tailwindcss', 1],
      ['config', './tailwind.config.js', 2],
      ['plugin', '@tailwindcss/forms', 3],
      ['reference', '../app.css', 4],
    ]);
  });

  it('decodes escapes in a string, and ignores rules it does not know', () => {
    const text = ['@charset "UTF-8";', '@namespace svg url(http://www.w3.org/2000/svg);', '@media print { .a { color: red; } }', '@import "sp\\61 ce.css";', "@import 'q\\'s.css';"].join('\n');
    expect(specs(scan(text).records)).toEqual([
      ['url', 'http://www.w3.org/2000/svg', 2],
      ['import', 'space.css', 4],
      ["import", "q's.css", 5],
    ]);
  });

  it('reports what it cannot finish reading', () => {
    expect(scan('.a {}\n/* open').diagnostics).toEqual([{ code: 'unterminated-comment', line: 2 }]);
    expect(scan('.a {}\n@import "open\n.b {}').diagnostics).toEqual([{ code: 'unterminated-string', line: 2 }]);
    expect(scan('.a { background: url(open').diagnostics).toEqual([{ code: 'unterminated-url', line: 1 }]);
    expect(specs(scan('.a {}\n@import "open\n.b {}').records)).toEqual([['import', null, 2]]);
  });

  it('counts lines across comments, strings and CRLF line ends', () => {
    const text = '/* one\r\n two */\r\n.a { content: "x\\\r\ny"; }\r\n@import "z.css";\r\n';
    expect(specs(scan(text).records)).toEqual([['import', 'z.css', 5]]);
  });
});
