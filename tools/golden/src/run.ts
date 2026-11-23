// One pin, end to end (spec §7): the golden commit, the map the CLI builds from it, the five
// containment checks against TypeScript, the accepted list and the summary. It reads git objects
// only and never fetches: the caller hands it a verified repository directory.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitVfs, lexImportsFromBytes, dialectOf, lsTree, readBlobs, TreeIndex } from '@trommel/core';
import { applyAccepted } from './accepted.ts';
import type { Accepted, Applied } from './accepted.ts';
import { buildGolden } from './build.ts';
import type { Built } from './build.ts';
import { checkConfigs, checkImports, checkPackages, checkResolution, checkTests, evidenceOf, pickFiles } from './check.ts';
import type { Disagreement } from './check.ts';
import { GlobError, globMatcher } from './oracle/glob.ts';
import { TreeHost } from './oracle/host.ts';
import { Resolutions } from './oracle/resolve.ts';
import { importSites } from './oracle/sites.ts';
import type { SiteScan } from './oracle/sites.ts';
import { WorkspaceError, workspaceMembers } from './oracle/workspaces.ts';
import { knownGapPatterns } from './patterns.ts';
import type { Pin } from './pins.ts';
import { renderSummary, summarize } from './summary.ts';
import type { Summary } from './summary.ts';
import { goldenCommit, TreeError } from './tree.ts';

/** Something wrong with the setup, not with the engine: the caller exits 2. */
export class SetupError extends Error {
  override readonly name = 'SetupError';
}

export interface PinResult {
  readonly summary: Summary;
  readonly rendered: string;
  /** Every finding before acceptance, sorted. */
  readonly found: readonly Disagreement[];
  readonly accepted: readonly Accepted[];
  readonly applied: Applied;
}

const CHECK_ORDER = ['imports', 'resolution', 'configs', 'packages', 'tests'];
const compare = (a: string | number, b: string | number): number => (a < b ? -1 : a > b ? 1 : 0);

