import { describe, expect, it } from 'vitest';

import { toRepoPath } from '../../src/record/path.ts';

describe('toRepoPath', () => {
  it('answers for the root it is given, whichever root was asked about before', () => {
    expect(toRepoPath('/one', '/one/a.ts')).toBe('a.ts');
    expect(toRepoPath('/two', '/one/a.ts')).toBeNull();
    expect(toRepoPath('/two', '/two/a.ts')).toBe('a.ts');
    expect(toRepoPath('/one', '/one/a.ts')).toBe('a.ts');
  });

  it.each([
    ['/repo', '/repo/src/a.ts', 'src/a.ts'],
    ['/repo', '/repo', ''],
    ['/repo', '/repo/', ''],
    ['/repo', '/repository/x', null],
    ['/repo', '/repo/../other/a.ts', null],
    ['/repo', 'file:///repo/src/a.ts', 'src/a.ts'],
    ['C:\\repo', 'C:\\repo\\src\\a.ts', 'src/a.ts'],
    ['C:\\repo', 'c:/repo/src/a.ts', 'src/a.ts'],
    ['C:\\repo', 'file:///C:/repo/src/a.ts', 'src/a.ts'],
    ['C:\\repo', 'file:///c:/repo/src/a.ts', 'src/a.ts'],
    ['C:\\repo', 'D:\\repo\\src\\a.ts', null],
    ['C:\\repo', 'C:\\Repo\\src\\a.ts', 'src/a.ts'],
    ['C:\\repo', 'c:\\REPO\\src\\a.ts', 'src/a.ts'],
    ['C:\\repo', 'file:///c:/REPO/src/a.ts', 'src/a.ts'],
    ['C:\\repo', '\\\\?\\C:\\repo\\src\\a.ts', 'src/a.ts'],
    ['C:\\repo', '//?/C:/repo/src/a.ts', 'src/a.ts'],
    ['C:\\repo', '\\\\.\\C:\\repo\\src\\a.ts', 'src/a.ts'],
    ['C:\\repo', 'C:\\REPO\\SRC\\a.ts', 'SRC/a.ts'],
    ['\\\\srv\\share\\repo', '\\\\?\\UNC\\srv\\share\\repo\\src\\a.ts', 'src/a.ts'],
    ['\\\\srv\\share\\repo', '\\\\SRV\\Share\\repo\\src\\a.ts', 'src/a.ts'],
    ['\\\\srv\\share\\repo', '\\\\srv\\share\\other\\src\\a.ts', null],
    ['C:\\repo', 'src/a.ts', null],
  ] as const)('maps %s from root %s to %s', (root, location, expected) => {
    expect(toRepoPath(root, location)).toBe(expected);
  });
});
