// Capture scopes for recorder evidence: test file, worker, and run (design §4.3, DECISIONS 64 item 3).
import { canonicalJson } from '../canonical-json.ts';
import type { Outcome, ProjectEvidence, RunEvidence, Window } from './evidence.ts';
import { compareStrings, compareUnrecorded } from './file.ts';
import { toRepoPath } from './path.ts';
import type { Unrecorded, UnrecordedReason } from './types.ts';

/** Recorder evidence violates an invariant (e.g. two windows in one isolated worker or a missing window). */
export class EvidenceError extends Error {
  override readonly name = 'EvidenceError';
}

export interface Held {
  readonly project: string;
  readonly test: string;
  readonly windows: readonly Window[];
}

export interface Scoped {
  readonly held: readonly Held[];
  readonly unrecorded: readonly Unrecorded[];
}

function compareWindows(a: Window, b: Window): number {
  return (
    compareStrings(a.worker, b.worker) ||
    a.pid - b.pid ||
    a.threadId - b.threadId ||
    compareStrings(canonicalJson(a), canonicalJson(b))
  );
}

function repoTestPath(root: string, location: string): string {
  const rel = toRepoPath(root, location);
  if (rel === null || rel === '') {
    throw new EvidenceError(`test path is outside repository: ${JSON.stringify(location)}`);
  }
  return rel;
}

function unrecordedReason(project: ProjectEvidence, state: Outcome['state']): UnrecordedReason | null {
  if (project.mode === 'browser') {
    return 'browser';
  }
  if (project.mode === 'typecheck') {
    return 'typecheck';
  }
  if (state === 'fail') {
    return 'failed';
  }
  if (state === 'skip') {
    return 'skipped';
  }
  return null;
}

/** Assign each outcome to its held windows or its unrecorded reason, enforcing isolation and completeness checks. */
export function scopeEvidence(run: RunEvidence): Scoped {
  const projects = new Map<string, ProjectEvidence>();
  for (const project of run.projects) {
    if (projects.has(project.name)) {
      throw new EvidenceError(`duplicate project ${JSON.stringify(project.name)}`);
    }
    projects.set(project.name, project);
  }

  const projectWindows = new Map<string, Window[]>();
  const namedNonIsolated = new Set<string>();
  const isolatedByTest = new Map<string, Window[]>();
  const seenWorkers = new Map<string, { readonly project: string; readonly isolated: boolean }>();
  const workerWindows = new Map<string, Window[]>();

  for (const window of run.windows) {
    const project = projects.get(window.project);
    if (project === undefined) {
      throw new EvidenceError(`window names unknown project ${JSON.stringify(window.project)}`);
    }
    const prev = seenWorkers.get(window.worker);
    if (prev !== undefined && (prev.isolated || project.isolated)) {
      const isolatedProject = project.isolated ? project.name : prev.project;
      throw new EvidenceError(
        `isolated project ${JSON.stringify(isolatedProject)} received multiple windows from worker ${JSON.stringify(window.worker)}`,
      );
    }
    const sent = workerWindows.get(window.worker) ?? [];
    sent.push(window);
    workerWindows.set(window.worker, sent);
    seenWorkers.set(window.worker, { project: project.name, isolated: prev?.isolated === true || project.isolated });
    const testPaths = window.testFiles.map((file) => repoTestPath(run.root, file));
    if (project.isolated) {
      for (const testPath of new Set(testPaths)) {
        const key = `${project.name}\0${testPath}`;
        const list = isolatedByTest.get(key) ?? [];
        list.push(window);
        isolatedByTest.set(key, list);
      }
    } else {
      const list = projectWindows.get(project.name) ?? [];
      list.push(window);
      projectWindows.set(project.name, list);
      for (const testPath of testPaths) {
        namedNonIsolated.add(`${project.name}\0${testPath}`);
      }
    }
  }

  // A worker's module state carries over between the projects it serves, so a project that is not isolated
  // also gets every window sent by a worker that sent one of its windows (DECISIONS 64 item 3).
  for (const [name, list] of projectWindows) {
    const workers = new Set(list.map((window) => window.worker));
    const all = new Set<Window>(list);
    for (const worker of workers) {
      for (const window of workerWindows.get(worker) ?? []) {
        all.add(window);
      }
    }
    projectWindows.set(name, [...all]);
  }

  const seenOutcomes = new Map<string, Outcome['state']>();
  const held: Held[] = [];
  const unrecorded: Unrecorded[] = [];

  // A type-checked file depends on what the checker reads, which nothing records. A file that is a test too
  // gets no record either, because a record would speak for both.
  const checked = new Set<string>();
  for (const outcome of run.outcomes) {
    if (outcome.typecheck === true) {
      checked.add(`${outcome.project}\0${repoTestPath(run.root, outcome.test)}`);
    }
  }
  const reportedChecked = new Set<string>();

  for (const outcome of run.outcomes) {
    const project = projects.get(outcome.project);
    if (project === undefined) {
      throw new EvidenceError(`outcome names unknown project ${JSON.stringify(outcome.project)}`);
    }
    const test = repoTestPath(run.root, outcome.test);
    const outcomeKey = `${outcome.project}\0${test}`;
    if (checked.has(outcomeKey)) {
      if (!reportedChecked.has(outcomeKey)) {
        reportedChecked.add(outcomeKey);
        unrecorded.push({ test, project: outcome.project, reason: 'typecheck' });
      }
      continue;
    }
    const prevState = seenOutcomes.get(outcomeKey);
    if (prevState !== undefined) {
      if (prevState !== outcome.state) {
        throw new EvidenceError(
          `conflicting outcomes for ${JSON.stringify(test)} in project ${JSON.stringify(outcome.project)}`,
        );
      }
      continue;
    }
    seenOutcomes.set(outcomeKey, outcome.state);

    const reason = unrecordedReason(project, outcome.state);
    if (reason !== null) {
      unrecorded.push({ test, project: outcome.project, reason });
      continue;
    }

    const windows = project.isolated
      ? (isolatedByTest.get(outcomeKey) ?? [])
      : namedNonIsolated.has(outcomeKey)
        ? (projectWindows.get(outcome.project) ?? [])
        : [];
    if (windows.length === 0) {
      throw new EvidenceError(
        `passing test ${JSON.stringify(test)} in project ${JSON.stringify(outcome.project)} has no window`,
      );
    }
    held.push({
      project: outcome.project,
      test,
      windows: [...windows].sort(compareWindows),
    });
  }

  held.sort((a, b) => compareStrings(a.test, b.test) || compareStrings(a.project, b.project));
  unrecorded.sort(compareUnrecorded);
  return { held, unrecorded };
}
