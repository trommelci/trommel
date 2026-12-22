import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';

const FIXTURES_DIR = resolve(import.meta.dirname, '..', 'fixtures');

function git(cwd: string, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args],
    { cwd, stdio: 'pipe' },
  );
}

/** Copy a named fixture repository into a fresh git repository, applying extra files and directory links first. */
export function fixtureRepo(
  name: string,
  options?: { parent?: string; extra?: Record<string, string>; links?: Record<string, string> },
): string {
  const baseParent = options?.parent ?? tmpdir();
  fs.mkdirSync(baseParent, { recursive: true });
  const dir = fs.mkdtempSync(join(baseParent, `trommel-${name}-`));
  fs.cpSync(join(FIXTURES_DIR, name), dir, { recursive: true });

  if (options?.extra !== undefined) {
    for (const [relPath, content] of Object.entries(options.extra)) {
      const abs = join(dir, relPath);
      fs.mkdirSync(dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content);
    }
  }

  if (options?.links !== undefined) {
    for (const [linkRel, targetRel] of Object.entries(options.links)) {
      const linkAbs = join(dir, linkRel);
      fs.mkdirSync(dirname(linkAbs), { recursive: true });
      const targetAbs = targetRel.startsWith('.') ? resolve(dirname(linkAbs), targetRel) : resolve(dir, targetRel);
      if (process.platform === 'win32') {
        fs.symlinkSync(targetAbs, linkAbs, 'junction');
      } else {
        fs.symlinkSync(relative(dirname(linkAbs), targetAbs), linkAbs, 'dir');
      }
    }
  }

  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return fs.realpathSync.native(dir);
}