export function sortFindings(found: readonly Disagreement[]): Disagreement[] {
  const key = (d: Disagreement): (string | number)[] => [CHECK_ORDER.indexOf(d.check), d.file, d.line, d.specifier ?? '', d.mode ?? '', d.expected ?? '', d.detail];
  return [...found].sort((a, b) => {
    const left = key(a);
    const right = key(b);
    for (let i = 0; i < left.length; i++) {
      const order = compare(left[i]!, right[i]!);
      if (order !== 0) {
        return order;
      }
    }
    return 0;
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

interface Planned {
  readonly root: string;
  readonly inside: readonly ((path: string) => boolean)[];
  readonly outside: readonly ((path: string) => boolean)[];
}

/**
 * The projects of the golden config that Trommel plans, read before anything is built so that a bad
 * config fails fast. Every project must name `include` and `exclude`, so check 5 never relies on a
 * default it did not read.
 */
function plannedProjects(pin: Pin, configPath: string, config: Uint8Array): Planned[] {
  const where = `${pin.name}: ${configPath}`;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(config));
  } catch (error) {
    throw new SetupError(`${where}: not valid JSON (${(error as Error).message})`);
  }
  const projects = isRecord(parsed) ? parsed['projects'] : undefined;
  if (!Array.isArray(projects) || projects.length === 0) {
    throw new SetupError(`${where}: needs a "projects" array whose every project names include and exclude`);
  }
  const planned: Planned[] = [];
  projects.forEach((project: unknown, i) => {
    const entry = isRecord(project) ? project : {};
    const name = typeof entry['name'] === 'string' ? entry['name'] : `projects[${i}]`;
    const { include, exclude } = entry;
    const isPatterns = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');
    if (!isPatterns(include) || !isPatterns(exclude)) {
      throw new SetupError(`${where}: project ${name} must name both include and exclude`);
    }
    if ((entry['runner'] !== 'vitest' && entry['runner'] !== 'jest') || entry['mode'] === 'results-only') {
      return;
    }
    const root = (typeof entry['root'] === 'string' ? entry['root'] : '').replace(/\/+$/, '');
    planned.push({ root, inside: include.map((pattern) => globMatcher(pattern)), outside: exclude.map((pattern) => globMatcher(pattern)) });
  });
  return planned;
}

/** The tree's files each planned project's patterns match (check 5): below its `root`, some `include` and no `exclude`. */
function matchedTests(planned: readonly Planned[], files: readonly string[]): string[] {
  const matched = new Set<string>();
  for (const { root, inside, outside } of planned) {
    for (const file of files) {
      if (root !== '' && !file.startsWith(`${root}/`)) {
        continue;
      }
      const relative = root === '' ? file : file.slice(root.length + 1);
      if (inside.some((match) => match(relative)) && !outside.some((match) => match(relative))) {
        matched.add(file);
      }
    }
  }
  return [...matched].sort(compare);
}

/** Builds and checks one pin. `repoDir` holds the pinned tree, verified; `config` is the golden config's bytes. */
export async function analyzePin(pin: Pin, repoDir: string, config: Uint8Array, configPath: string, accepted: readonly Accepted[]): Promise<PinResult> {
  try {
    return await analyze(pin, repoDir, config, configPath, accepted);
  } catch (error) {
    if (error instanceof TreeError || error instanceof WorkspaceError || error instanceof GlobError) {
      throw new SetupError(`${pin.name}: ${error.message}`);
    }
    if (error instanceof SetupError) {
      throw error;
    }
    // Anything else (git failing on a corrupt cache, say) is a setup problem too: exit 1 means drift only.
    throw new SetupError(`${pin.name}: ${(error as Error).message}`);
  }
}

async function analyze(pin: Pin, repoDir: string, config: Uint8Array, configPath: string, accepted: readonly Accepted[]): Promise<PinResult> {
  const planned = plannedProjects(pin, configPath, config);
  const golden = await goldenCommit(repoDir, pin, config);
  const scratch = mkdtempSync(join(tmpdir(), 'golden-scratch-'));
  let built: Built;
  try {
    built = await buildGolden(repoDir, golden.commit, scratch);
  } catch (error) {
    throw new SetupError(`${pin.name}: cannot build the map with ${configPath}: ${(error as Error).message}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const { map } = built;

  const vfs = await GitVfs.load(repoDir, TreeIndex.build(await lsTree(repoDir, golden.commit)));
  const members = workspaceMembers(vfs);
  const resolutions = new Resolutions(new TreeHost(vfs, members), vfs);

  const picked = pickFiles(vfs.files()).filter((path) => vfs.kind(path) === 'file');
  const blobs = await readBlobs(repoDir, picked.map((path) => vfs.oid(path)!));
  const decoder = new TextDecoder('utf-8');
  const scans = new Map<string, SiteScan>();
  const found: Disagreement[] = [];
  let files = 0;
  let unparsed = 0;
  let sites = 0;
  let landed = 0;
  for (const path of picked) {
    const bytes = blobs.get(vfs.oid(path)!)!;
    const scan = importSites(path, decoder.decode(bytes));
    scans.set(path, scan);
    if (`u:${path}` in map.uncertain) {
      continue;
    }
    if (scan.parseErrors > 0) {
      unparsed++;
      continue;
    }
    files++;
    sites += scan.sites.length;
    const landings = scan.sites.map((site) => resolutions.land(path, site));
    landed += landings.reduce((sum, here) => sum + here.length, 0);
    const evidence = evidenceOf(map, path);
    found.push(
      ...checkImports(path, scan, lexImportsFromBytes(bytes, dialectOf(path))),
      ...checkResolution(path, scan, landings, evidence, false),
      ...checkConfigs(path, resolutions.configsOf(path), evidence, false),
      ...checkPackages(path, scan, landings, map),
    );
  }
  found.push(...checkTests(matchedTests(planned, vfs.files()), map));

  const sorted = sortFindings(found);
  const applied = applyAccepted(sorted, accepted);
  const summary = summarize({
    pin,
    golden,
    built,
    patterns: knownGapPatterns(scans, vfs, members, map),
    totals: { files, unparsed, sites, resolutions: landed, disagreements: sorted.length, accepted: applied.accepted, open: applied.open },
  });
  return { summary, rendered: renderSummary(summary), found: sorted, accepted, applied };
}
