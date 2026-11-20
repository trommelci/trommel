import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dirName, parsePins } from '../src/pins.ts';

const HONO = {
  name: 'honojs/hono',
  url: 'https://github.com/honojs/hono.git',
  commit: '75ff8e3ea18485589816881c6278bc9783e56602',
  tree: '8b92624c4bf568f56ebf8b4532458432b40f7e6b',
  objectFormat: 'sha1',
};

describe('parsePins', () => {
  it('reads the six pins in order', () => {
    const pins = parsePins(readFileSync(new URL('../repos.json', import.meta.url), 'utf8'));
    expect(pins.map(dirName)).toEqual(['honojs__hono', 'excalidraw__excalidraw', 'vuejs__core', 'toss__es-toolkit', 'prettier__prettier', 'typescript-eslint__typescript-eslint']);
    expect(pins[0]).toEqual({ name: 'honojs/hono', url: 'https://github.com/honojs/hono.git', commit: '75ff8e3ea18485589816881c6278bc9783e56602', tree: '8b92624c4bf568f56ebf8b4532458432b40f7e6b', objectFormat: 'sha1' });
  });

  it.each([
    ['a short commit', { commit: '75ff8e3' }, /commit/],
    ['an upper-case tree', { tree: '8B92624C4BF568F56EBF8B4532458432B40F7E6B' }, /tree/],
    ['a 64-character commit under sha1', { commit: 'a'.repeat(64) }, /commit/],
    ['a URL that is not the name', { url: 'https://github.com/other/x.git' }, /url/],
    ['a name without an owner', { name: 'hono', url: 'https://github.com/hono.git' }, /name/],
    ['an unknown field', { extra: 1 }, /extra/],
    ['an unknown object format', { objectFormat: 'md5' }, /objectFormat/],
  ])('refuses %s', (_, change, message) => {
    expect(() => parsePins(JSON.stringify({ repos: [{ ...HONO, ...change }] }))).toThrow(message);
  });

  it('accepts sha256 hashes of 64 characters', () => {
    const pin = { ...HONO, commit: 'a'.repeat(64), tree: 'b'.repeat(64), objectFormat: 'sha256' };
    expect(parsePins(JSON.stringify({ repos: [pin] }))).toEqual([pin]);
  });

  it('refuses a repeated name', () => {
    expect(() => parsePins(JSON.stringify({ repos: [HONO, HONO] }))).toThrow(/twice/);
  });

  it('names the repository in the message', () => {
    expect(() => parsePins(JSON.stringify({ repos: [{ ...HONO, commit: 'x' }] }))).toThrow(/honojs\/hono/);
  });

  it('refuses text that is not JSON or not the shape', () => {
    expect(() => parsePins('{')).toThrow(/JSON/);
    expect(() => parsePins('[]')).toThrow(/repos/);
    expect(() => parsePins(JSON.stringify({ repos: [] }))).toThrow(/repos/);
  });
});
