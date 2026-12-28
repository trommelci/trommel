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

/** Not `fs.cpSync`: on Windows, Node 22's writes to another folder when the path has a letter outside ASCII. */
function copyTree(from: string, to: string): void {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const [source, target] = [join(from, entry.name), join(to, entry.name)];
    if (entry.isDirectory()) {
      copyTree(source, target);
    } else {
      fs.copyFileSync(source, target);
    }
  }
}

/**
 * Copy a named fixture repository into a fresh git repository, without the files of `remove`, applying extra
 * files and directory links first.
 * `installed` gives it an empty `node_modules`. Vite writes its bundled configuration into the nearest one, and
 * into the repository where there is none, which keeps every transformed module in every record.
 */
export function fixtureRepo(
  name: string,
  options?: {
    parent?: string;
    remove?: readonly string[];
    extra?: Readonly<Record<string, string>>;
    links?: Readonly<Record<string, string>>;
    installed?: boolean;
  },
): string {
  const baseParent = options?.parent ?? tmpdir();
  fs.mkdirSync(baseParent, { recursive: true });
  const dir = fs.mkdtempSync(join(baseParent, `trommel-${name}-`));
  copyTree(join(FIXTURES_DIR, name), dir);

  for (const path of options?.remove ?? []) {
    fs.rmSync(join(dir, path));
  }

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

  if (options?.installed === true) {
    fs.mkdirSync(join(dir, 'node_modules'), { recursive: true });
  }

  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return fs.realpathSync.native(dir);
}
