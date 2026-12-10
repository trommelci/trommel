// The committed summary of a golden map: enough to see what a change to the engine did to it, small
// enough to review as a diff. `check` compares a fresh summary with the committed one byte for byte.

import { createHash } from 'node:crypto';
import { canonicalJsonPretty, DECLARED, DYNAMIC, forwardReach, isLexed, mapGraph, STATIC } from '@trommel/core';
import type { Built } from './build.ts';
import type { Patterns } from './patterns.ts';
import type { Pin } from './pins.ts';
import { sampleEdges } from './sample.ts';
import type { SampledEdge } from './sample.ts';
import type { Golden } from './tree.ts';

export interface CheckTotals {
  readonly files: number;
  readonly unparsed: number;
  readonly sites: number;
  readonly resolutions: number;
  readonly disagreements: number;
  readonly accepted: number;
  readonly open: number;
}

export interface Summary {
  readonly repo: string;
  readonly commit: string;
  readonly tree: string;
  readonly goldenTree: string;
  readonly engine: string;
  readonly config: string;
  readonly map: { readonly jsonSha256: string; readonly smapLength: number; readonly smapSha256: string };
  readonly counts: {
    readonly files: number;
    readonly lexed: number;
    readonly tests: number;
    readonly nodes: Record<string, number>;
    readonly edges: { readonly static: number; readonly dynamic: number; readonly declared: number };
    readonly uncertainFiles: number;
    readonly testsReachingUncertain: number;
  };
  readonly testsSha256: string;
  readonly uncertain: Readonly<Record<string, readonly string[]>>;
  readonly causes: Record<string, number>;
  readonly patterns: Patterns;
  readonly sample: SampledEdge[];
  readonly check: CheckTotals;
}

const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// The endings of the engine's reasons that follow a specifier or a package name (graph/static.ts).
// Each is matched at the end, because a specifier can be any string: empty, `a`, or with spaces.
const REASON_ENDINGS = [/ is unresolved \([^()]*\)$/, / depends on a config that cannot be read$/, / is not in \S+$/, /: there is no lockfile$/, /: [^:]+ has its own lockfile$/];
// What the engine writes in place of a specifier that is not a literal.
const NON_LITERAL = /^a [a-z-]+ import with a non-literal specifier$/;
// What the engine writes before the reasons of the imports the JSX automatic runtime adds (DECISIONS 44).
const JSX_RUNTIME = 'JSX automatic runtime: ';

/**
 * A reason without its `line N: ` prefix, and with the specifier or package name before its ending
 * named `<name>`. A non-literal import keeps its label; a reason with no such ending, as the lexer's,
 * stays as it is. A JSX runtime reason keeps its prefix, so it is a class of its own.
 */
export function causeClass(reason: string): string {
  const line = reason.replace(/^line \d+: /, '');
  const prefix = line.startsWith(JSX_RUNTIME) ? JSX_RUNTIME : '';
  const text = line.slice(prefix.length);
  for (const ending of REASON_ENDINGS) {
    const match = ending.exec(text);
    if (match !== null) {
      const subject = text.slice(0, match.index);
      return `${prefix}${NON_LITERAL.test(subject) ? subject : '<name>'}${match[0]}`;
    }
  }
  return line;
}

export function summarize(input: { pin: Pin; golden: Golden; built: Built; patterns: Patterns; totals: CheckTotals }): Summary {
  const { pin, golden, built, patterns, totals } = input;
  const { map } = built;
  const files = map.snapshot.filter(([mode]) => mode !== '040000');
  const nodes: Record<string, number> = {};
  for (const key of Object.keys(map.nodes)) {
    const kind = key.slice(0, key.indexOf(':'));
    nodes[kind] = (nodes[kind] ?? 0) + 1;
  }
  const edges = { static: 0, dynamic: 0, declared: 0 };
  for (const out of Object.values(map.edges)) {
    for (const provenance of Object.values(out)) {
      edges.static += provenance & STATIC ? 1 : 0;
      edges.dynamic += provenance & DYNAMIC ? 1 : 0;
      edges.declared += provenance & DECLARED ? 1 : 0;
    }
  }
  const graph = mapGraph(map);
  const uncertainIds = Object.keys(map.uncertain).flatMap((key) => graph.id(key) ?? []);
  let testsReachingUncertain = 0;
  for (const test of map.tests) {
    const id = graph.id(`f:${test}`);
    if (id !== undefined) {
      const reached = forwardReach(graph, [id]);
      testsReachingUncertain += uncertainIds.some((u) => reached[u] === 1) ? 1 : 0;
    }
  }
  const causes: Record<string, number> = {};
  for (const reasons of Object.values(map.uncertain)) {
    for (const reason of reasons) {
      const cause = causeClass(reason);
      causes[cause] = (causes[cause] ?? 0) + 1;
    }
  }
  return {
    repo: pin.name,
    commit: pin.commit,
    tree: pin.tree,
    goldenTree: golden.tree,
    engine: map.engine,
    config: golden.configBlob,
    map: { jsonSha256: sha256(built.json), smapLength: built.smap.length, smapSha256: sha256(built.smap) },
    counts: {
      files: files.length,
      lexed: files.filter(([, , path]) => isLexed(path)).length,
      tests: map.tests.length,
      nodes,
      edges,
      uncertainFiles: Object.keys(map.uncertain).length,
      testsReachingUncertain,
    },
    testsSha256: sha256([...map.tests].sort(compare).join('\n')),
    uncertain: map.uncertain,
    causes,
    patterns,
    sample: sampleEdges(map),
    check: totals,
  };
}

export function renderSummary(s: Summary): string {
  return canonicalJsonPretty(s);
}

/** Scalars by dotted path; the uncertain table and the sample are compared apart. */
function scalars(value: unknown, path: string, out: Map<string, number | string>): void {
  if (typeof value === 'number' || typeof value === 'string') {
    out.set(path, value);
  } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    for (const [key, inner] of Object.entries(value)) {
      scalars(inner, path === '' ? key : `${path}.${key}`, out);
    }
  }
}

const SPECIAL = new Set(['uncertain', 'sample']);

function scalarsOf(s: Summary): Map<string, number | string> {
  const out = new Map<string, number | string>();
  for (const [key, value] of Object.entries(s)) {
    if (!SPECIAL.has(key)) {
      scalars(value, key, out);
    }
  }
  return out;
}

function uncertainLines(s: Summary): Set<string> {
  return new Set(Object.entries(s.uncertain).flatMap(([key, reasons]) => reasons.map((reason) => `uncertain ${key.slice(key.indexOf(':') + 1)}: ${reason}`)));
}

function sampleLines(s: Summary): Set<string> {
  return new Set(s.sample.map(([from, to, provenance]) => `sample ${from} ${to} ${provenance}`));
}

/** What changed between two summaries, one line per difference, scalars first, sorted by path. */
export function diffSummaries(committed: Summary, current: Summary): string[] {
  const before = scalarsOf(committed);
  const after = scalarsOf(current);
  const lines: string[] = [];
  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort(compare)) {
    const old = before.get(path);
    const now = after.get(path);
    if (old !== now) {
      const missing = typeof (old ?? now) === 'number' ? '0' : '(none)';
      lines.push(`${path}: ${old ?? missing} → ${now ?? missing}`);
    }
  }
  for (const table of [uncertainLines, sampleLines]) {
    const old = table(committed);
    const now = table(current);
    lines.push(...[...now].filter((line) => !old.has(line)).sort(compare).map((line) => `+ ${line}`));
    lines.push(...[...old].filter((line) => !now.has(line)).sort(compare).map((line) => `- ${line}`));
  }
  return lines;
}
