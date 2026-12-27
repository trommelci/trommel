import { describe, expect, it } from 'vitest';

import { turnOffModuleCache, versionBeside } from '../src/module-cache.ts';
import { vitestBin, vitestVersion } from './helpers/vitest-bin.ts';

const FLAGS = ['--coverage.enabled=true', '--coverage.provider=custom'];

function edited(version: string | null, ...rest: string[]): string[] {
  const argv = ['node', 'vitest.mjs', 'run', ...FLAGS, ...rest];
  turnOffModuleCache(argv, version);
  return argv.slice(3);
}

describe('turnOffModuleCache', () => {
  it.each([
    ['5.1.0', '--fsModuleCache=false'],
    ['6.0.0', '--fsModuleCache=false'],
    ['4.0.11', '--experimental.fsModuleCache=false'],
    ['4.1.11', '--experimental.fsModuleCache=false'],
  ])('adds the option of Vitest %s in front of the coverage flags', (version, option) => {
    expect(edited(version, 'filter', '--', 'more')).toEqual([option, ...FLAGS, 'filter', '--', 'more']);
  });

  it.each(['3.0.6', '4.0.10', '5.0.0-beta.1', 'junk', null])('changes nothing for Vitest %s', (version) => {
    expect(edited(version, '--fsModuleCache')).toEqual([...FLAGS, '--fsModuleCache']);
  });

  it('changes nothing in a command that trommel record did not rewrite', () => {
    const argv = ['node', 'vitest.mjs', 'list'];
    turnOffModuleCache(argv, '5.1.0');
    expect(argv).toEqual(['node', 'vitest.mjs', 'list']);
  });

  it.each([
    ['5.1.0', ['--fsModuleCache']],
    ['5.1.0', ['--fsModuleCache=true']],
    ['5.1.0', ['--fsModuleCache', 'true']],
    ['5.1.0', ['--fs-module-cache']],
    ['5.1.0', ['--no-fsModuleCache']],
    ['4.1.11', ['--experimental.fsModuleCache']],
    ['4.1.11', ['--experimental.fsModuleCache=true']],
    ['4.1.11', ['--experimental.fsModuleCache', 'false']],
    ['4.1.11', ['--no-experimental.fsModuleCache']],
  ])("takes out the user's own option on Vitest %s: %j", (version, own) => {
    const option = version.startsWith('5') ? '--fsModuleCache=false' : '--experimental.fsModuleCache=false';
    expect(edited(version, 'a', ...own, 'b')).toEqual([option, ...FLAGS, 'a', 'b']);
  });

  it('keeps a filter after the flag, another option, and what follows --', () => {
    expect(edited('5.1.0', '--fsModuleCache', 'a', '--fsModuleCachePath=p', '--', '--fsModuleCache')).toEqual([
      '--fsModuleCache=false',
      ...FLAGS,
      'a',
      '--fsModuleCachePath=p',
      '--',
      '--fsModuleCache',
    ]);
  });
});

describe('versionBeside', () => {
  it('reads the version of the Vitest under test, and null where there is none', () => {
    expect(versionBeside(vitestBin())).toBe(vitestVersion());
    expect(versionBeside(import.meta.filename)).toBeNull();
    expect(versionBeside('/no/such/vitest.mjs')).toBeNull();
  });
});
