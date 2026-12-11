// What bench/golden-graph.ts needs to measure T6 on a golden tree (design:
// docs/superpowers/specs/2026-12-11-t6-golden-graphs-design.md): the file to edit, the edit commit,
// a check that the edit left the graph's structure alone, and the plan's report. Nothing here
// fetches.

import { execFile } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalJson, isLexed, reverseReach } from '@trommel/core';
import type { Graph, TrommelMap } from '@trommel/core';
import { removeDir } from './remove.ts';
import { withoutGitVariables } from './tree.ts';
import type { Golden } from './tree.ts';

/** What the edit appends to the edited file. */
export const EDIT_LINE = '\n// trommel-golden edit\n';

/** A refusal: the measurement would not be what T6 asks for. */
export class T6Error extends Error {
  override readonly name = 'T6Error';
}

export interface Target {
  readonly path: string;
  readonly testsReaching: number;
}

const REGULAR = new Set(['100644', '100755']);

/**
 * The regular, lexed file with no `u:` node that the most tests reach; ties go to the path that
 * sorts first. One reverse reach per candidate: seconds at prettier's size, outside every timing.
 */
export function pickEditTarget(map: Pick<TrommelMap, 'nodes' | 'tests' | 'snapshot'>, graph: Graph): Target {
  const testIds = map.tests.flatMap((test) => graph.id(`f:${test}`) ?? []);
  let best: Target | null = null;
  for (const [mode, , path] of map.snapshot) {
    if (!REGULAR.has(mode) || !isLexed(path) || `u:${path}` in map.nodes) {
      continue;
    }
    const id = graph.id(`f:${path}`);
    if (id === undefined) {
      continue;
    }
    const { reached } = reverseReach(graph, [id]);
    const testsReaching = testIds.filter((test) => reached[test] === 1).length;
    if (best === null || testsReaching > best.testsReaching || (testsReaching === best.testsReaching && path < best.path)) {
      best = { path, testsReaching };
    }
  }
  if (best === null) {
    throw new T6Error('no certain lexed file to edit');
  }
  return best;
}

export interface Edit {
  readonly commit: string;
  readonly tree: string;
  readonly blob: string;
}

/** The edit commit's identity, fixed so that its id depends only on its tree and parent. */
const IDENTITY: Record<string, string> = {};
for (const role of ['AUTHOR', 'COMMITTER']) {
  IDENTITY[`GIT_${role}_NAME`] = 'trommel-golden';
  IDENTITY[`GIT_${role}_EMAIL`] = 'golden@trommel.invalid';
  IDENTITY[`GIT_${role}_DATE`] = '2026-12-11T00:00:00Z';
}

/** git in `cwd` without the caller's `GIT_` variables, plus `env`; stdout as bytes. */
function git(cwd: string, args: string[], { input, env }: { input?: Uint8Array; env?: Record<string, string> } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, { cwd, encoding: 'buffer', maxBuffer: 1 << 28, env: { ...withoutGitVariables(process.env), ...env } }, (error, stdout, stderr) => {
      if (error !== null) {
        reject(new Error(`git ${args.join(' ')} failed: ${stderr.toString('utf8').trim() || error.message}`));
      } else {
        resolve(stdout);
      }
    });
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(input);
  });
}

const text = async (cwd: string, args: string[], options?: { input?: Uint8Array; env?: Record<string, string> }): Promise<string> =>
  (await git(cwd, args, options)).toString('utf8').trim();

/**
 * A commit on top of `base` whose only change appends EDIT_LINE to `path`, a regular file of
 * `base`, keeping its mode. Its tree is written through a temporary index, and its author,
 * committer, date and message are fixed, so its id is the same on every machine.
 */
export async function editCommit(repoDir: string, base: Pick<Golden, 'commit' | 'tree'>, path: string): Promise<Edit> {
  const listing = (await git(repoDir, ['ls-tree', '-z', base.commit, '--', path])).toString('utf8');
  const entries = listing.split('\0').filter((entry) => entry !== '');
  const match = entries.length === 1 ? /^(\d+) (\w+) ([0-9a-f]+)\t(.*)$/s.exec(entries[0]!) : null;
  if (match?.[4] !== path || match[2] !== 'blob' || !REGULAR.has(match[1]!)) {
    throw new T6Error(`${path} is not a regular file of ${base.commit}`);
  }
  const mode = match[1]!;
  const bytes = await git(repoDir, ['cat-file', 'blob', match[3]!]);
  const edited = Buffer.concat([bytes, Buffer.from(EDIT_LINE, 'utf8')]);
  // With --stdin and no --path, git applies no filters: the blob is these bytes.
  const blob = await text(repoDir, ['hash-object', '-w', '--stdin'], { input: edited });
  const scratch = mkdtempSync(join(tmpdir(), 'golden-edit-'));
  let tree: string;
  try {
    const env = { GIT_INDEX_FILE: join(scratch, 'index') };
    await git(repoDir, ['read-tree', base.tree], { env });
    await git(repoDir, ['update-index', '--cacheinfo', `${mode},${blob},${path}`], { env });
    tree = await text(repoDir, ['write-tree'], { env });
  } finally {
    removeDir(scratch);
  }
  // The user's config still applies, so the commit encoding is pinned, as goldenCommit pins it.
  const commit = await text(repoDir, ['-c', 'i18n.commitEncoding=UTF-8', 'commit-tree', tree, '-p', base.commit, '-m', 'trommel-golden edit'], { env: IDENTITY });
  return { commit, tree, blob };
}

/** Whether two maps have the same node keys and the same edges: only node hashes may differ. */
export function sameStructure(a: Pick<TrommelMap, 'nodes' | 'edges'>, b: Pick<TrommelMap, 'nodes' | 'edges'>): boolean {
  const keys = (map: Pick<TrommelMap, 'nodes'>): string => canonicalJson(Object.keys(map.nodes).sort());
  return keys(a) === keys(b) && canonicalJson(a.edges) === canonicalJson(b.edges);
}

/** How many tests the plan's static reachability would run, from `trommel plan`'s stdout. A plan
 * that fell back to running every test, without a map or at L3 (selectStatic's runAll), is
 * refused: its time is not a plan's. */
export function planSelected(stdout: string): number {
  let report: unknown;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new T6Error(`not a plan report: ${stdout.slice(0, 80)}`);
  }
  if (typeof report !== 'object' || report === null) {
    throw new T6Error(`not a plan report: ${stdout.slice(0, 80)}`);
  }
  const { fallback, escalations, wouldRun } = report as { fallback?: unknown; escalations?: unknown; wouldRun?: unknown };
  if (typeof fallback === 'string') {
    throw new T6Error(`the plan could not use the map (${fallback}), so it ran every test`);
  }
  const l3 = Array.isArray(escalations) ? (escalations as { level?: unknown; cause?: unknown }[]).find((escalation) => escalation.level === 'L3') : undefined;
  if (l3 !== undefined) {
    throw new T6Error(`the plan ran every test at L3 (${String(l3.cause)})`);
  }
  if (typeof wouldRun !== 'number' || !Number.isInteger(wouldRun)) {
    throw new T6Error(`not a plan report: it has no wouldRun count`);
  }
  return wouldRun;
}
