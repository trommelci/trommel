// A throwaway git repository for tests: one commit holding the given files, made the way
// packages/cli/test/cli.test.ts makes its repositories.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// The tests remove their temporary directories with the tool's own Windows-safe removal.
export { removeDir } from '../src/remove.ts';

export interface Fixture {
  readonly dir: string;
  readonly commit: string;
  readonly tree: string;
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
