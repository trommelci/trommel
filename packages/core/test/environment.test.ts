import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { DEFAULT_TRACKED, envHash, environment, hashEnvironment } from '../src/environment.ts';

type Proc = NonNullable<Parameters<typeof environment>[1]>;

const proc = {
  versions: { node: '26.4.1' },
  platform: 'linux',
  arch: 'x64',
  env: { TZ: 'UTC', EMPTY: '' },
} as unknown as Proc;

describe('environment', () => {
  it('names the runtime by its full version', () => {
    expect(environment([], proc)).toEqual({
      runtime: 'node 26.4.1',
      platform: 'linux-x64',
      image: null,
      'env/TZ': 'UTC',
      'env/LANG': null,
      'env/LC_ALL': null,
      'env/NODE_ENV': null,
      'env/NODE_OPTIONS': null,
    });
  });

  it('reads ImageOS as the image', () => {
    const withImage = { ...proc, env: { ...proc.env, ImageOS: 'ubuntu24' } } as unknown as Proc;
    expect(environment([], withImage)['image']).toBe('ubuntu24');
  });

  it('adds tracked variables after the defaults, once each', () => {
    const env = environment(['TZ', 'EMPTY'], proc);
    expect(env['env/EMPTY']).toBe('');
    const keys = Object.keys(env);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(['runtime', 'platform', 'image', ...DEFAULT_TRACKED.map((n) => `env/${n}`), 'env/EMPTY']);
  });

  it('reads no variable that is not tracked', () => {
    const withExtra = { ...proc, env: { ...proc.env, SECRET: 'hidden' } } as unknown as Proc;
    expect(Object.keys(environment([], withExtra))).toEqual([
      'runtime',
      'platform',
      'image',
      ...DEFAULT_TRACKED.map((n) => `env/${n}`),
    ]);
  });

  it('takes the preload out of NODE_OPTIONS', () => {
    const preload = 'file:///x/preload.js';
    const withBoth = {
      ...proc,
      env: { NODE_OPTIONS: '--max-old-space-size=4096 --import file:///x/preload.js' },
    } as unknown as Parameters<typeof environment>[1];
    expect(environment([], withBoth, preload)['env/NODE_OPTIONS']).toBe('--max-old-space-size=4096');

    const onlyPreload = {
      ...proc,
      env: { NODE_OPTIONS: '--import=file:///x/preload.js' },
    } as unknown as Parameters<typeof environment>[1];
    expect(environment([], onlyPreload, preload)['env/NODE_OPTIONS']).toBeNull();

    expect(environment([], withBoth, null)['env/NODE_OPTIONS']).toBe('--max-old-space-size=4096 --import file:///x/preload.js');
  });

  it('describes this process by default', () => {
    expect(environment([])['platform']).toBe(`${process.platform}-${process.arch}`);
  });
});

describe('envHash', () => {
  it('is the SHA-256 of the value, so a record never holds the value itself', () => {
    expect(envHash('UTC')).toBe(createHash('sha256').update('UTC').digest('hex'));
  });

  it('tells an empty value from an unset one', () => {
    expect(envHash('')).toMatch(/^[0-9a-f]{64}$/);
    expect(envHash(null)).toBeNull();
  });

  it('hashes every value', () => {
    expect(hashEnvironment({ runtime: 'node 26.4.1', image: null })).toEqual({
      runtime: envHash('node 26.4.1'),
      image: null,
    });
  });
});
