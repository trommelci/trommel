// A throwaway git repository for tests: one commit holding the given files, made the way
// packages/cli/test/cli.test.ts makes its repositories.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export interface Fixture {
  readonly dir: string;
  readonly commit: string;
  readonly tree: string;
}

/**
 * Removes a temporary directory, retrying while Windows still holds a handle on it. The retries are
 * ours: on Node 26 `rmSync`'s `maxRetries` does not retry this EPERM (it throws after about 2 ms).
 */
export function removeDir(dir: string): void {
  const sleep = new Int32Array(new SharedArrayBuffer(4));
  for (let attempt = 1; ; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 50 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'ENOTEMPTY')) {
        throw error;
      }
      Atomics.wait(sleep, 0, 0, 100);
    }
  }
}

export function makeRepo(files: Record<string, string>, dir?: string): Fixture {
  const root = dir ?? mkdtempSync(join(tmpdir(), 'golden-repo-'));
  mkdirSync(root, { recursive: true });
  const git = (...args: string[]): string =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'fixture');
  return { dir: root, commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}') };
}
