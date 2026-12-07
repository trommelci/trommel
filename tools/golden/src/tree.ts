// Gets a pinned tree into a tool-owned cache, verified, and adds the golden config to it as a commit
// that is identical on every machine. Git is run with execFile, never through a shell.

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { dirName } from './pins.ts';
import type { Pin } from './pins.ts';
import { removeDir } from './remove.ts';

export interface Golden {
  readonly commit: string;
  readonly tree: string;
  readonly configBlob: string;
}

export class TreeError extends Error {
  override readonly name = 'TreeError';
}

export const CONFIG_NAME = 'trommel.config.json';
const ANY_WANT = ['--upload-pack', 'git -c uploadpack.allowAnySHA1InWant=true upload-pack'];

interface Run {
  readonly cwd: string;
  readonly input?: Uint8Array;
  readonly env?: Record<string, string>;
}

/**
 * `env` without its `GIT_` variables, matched in any case because Windows names are. They choose the
 * repository, the object store and extra config (a hook exports GIT_DIR, GIT_CONFIG_COUNT adds keys),
 * so they would decide where git reads and writes and what it makes.
 */
export function withoutGitVariables(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !/^GIT_/i.test(name)));
}

function git(args: string[], { cwd, input, env }: Run): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...withoutGitVariables(process.env), ...env } }, (error, stdout, stderr) => {
      if (error !== null) {
        reject(new Error(`git ${args.join(' ')} failed: ${stderr.trim() || error.message}`));
      } else {
        resolve(stdout);
      }
    });
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(input);
  });
}

async function holdsPin(dir: string, pin: Pin): Promise<boolean> {
  try {
    await git(['cat-file', '-e', `${pin.commit}^{commit}`], { cwd: dir });
    return (await git(['rev-parse', `${pin.commit}^{tree}`], { cwd: dir })).trim() === pin.tree;
  } catch {
    return false;
  }
}

/** The repository directory `<cacheDir>/<dirName>` when it holds the pinned commit with the pinned
 * tree, else null. Never fetches. */
export async function verifyPin(pin: Pin, cacheDir: string): Promise<string | null> {
  const dir = join(cacheDir, dirName(pin));
  return existsSync(dir) && (await holdsPin(dir, pin)) ? dir : null;
}

/** Returns `<cacheDir>/<dirName>` holding the pinned commit, fetching it from `from` (a directory of
 * clones) or from the pin's URL only when the cache does not already hold it with the pinned tree. */
export async function fetchPin(pin: Pin, cacheDir: string, from: string | null): Promise<string> {
  const held = await verifyPin(pin, cacheDir);
  if (held !== null) {
    return held;
  }
  const dir = join(cacheDir, dirName(pin));
  // The cache is tool-owned: whatever is in the way is replaced.
  removeDir(dir);
  mkdirSync(dir, { recursive: true });
  await git(['init', '-q', `--object-format=${pin.objectFormat}`], { cwd: dir });
  const source = from === null ? pin.url : pathToFileURL(join(from, dirName(pin))).href;
  const fetch = ['fetch', '--depth', '1', '--no-tags', source, pin.commit];
  try {
    try {
      await git(fetch, { cwd: dir });
    } catch (error) {
      if (from === null) {
        throw error;
      }
      // A local clone may refuse a want by commit id; the setting applies to that one process only.
      await git(['fetch', ...ANY_WANT, ...fetch.slice(1)], { cwd: dir });
    }
  } catch (error) {
    throw new TreeError(`${pin.name}: cannot fetch commit ${pin.commit} (${(error as Error).message})`);
  }
  let tree: string;
  try {
    tree = (await git(['rev-parse', `${pin.commit}^{tree}`], { cwd: dir })).trim();
  } catch (error) {
    throw new TreeError(`${pin.name}: commit ${pin.commit} did not arrive (${(error as Error).message})`);
  }
  if (tree !== pin.tree) {
    throw new TreeError(`${pin.name}: commit ${pin.commit} has tree ${tree}, but the pin says ${pin.tree}`);
  }
  return dir;
}

/** The pinned tree plus the golden config at the root, committed with a fixed author, committer and
 * date, so the commit id depends only on the pin and the config bytes. */
export async function goldenCommit(repoDir: string, pin: Pin, config: Uint8Array): Promise<Golden> {
  const cwd = repoDir;
  const entries = await git(['ls-tree', '-z', pin.tree], { cwd });
  if (entries.split('\0').some((entry) => entry.endsWith(`\t${CONFIG_NAME}`))) {
    throw new TreeError(`${pin.name}: the pinned tree already has a root ${CONFIG_NAME}`);
  }
  const configBlob = (await git(['hash-object', '-w', '--stdin'], { cwd, input: config })).trim();
  const tree = (await git(['mktree', '-z'], { cwd, input: Buffer.from(`${entries}100644 blob ${configBlob}\t${CONFIG_NAME}\0`) })).trim();
  const env: Record<string, string> = {};
  for (const role of ['AUTHOR', 'COMMITTER']) {
    env[`GIT_${role}_NAME`] = 'trommel-golden';
    env[`GIT_${role}_EMAIL`] = 'golden@trommel.invalid';
    env[`GIT_${role}_DATE`] = '2026-11-21T00:00:00Z';
  }
  // The user's config files still apply, and a non-UTF-8 i18n.commitEncoding would add an `encoding`
  // header to the commit, so the encoding is pinned.
  const commit = (await git(['-c', 'i18n.commitEncoding=UTF-8', 'commit-tree', tree, '-m', 'golden'], { cwd, env })).trim();
  return { commit, tree, configBlob };
}
