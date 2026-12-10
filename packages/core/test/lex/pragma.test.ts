import { describe, expect, it } from 'vitest';

import { jsxImportSources } from '../../src/lex/pragma.ts';

describe('jsxImportSources', () => {
  it('reads a pragma in the leading JSDoc comment, as hono writes it, as certain', () => {
    expect(jsxImportSources('/** @jsxImportSource ../../jsx */\nimport { x } from "y";\n')).toEqual({ sources: [{ source: '../../jsx', line: 1 }], certain: true });
    expect(jsxImportSources('/** @jsxImportSource ../ */\n')).toEqual({ sources: [{ source: '../', line: 1 }], certain: true });
  });

  it('reads leading line comments and multi-line block comments, after a byte-order mark and a hashbang', () => {
    expect(jsxImportSources('// @jsxImportSource preact\n')).toEqual({ sources: [{ source: 'preact', line: 1 }], certain: true });
    expect(jsxImportSources('\uFEFF#!/usr/bin/env node\n/**\n * A view.\n * @jsxImportSource @emotion/react\n */\n')).toEqual({
      sources: [{ source: '@emotion/react', line: 4 }],
      certain: true,
    });
    expect(jsxImportSources('// one\n\n/* two */ /*@jsxImportSource solid-js*/\n')).toEqual({ sources: [{ source: 'solid-js', line: 3 }], certain: true });
  });

  it('reads a pragma anywhere else too, but not as certain: TypeScript reads only leading comments', () => {
    expect(jsxImportSources("'use client';\n/** @jsxImportSource preact */\n")).toEqual({ sources: [{ source: 'preact', line: 2 }], certain: false });
    expect(jsxImportSources('const a = 1;\n// @jsxImportSource preact\n')).toEqual({ sources: [{ source: 'preact', line: 2 }], certain: false });
  });

  it('counts a pragma inside a string as a source, never as certain', () => {
    expect(jsxImportSources('const s = "/** @jsxImportSource preact */";\n')).toEqual({ sources: [{ source: 'preact', line: 1 }], certain: false });
  });

  it('keeps a leading pragma uncertain when some transformer would not read it', () => {
    // Babel reads a pragma only at the start of a comment line, and `///` leaves a slash there.
    expect(jsxImportSources('/// @jsxImportSource preact\n').certain).toBe(false);
    expect(jsxImportSources('// see @jsxImportSource preact\n').certain).toBe(false);
    // Babel matches the name exactly; TypeScript lowercases it.
    expect(jsxImportSources('// @jsximportsource preact\n')).toEqual({ sources: [{ source: 'preact', line: 1 }], certain: false });
    expect(jsxImportSources('// @jsxImportSource preact react\n').certain).toBe(false);
  });

  it('ends a source at a comment close, and lists each source once', () => {
    expect(jsxImportSources('/** @jsxImportSource ../jsx*/\n').sources).toEqual([{ source: '../jsx', line: 1 }]);
    expect(jsxImportSources('// @jsxImportSource a\n// @jsxImportSource b\n// @jsxImportSource a\n').sources).toEqual([
      { source: 'a', line: 1 },
      { source: 'b', line: 2 },
    ]);
  });

  it('finds nothing without a pragma, or a pragma without a source', () => {
    expect(jsxImportSources('const a = <div />;\n')).toEqual({ sources: [], certain: false });
    expect(jsxImportSources('/** @jsxImportSource */\n')).toEqual({ sources: [], certain: false });
    expect(jsxImportSources('// @jsxImportSourceX preact\n')).toEqual({ sources: [], certain: false });
    expect(jsxImportSources('/** @jsx h */\n')).toEqual({ sources: [], certain: false });
  });

  it('counts CRLF and CR line breaks', () => {
    expect(jsxImportSources('// a\r\n// b\r// @jsxImportSource preact\r\n').sources).toEqual([{ source: 'preact', line: 3 }]);
  });
});
