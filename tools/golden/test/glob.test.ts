import { describe, expect, it } from 'vitest';
import { GlobError, globMatcher } from '../src/oracle/glob.ts';

const matches = (pattern: string, ...paths: string[]): boolean[] => paths.map(globMatcher(pattern));

describe('globMatcher', () => {
  it('matches letter case exactly, on every OS', () => {
    expect(matches('src/g/*.ts', 'src/g/a.ts', 'src/g/A.TS', 'Src/g/a.ts')).toEqual([true, false, false]);
    expect(matches('packages/*-plugin', 'packages/foo-plugin', 'packages/Foo-PLUGIN')).toEqual([true, false]);
    expect(matches('[a-c].ts', 'b.ts', 'B.ts')).toEqual([true, false]);
  });

  it('reads * within one segment', () => {
    expect(matches('src/*.ts', 'src/a.ts', 'src/sub/a.ts', 'src/a.js', 'src/.a.ts')).toEqual([true, false, false, false]);
    expect(matches('a*b', 'ab', 'axxb', 'a/b')).toEqual([true, true, false]);
  });

  it('reads ** as any number of segments, none included', () => {
    expect(matches('src/**/a.ts', 'src/a.ts', 'src/x/a.ts', 'src/x/y/a.ts', 'lib/a.ts', 'src/.x/a.ts')).toEqual([true, true, true, false, false]);
    expect(matches('a/**', 'a', 'a/b/c', 'b')).toEqual([true, true, false]);
    expect(matches('**', 'x', 'x/y.ts', '.x')).toEqual([true, true, false]);
  });

  it('reads ? as one character', () => {
    expect(matches('a?.ts', 'ab.ts', 'a.ts', 'abc.ts')).toEqual([true, false, false]);
  });

  it('reads {a,b} alternation, nested, across segments and with an empty option', () => {
    expect(matches('{a,b}.ts', 'a.ts', 'b.ts', 'c.ts')).toEqual([true, true, false]);
    expect(matches('{src,lib/x}/*.ts', 'src/a.ts', 'lib/x/a.ts', 'lib/a.ts')).toEqual([true, true, false]);
    expect(matches('{a,{b,c}}.ts', 'c.ts', 'd.ts')).toEqual([true, false]);
    expect(matches('a{,b}.ts', 'a.ts', 'ab.ts', 'ac.ts')).toEqual([true, true, false]);
  });

  it('reads [...] classes, ranges and their negations', () => {
    expect(matches('[ab].ts', 'a.ts', 'c.ts')).toEqual([true, false]);
    expect(matches('[a-c].ts', 'b.ts', 'd.ts')).toEqual([true, false]);
    expect(matches('[!a].ts', 'b.ts', 'a.ts')).toEqual([true, false]);
    expect(matches('[^a].ts', 'b.ts', 'a.ts')).toEqual([true, false]);
  });

  it('reads (, ), |, +, braces and commas inside a class as members', () => {
    expect(matches('[+(]x.ts', '+x.ts', '(x.ts', 'x.ts')).toEqual([true, true, false]);
    expect(matches('[{,}]x.ts', '{x.ts', ',x.ts', '}x.ts', 'ax.ts')).toEqual([true, true, true, false]);
  });

  it('takes every other character literally, and a leading dot only from a literal dot', () => {
    expect(matches('a.b$c@d!e^f=g,h.ts', 'a.b$c@d!e^f=g,h.ts', 'aXb$c@d!e^f=g,h.ts')).toEqual([true, false]);
    expect(matches('.*', '.eslintrc', 'eslintrc')).toEqual([true, false]);
    expect(matches('*', '.eslintrc', 'a')).toEqual([false, true]);
  });

  it('throws on any other syntax, naming the pattern', () => {
    const unsupported = [
      '@(a|b).ts', '+(a).ts', '!(a).ts', '?(a).ts', '*(a).ts', '(a|b).ts', 'a|b.ts', 'a)b.ts', '[a-z]+.json', 'a+b.ts',
      'a\\*.ts', '[[:alpha:]].ts', '[ab.ts', '{a,b.ts', 'a}.ts', '{a}.ts', '{1..3}.ts', '[c-a].ts',
    ];
    for (const pattern of unsupported) {
      expect(() => globMatcher(pattern), pattern).toThrow(GlobError);
      expect(() => globMatcher(pattern), pattern).toThrow(JSON.stringify(pattern));
    }
  });
});
