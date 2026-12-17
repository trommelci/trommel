# M2 plan 1: the record contract and core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pin the record contract in DECISIONS, then turn synthetic recorder evidence into self-contained `trommel-records-1` files (closure, digest, environment, flags, cleared causes), and merge shard files with `trommel record merge`. No Vitest is involved.

**Architecture:** A new module, `packages/core/src/record/`, takes evidence as plain data (`evidence.ts`), the static analysis of the snapshot S, and two lookups of the working tree that the caller injects. It builds records from them. The static builder gains `analyzeStatic`, which returns the unchanged map together with each uncertainty cause's kind. It also gains `PairResolver`, which resolves an observed (importer, specifier) pair with the map's own resolution code. Plan 2's Vitest provider will write the evidence, and this plan only reads it.

**Tech Stack:** TypeScript on Node 22.18+ through type stripping, Vitest 5.1, fast-check 4.10.2 (already a dev dependency).

**Spec:** [docs/superpowers/specs/2026-12-12-m2-vitest-recording-design.md](../specs/2026-12-12-m2-vitest-recording-design.md) §4, §6 and §10 plan 1, with [ADR-0005](../../adr/0005-closure-equality-safety-criterion.md) and [DECISIONS.md](../../../DECISIONS.md) entry 63. Read all three first.

## Global Constraints

- Zero runtime dependencies in `packages/{core,cli,vitest,jest}` (ADR-0002). Nothing is installed or downloaded.
- Node 22.18 is the floor and `@types/node` is 22. `erasableSyntaxOnly`: no enums, namespaces or constructor parameter properties. Relative imports carry `.ts` extensions, and types use `import type`.
- The static map's bytes do not move. `ENGINE` stays `trommel-static-6`; `packages/core/test/graph/golden.test.ts` and `packages/core/test/smap/golden.test.ts` pass unchanged; no file under `tools/golden/repos/` changes.
- Nothing under `packages/core/src/{graph,lex,lockfile,resolve,select,smap}/` imports `record/` (lint enforces it from Task 3).
- A record never holds an environment value: every environment component is hashed with `envHash`.
- Same input, same bytes. A records file is `canonicalJson` plus one final newline. No output depends on the order of evidence, on `Map` insertion order, or on the machine's path separator or drive-letter case.
- Constants, verbatim: format `trommel-records-1`, recorder `trommel-vitest-1`, digest frame `trommel-closure-1`, runner-config frame `trommel-runner-config-1`, engine from `ENGINE`, default tracked variables `TZ`, `LANG`, `LC_ALL`, `NODE_ENV`, `NODE_OPTIONS`.
- Strings sort by UTF-16 code units, as `canonicalJson` sorts keys.
- Tests come first. After a test file passes, mutate the code by hand once to prove the tests can fail, and name the mutation in the commit message.
- Commits are small and conventional, `git commit -s`, and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Write each message with the Write tool to a scratch file and commit with `-F`, never a shell heredoc.
- Documents state decisions as made, never who made them.
- Ask Ojas before the first push and before any merge.
- In a worktree, `node_modules/@trommel/{core,cli,vitest,jest}` must be junctions to this worktree's `packages/*`. Check with `Get-ChildItem node_modules/@trommel | Select-Object Name, Target`, and delete `node_modules/.vitest-cache` if it exists.
- Verification before each commit: `npm test -- <files>`. Before the pull request: `npm test`, `npm run lint`, `npm run typecheck` and `npm run check:deps`, all clean.

## Review Focus

1. **Windows paths in evidence:** `C:\repo\src\a.ts`, `file:///C:/repo/src/a.ts`, and a lower-case drive letter. Expect the same repository paths, nodes and file bytes as the POSIX evidence `/repo/src/a.ts`. Task 5 tests the mapping, and Task 11 the whole file.
2. **A tracked file the run changed or deleted before a test read it.** Expect `modified-read`, and the closure hash taken from S, never from the working tree. Task 8 tests both.
3. **A file one test reads that another test's window wrote.** Expect it not to count as an output: `untracked-read` if S lacks it, `modified-read` if S has other bytes. Task 8 tests it.
4. **Shard files given to `merge` in any order, or the same file twice.** Expect identical bytes. Task 12's property and Task 13's CLI test both check it.
5. **A `u:` node with one clearable cause and one that is never cleared.** Expect the clearable cause listed in `discharged`, and the node still not cleared. Task 9 tests it.

---

### Task 1: The record contract, as a DECISIONS entry

**Files:**
- Modify: `DECISIONS.md` (append one entry)
- Modify: `HANDOFF.md` (§13's index table, one row; the header's update line)
- Modify: `docs/architecture.md` §3.2, the "Dynamic edges" list (one sentence pointing to the entry)

**Interfaces:**
- Produces: the entry number, which Tasks 2 to 13 cite in comments as "DECISIONS <n>".

- [x] **Step 1: Find the next free number**

Run: `git fetch origin main` then `git show origin/main:DECISIONS.md | grep -n "^## " | tail -1`
Expected: `## 63. M2's design: …`. The new entry is 64. If `origin/main` has moved past 63, use the next free number and merge `origin/main` first.

- [x] **Step 2: Write the entry**

Title: `## 64. The record contract: what M2's records hold, how evidence becomes nodes, and how shards merge (<date>)`, with Context, Decision, Evidence and Implication, as entry 63 has. The Context points to the design's §4 and says that this entry comes before any record is written (design §10). The Decision states each of these, as a decision made:

1. **The records file** (design §4.1): format `trommel-records-1`; the fields `configs`, `records` and `unrecorded`; each record's fields as in the design's table; the `unrecorded` reasons `failed`, `skipped`, `browser` and `typecheck`.
2. **The environment** (design §4.2): `runtime` is the full Node version, then `platform`, `image` (`ImageOS`), `runner` and `runner-config`, and `env/<NAME>` for `env.track` plus `TZ`, `LANG`, `LC_ALL`, `NODE_ENV` and `NODE_OPTIONS`. Every value is hashed with `envHash`, except `runner-config`, which is the digest that keys the stored configs and is stored as it is. `NODE_OPTIONS` is measured with the preload's `--import` removed, and is null when nothing else remains.
3. **Scopes** (design §4.3): test file, worker and run. The recorder tells core whether each project is isolated. In a project that is not isolated, every test file gets the union of that project's windows. In an isolated project, two windows from one (process id, thread id) are a recorder error, and no records are written.
4. **The `runner-config` digest:** SHA-256 of canonical JSON of `["trommel-runner-config-1", root, project]`. The root's and the project's resolved options are normalised: a path under the repository becomes `{ "path": <repository-relative> }`, a RegExp becomes `{ "regexp", "flags" }`, a function becomes `{ "function": true }`, and a Map, Set, Date or other class instance is kept with its class name and contents. The top-level keys left out are `include`, `exclude`, `project`, `shard`, `changed`, `related`, `maxWorkers`, `minWorkers`, `fileParallelism`, `reporters`, `outputFile`, `silent`, `ui`, `api`, `watch`, `coverage`, `cache` and `cacheDir`, plus `sequence.seed` unless `sequence.shuffle` is on.
5. **Evidence time:** every file event carries `t`, which is `performance.timeOrigin + performance.now()` in the process that saw it. That makes events comparable across the run's processes.
6. **Mapping** (design §4.5), with these rules:
   - A hash always comes from S: `fileHash`, `listingHash`, or the lockfile's own hash. The working tree never gives a hash.
   - A path under `node_modules` maps by the last `node_modules/` segment and the name after it. For npm it is the install location `p:npm:<location>`. For pnpm and yarn it is the name node `p:pnpm:<name>@*` or `p:yarn:<name>@*`, whose hash covers every copy of the name. This is coarse and sound; finding the exact entry is precision for M4. A path that no node owns is `unmapped-script` when it ran, and `untracked-read` when it was read.
   - A read of path P is an output, and maps to nothing, when the record's scopes hold a write or a removal of P with an earlier `t`. A write in another test's window does not make an output.
   - Where the run disagrees with S, the record is flagged:
     - a file read or run that S lacks gives `untracked-read`;
     - a tracked file whose working-tree blob differs from S gives `modified-read`, compared at the path's realpath;
     - a `stat` that found what S lacks gives `untracked-read`, and a miss where S has the path gives `modified-read`;
     - in a listing, a name S lacks and git does not ignore gives `untracked-read` (detail `d:<dir>`), and a name of S that the run did not see gives `modified-read`.
   - Reads outside the repository, and the runner's bookkeeping, map to nothing. The run report lists them.
7. **Resolution pairs and clearing** (design §4.4, entry 63):
   - A pair agrees when its observed target is among the static resolution's target files or package names, when both are builtins, or when both fail.
   - An agreeing pair's probes become dynamic edges from the importer.
   - Causes are cleared under entry 63's three conditions, and only when the run's evidence says clearing is on. The recorder turns it off for a Vitest major that the spike did not confirm.
8. **The closure** (design §4.5): forward reach from `f:<test>` over the union graph, with the digest framed as ADR-0005 says. `sources` counts a closure node as `static` when static edges alone reach it, as `declared` when static and declared edges do, and as `dynamic` otherwise.
9. **Flags and their details:**

   | Flag | Detail |
   |---|---|
   | `subprocess` | the command's name |
   | `unmapped-script` | the normalised id or path |
   | `untracked-read`, `modified-read` | the repository path, or `d:<dir>` |
   | `resolution-mismatch` | `<importer> <specifier>` |
   | `unexplained-load` | the repository path |
   | `preload-missing` | the empty string |
10. **The merge** (design §6.2):
    - Records are keyed by (project, test).
    - Records with equal digest, environment and flags are one: the earliest `time` is kept, and a tie goes to the smaller canonical JSON.
    - Records are sorted by test, project, environment digest, digest and time.
    - `configs` are united. One key with two different contents is an error.
    - `unrecorded` entries are united, without duplicates.

- [x] **Step 3: Index it**

Add the entry's row to HANDOFF §13's table, in the style of row 63. Add a clause to the header's last update line: "and the record contract (DECISIONS 64)". In architecture §3.2's "Dynamic edges" list, end the "Three capture scopes" bullet with "The record contract is DECISIONS 64."

- [x] **Step 4: Commit**

```bash
git add DECISIONS.md HANDOFF.md docs/architecture.md
git commit -s -F <scratch>/msg.txt   # docs: the record contract (DECISIONS 64)
```

---

### Task 2: Each uncertainty cause gets a kind, beside the map

**Files:**
- Modify: `packages/core/src/graph/static.ts` (`MapBuilder.uncertain`, `addResolution`, `addNestedProjects`, `addJsxRuntime`, `addAliased`, `addLoaded`, `buildStaticMap`)
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/graph/cause-kinds.test.ts` (create)

**Interfaces:**
- Produces, from `graph/static.ts` and the package index:
  - `type CauseKind = 'lexer' | 'non-literal' | 'unlexed' | 'resolution' | 'nested-lockfile' | 'jsx-runtime' | 'alias' | 'stylesheet' | 'symlink'`
  - `const CLEARABLE: ReadonlySet<CauseKind>`, which holds exactly `lexer`, `non-literal` and `unlexed` (DECISIONS 63)
  - `interface StaticAnalysis { readonly map: TrommelMap; readonly causeKinds: Readonly<Record<string, readonly CauseKind[]>> }`, keyed by `u:` node, with the same length and order as `map.uncertain[key]`
  - `function analyzeStatic(input: StaticInput): StaticAnalysis`
  - `buildStaticMap(input)` keeps its signature and returns `analyzeStatic(input).map`

- [ ] **Step 1: Write the failing tests**

A helper builds a fake repository with `fakeRepo` from `./fake-repo.ts` and returns, for each `u:` node, its pairs `[kind, cause]`:

```ts
const kinds = (files: Record<string, string>, options: Partial<StaticInput> = {}) => {
  const repo = fakeRepo(files);
  const { map, causeKinds } = analyzeStatic({ objectFormat: 'sha1', index: repo.index, vfs: repo.vfs, sources: repo.sources, tests: [], ...options });
  return Object.fromEntries(Object.entries(map.uncertain).map(([key, causes]) => [key, causes.map((cause, i) => [causeKinds[key]![i], cause])]));
};
```

Tests, each asserting the exact kind of the causes it names:
- `tags a lexer diagnostic lexer`: `src/a.ts` = `import './b';\nconst s = 'open` (with `src/b.ts`). Every cause of `u:src/a.ts` that contains `': lexer '` has kind `lexer`.
- `tags a non-literal import non-literal`: `src/a.ts` = `export const load = (name: string) => import(name);`. `kinds(...)['u:src/a.ts']` equals `[['non-literal', expect.stringContaining('non-literal specifier')]]`.
- `tags an unresolved literal import resolution`: `import './missing';` gives `[['resolution', expect.stringContaining('./missing is unresolved')]]`.
- `tags a loaded file that is not lexed unlexed`: `src/a.ts` imports `./C.vue`, and `src/C.vue` exists. `u:src/C.vue` equals `[['unlexed', unlexedCause('src/C.vue')]]`.
- `tags a loaded file behind a symlink symlink`: `src/a.ts` imports `./s.css`, `src/s.css` is `{ mode: '120000', content: 'real.css' }`, and `src/real.css` exists. The cause `unlexedCause('src/s.css')` on `u:src/s.css` has kind `symlink`. If the resolver gives the link's target rather than the link, build a fixture that reaches `addLoaded`'s `vfs.kind(path) !== 'file'` branch another way. That branch must be covered.
- `tags a code file behind a symlink symlink`: `src/a.ts` imports `./C.vue`, `src/C.vue` is `{ mode: '120000', content: 'real.vue' }`, and `src/real.vue` exists. `u:src/C.vue` equals `[['symlink', unlexedCause('src/C.vue')]]`.
- `tags a glob it cannot expand resolution`: `import.meta.glob('./x/{a,b/*.ts')` gives `[['resolution', expect.stringContaining('unsupported glob')]]`.
- `tags a glob that leaves the repository resolution`: `import.meta.glob('../../outside/*.ts')` gives `[['resolution', expect.stringContaining('outside repository')]]`.
- `tags the JSX automatic runtime's causes jsx-runtime`: `src/a.tsx` = `export const x = <div/>;` with a `package-lock.json` that lacks `react`. Every cause that contains `'JSX automatic runtime: '` has kind `jsx-runtime`.
- `tags an alias that names nothing alias`: `aliases: [{ find: '@', replacement: './nowhere' }]` and `import '@/../../x';`, which leaves the repository. At least one cause contains `'through the alias'`, and every such cause has kind `alias`.
- `tags every cause of a stylesheet stylesheet`: `src/a.ts` imports `./s.css`, and `src/s.css` = `@import 'missing.css';`. Every cause of `u:src/s.css` has kind `stylesheet`.
- `tags a bare import below a nested lockfile nested-lockfile`: `tools/x/package-lock.json` and `tools/x/a.ts` = `import 'lodash';`. Every cause that contains `'has its own lockfile'` has kind `nested-lockfile`.
- `gives every cause one kind, and leaves the map as buildStaticMap builds it`: for each repository above, `causeKinds[key].length === map.uncertain[key].length`, and `canonicalJson(analyzeStatic(input).map) === canonicalJson(buildStaticMap(input))`.
- `clears only lexer, non-literal and unlexed causes`: `[...CLEARABLE].sort()` equals `['lexer', 'non-literal', 'unlexed']`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/graph/cause-kinds.test.ts`
Expected: FAIL, because `analyzeStatic` is not exported.

- [ ] **Step 3: Implement the kinds**

- `MapBuilder.causes` becomes `Map<string, { text: string; kind: CauseKind }[]>`, and `uncertain(path, cause, kind)` takes the kind.
- Each call site raises:

  | Call site | Kind |
  |---|---|
  | lexer diagnostics | `lexer` |
  | `addNestedProjects` | `nested-lockfile` |
  | `addJsxRuntime`'s own cause, and every cause it re-adds with `JSX_CAUSE` | `jsx-runtime` |
  | `addAliased`'s `item.cause` | `alias` |
  | `addLoaded`: `loadedKind(path) === 'code'` and `vfs.kind(path) === 'file'` | `unlexed` |
  | `addLoaded`: otherwise | `symlink` |
  | `addLoaded`: the stylesheet's `item.cause` | `stylesheet` |

- `addResolution` gains a last parameter, `origin: 'module' | 'stylesheet'`. Its causes are `stylesheet` for a stylesheet, `non-literal` when `record.specifier === null` and the record is not a glob, and `resolution` otherwise. A glob's specifier is always null, and its causes are about which files it matches (DECISIONS 64 item 7). `addLoaded` passes `'stylesheet'`; every other caller passes `'module'`.
- The JSX re-add compares cause texts, as it does now.
- `analyzeStatic` writes `uncertain[key] = causes.map((c) => c.text)`, so the `u:` hash covers the same texts as before, and writes `causeKinds[key] = causes.map((c) => c.kind)`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/graph packages/core/test/smap packages/core/test/select`
Expected: PASS, both golden tests included, with their pinned hashes unchanged.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/graph/static.ts packages/core/src/index.ts packages/core/test/graph/cause-kinds.test.ts
git commit -s -F <scratch>/msg.txt   # feat(core): tag each uncertainty cause with its kind, beside the map (DECISIONS 63)
```

---

### Task 3: Record types, the records file, and the lint boundary

**Files:**
- Create: `packages/core/src/record/types.ts`, `packages/core/src/record/file.ts`
- Modify: `packages/core/src/index.ts`, `eslint.config.js` (the restricted block's `patterns`)
- Test: `packages/core/test/record/file.test.ts`, `packages/core/test/record/sample.ts` (helper, create)

**Interfaces:**
- Produces, from `record/types.ts`:
  ```ts
  export const RECORDS_FORMAT = 'trommel-records-1';
  export const RECORDER = 'trommel-vitest-1';
  export const CLOSURE_FRAME = 'trommel-closure-1';
  export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };
  export type FlagKind = 'subprocess' | 'unmapped-script' | 'untracked-read' | 'modified-read' | 'resolution-mismatch' | 'unexplained-load' | 'preload-missing';
  export type Flag = readonly [FlagKind, string];
  export type ClosurePair = readonly [string, string | null];
  export interface Sources { readonly static: number; readonly declared: number; readonly dynamic: number }
  export interface TestRecord {
    readonly test: string; readonly project: string;
    readonly snapshot: { readonly commit: string; readonly tree: string };
    readonly config: string | null; readonly engine: string; readonly recorder: string; readonly time: string;
    readonly environment: Readonly<Record<string, string | null>>;
    readonly closure: readonly ClosurePair[]; readonly digest: string;
    readonly discharged: readonly (readonly [string, string])[];
    readonly flags: readonly Flag[]; readonly sources: Sources; readonly envRead: readonly string[];
  }
  export type UnrecordedReason = 'failed' | 'skipped' | 'browser' | 'typecheck';
  export interface Unrecorded { readonly test: string; readonly project: string; readonly reason: UnrecordedReason }
  export interface ReportedAlias { readonly find: string | { readonly regexp: string; readonly flags: string }; readonly replacement: string; readonly customResolver?: { readonly function: true } }
  export interface ReportedConfig {
    readonly configFile: string | null; readonly configImports: readonly string[];
    readonly setupFiles: readonly string[]; readonly globalSetup: readonly string[];
    readonly environment: string; readonly runner: string | null;
    readonly alias: readonly ReportedAlias[]; readonly conditions: readonly string[];
    readonly deps: JsonValue; readonly pool: string; readonly isolate: boolean;
    readonly include: readonly string[]; readonly exclude: readonly string[];
    readonly testNamePattern: string | null; readonly plugins: readonly string[];
    /** Paths outside the repository, left out of the lists above. */
    readonly outside: number;
  }
  export interface RecordsFile { readonly format: string; readonly configs: Readonly<Record<string, ReportedConfig>>; readonly records: readonly TestRecord[]; readonly unrecorded: readonly Unrecorded[] }
  ```
- Produces, from `record/file.ts`:
  - `closureDigest(closure: readonly ClosurePair[]): string`, the SHA-256 of `canonicalJson([CLOSURE_FRAME, closure])`
  - `environmentDigest(environment: Readonly<Record<string, string | null>>): string`, the SHA-256 of `canonicalJson(environment)`
  - `compareRecords(a: TestRecord, b: TestRecord): number`, by test, project, environment digest, digest, then time
  - `encodeRecords(file: RecordsFile): string`, which sorts records with `compareRecords` and `unrecorded` by test, project and reason, then returns canonical JSON and `'\n'`
  - `parseRecords(text: string): RecordsFile`, which throws `RecordsError`
  - `class RecordsError extends Error`
- Produces, from `test/record/sample.ts`: `sampleRecord(overrides?: Partial<TestRecord>): TestRecord`, a valid record whose `digest` is `closureDigest(closure)` unless `overrides.digest` is given. Tasks 12 and 13 use it.

- [ ] **Step 1: Write the failing tests**

```ts
it('frames the digest as ADR-0005 says', () => {
  const expected = createHash('sha256').update('["trommel-closure-1",[["f:a","1"],["f:b",null]]]').digest('hex');
  expect(closureDigest([['f:a', '1'], ['f:b', null]])).toBe(expected);
});
it('writes canonical JSON with a final newline', () => {
  const text = encodeRecords({ format: RECORDS_FORMAT, configs: {}, records: [sampleRecord()], unrecorded: [] });
  expect(text.endsWith('}\n')).toBe(true);
  expect(text).toBe(`${canonicalJson(JSON.parse(text))}\n`);
});
it('gives the same bytes whatever order records and unrecorded entries come in', () => { /* two records, two unrecorded, both orders: equal strings */ });
it('reads back what it writes', () => { /* parseRecords(encodeRecords(f)) deep-equals f with sorted lists */ });
```

`it.each` of texts that `parseRecords` rejects with a `RecordsError` whose message names the field:
- `format` `trommel-records-2`;
- a closure that is not sorted;
- a closure with a node twice;
- a `digest` that does not match its closure;
- an unknown flag kind;
- flags that are not sorted;
- an unknown `unrecorded` reason;
- an environment value that is a number;
- text that is not JSON.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/record/file.test.ts`
Expected: FAIL, because the module is missing.

- [ ] **Step 3: Implement `types.ts` and `file.ts`, and the lint boundary**

- `parseRecords` checks every field's type, the order and uniqueness of `closure`, `discharged` and `flags`, the flag kinds, the reasons, and that `digest === closureDigest(closure)`.
- In `eslint.config.js`, add `{ regex: '(^|/)record/', message: 'The map and the planner never read records (design §6.1).' }` to the restricted block's `patterns`.

- [ ] **Step 4: Run the tests and lint**

Run: `npm test -- packages/core/test/record/file.test.ts` then `npm run lint`
Expected: PASS, and lint is clean.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/record packages/core/src/index.ts packages/core/test/record eslint.config.js
git commit -s -F <scratch>/msg.txt   # feat(core): the records file, trommel-records-1
```

---

### Task 4: Environment components and the `runner-config` digest

**Files:**
- Modify: `packages/core/src/environment.ts`, `packages/core/src/index.ts`
- Create: `packages/core/src/record/path.ts`, `packages/core/src/record/config.ts`
- Test: `packages/core/test/environment.test.ts` (update), `packages/core/test/record/path.test.ts` and `packages/core/test/record/config.test.ts` (create)

**Interfaces:**
- Produces, from `record/path.ts`: `toRepoPath(root: string, location: string): string | null`. It accepts a POSIX path, a Windows path (either separator, either drive-letter case) or a `file:` URL, and returns the repository-relative POSIX path, `''` for the root, or `null` outside the root. Tasks 5, 7 and 11 use it.
- Produces, from `environment.ts`:
  - `DEFAULT_TRACKED: readonly string[]`, which is `['TZ', 'LANG', 'LC_ALL', 'NODE_ENV', 'NODE_OPTIONS']`
  - `environment(track, proc = process, preload: string | null = null): Record<string, string | null>`, which gives the raw values of `runtime`, `platform`, `image` and `env/<NAME>`, for `DEFAULT_TRACKED` and then `track`, without duplicates
  - `hashEnvironment(env: Readonly<Record<string, string | null>>): Record<string, string | null>`, which maps every value through `envHash`
- Produces, from `record/config.ts`:
  - `normalizeConfigValue(value: unknown, root: string): JsonValue`
  - `DIGEST_EXCLUDED: readonly string[]`, the 18 keys of DECISIONS 64 item 4, in that order
  - `runnerConfigDigest(root: JsonValue, project: JsonValue): string`

- [ ] **Step 1: Write the failing tests**

Replace the major.minor test, and add these to `environment.test.ts`:
- `names the runtime by its full version`: with `proc` as today (`26.4.1`, `env: { TZ: 'UTC', EMPTY: '' }`), `environment([], proc)` equals `{ runtime: 'node 26.4.1', platform: 'linux-x64', image: null, 'env/TZ': 'UTC', 'env/LANG': null, 'env/LC_ALL': null, 'env/NODE_ENV': null, 'env/NODE_OPTIONS': null }`.
- `reads ImageOS as the image`: `ImageOS: 'ubuntu24'` gives `image: 'ubuntu24'`.
- `adds tracked variables after the defaults, once each`: `environment(['TZ', 'EMPTY'], proc)` has `'env/EMPTY': ''`, and its keys hold no name twice.
- `takes the preload out of NODE_OPTIONS`:
  - `'--max-old-space-size=4096 --import file:///x/preload.js'` with preload `'file:///x/preload.js'` gives `'--max-old-space-size=4096'`;
  - `'--import=file:///x/preload.js'` gives `null`;
  - with preload `null`, the value stays unchanged.
- `hashes every value`: `hashEnvironment({ runtime: 'node 26.4.1', image: null })` equals `{ runtime: envHash('node 26.4.1'), image: null }`.

In `path.test.ts`:

| Root | Location | Result |
|---|---|---|
| `/repo` | `/repo/src/a.ts` | `'src/a.ts'` |
| `/repo` | `/repo` | `''` |
| `/repo` | `/repository/x` | `null` |
| `/repo` | `file:///repo/src/a.ts` | `'src/a.ts'` |
| `C:\repo` | `C:\repo\src\a.ts`, `c:/repo/src/a.ts`, `file:///C:/repo/src/a.ts` | `'src/a.ts'` |
| `C:\repo` | `D:\repo\src\a.ts` | `null` |

In `config.test.ts`:
- `normalizes what JSON cannot hold`:
  ```ts
  expect(normalizeConfigValue({ a: /x/g, f: () => 1, u: undefined, p: '/repo/src/a.ts', q: '/elsewhere', n: [1, 'b'] }, '/repo'))
    .toEqual({ a: { regexp: 'x', flags: 'g' }, f: { function: true }, p: { path: 'src/a.ts' }, q: '/elsewhere', n: [1, 'b'] });
  ```
- `makes Windows paths repository-relative whatever the separator or drive case`: with root `C:\\repo`, the values `C:\\repo\\src\\a.ts` and `c:/repo/src/a.ts` both give `{ path: 'src/a.ts' }`.
- `keeps a class instance's name and contents`:
  - `new Map([['k', 1]])` gives `{ class: 'Map', entries: [['k', 1]] }`;
  - `new Set(['a'])` gives `{ class: 'Set', values: ['a'] }`;
  - `new Date(0)` gives `{ class: 'Date', time: '1970-01-01T00:00:00.000Z' }`;
  - an instance of `class Foo { x = 1 }` gives `{ class: 'Foo', x: 1 }`;
  - a cycle gives `{ cycle: true }`.
- `it.each(DIGEST_EXCLUDED)`: `ignores %s`. The digest is unchanged when that key is added to `root` or to `project`.
- `keeps testNamePattern`: `{ testNamePattern: 'smoke' }` changes the digest.
- `ignores sequence.seed unless shuffle is on`: the seed is ignored with `shuffle: false`, and counts with `shuffle: true` and with `shuffle: { files: true }`.
- `does not depend on key order` and `tells the root's options from the project's`: `(a, {})` and `({}, a)` give different digests.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/environment.test.ts packages/core/test/record/path.test.ts packages/core/test/record/config.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Stripping the preload removes the tokens `--import <preload>` and `--import=<preload>`, then collapses the whitespace. An empty result is `null`.
- `toRepoPath` turns a `file:` URL into a path with `fileURLToPath(url, { windows })`, where `windows` is decided by the root's form, not by the machine. It makes separators `/` and a drive letter upper case. For a Windows root it first removes a `\\?\`, `\\.\` or `\\?\UNC\` prefix, and compares the root prefix (drive, directories, UNC server and share) without regard to case; the part below the root is returned as given (DECISIONS 64 item 6).
- `normalizeConfigValue` recognises a path through `toRepoPath`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/environment.test.ts packages/core/test/record/path.test.ts packages/core/test/record/config.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/environment.ts packages/core/src/record/path.ts packages/core/src/record/config.ts packages/core/src/index.ts packages/core/test/environment.test.ts packages/core/test/record/path.test.ts packages/core/test/record/config.test.ts
git commit -s -F <scratch>/msg.txt   # feat(core): record environment components and the runner-config digest
```

---

### Task 5: Evidence types and path mapping

**Files:**
- Create: `packages/core/src/record/evidence.ts` (types only), `packages/core/src/record/map-path.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/record/map-path.test.ts`

**Interfaces:**
- Produces, from `record/evidence.ts`. This is the shape plan 2's provider writes, so its comments are part of the contract:
  ```ts
  export type FileOp = 'read' | 'stat' | 'list' | 'write' | 'remove';
  export interface FileEvent {
    readonly op: FileOp;
    /** The path as the program named it, absolute. */
    readonly path: string;
    /** Its realpath; null when nothing was there. */
    readonly real: string | null;
    /** What was there when the call returned; null for a miss. For write and remove, what the call left. */
    readonly found: 'file' | 'dir' | null;
    /** list only: the names the listing returned. */
    readonly names?: readonly string[];
    /** performance.timeOrigin + performance.now() in the process that saw it (DECISIONS 64). */
    readonly t: number;
  }
  export interface ObservedResolution { readonly importer: string; readonly specifier: string; readonly target: string | null; readonly via: 'vite' | 'require' }
  export interface ChildStart { readonly command: string; readonly allowed: boolean }
  export interface Window {
    readonly project: string; readonly testFiles: readonly string[];
    /** Script URLs, Vite ids or paths in which a function ran. */
    readonly scripts: readonly string[];
    readonly files: readonly FileEvent[]; readonly resolutions: readonly ObservedResolution[];
    readonly children: readonly ChildStart[]; readonly envRead: readonly string[];
    /** Already hashed, by hashEnvironment. */
    readonly environment: Readonly<Record<string, string | null>>;
    readonly pid: number; readonly threadId: number;
    /** The worker's id, unique in the run, which a reused process id cannot repeat (DECISIONS 64 item 3). */
    readonly worker: string;
  }
  export interface ProjectEvidence {
    readonly name: string; readonly mode: 'node' | 'browser' | 'typecheck'; readonly isolated: boolean;
    /** Paths absolute; buildRecords makes them repository-relative. */
    readonly reported: ReportedConfig;
    /** The project's resolved options, from normalizeConfigValue. */
    readonly options: JsonValue;
  }
  export interface TransformedModule { readonly file: string; readonly deps: readonly string[] }
  export interface Outcome { readonly project: string; readonly test: string; readonly state: 'pass' | 'fail' | 'skip' }
  export interface RunEvidence {
    readonly root: string; readonly startedAt: string; readonly runner: string;
    readonly preload: boolean; readonly clearing: boolean;
    readonly rootOptions: JsonValue; readonly projects: readonly ProjectEvidence[];
    /** The main process from its first line, and what a worker read before its first window. */
    readonly files: readonly FileEvent[];
    readonly resolutions: readonly ObservedResolution[]; readonly transformed: readonly TransformedModule[];
    readonly children: readonly ChildStart[]; readonly windows: readonly Window[];
    readonly outcomes: readonly Outcome[];
    /** Absolute path prefixes of the runner's bookkeeping. */
    readonly bookkeeping: readonly string[];
  }
  ```
- Consumes: `toRepoPath` (Task 4), `readLockfile` and `type LockfileState`, and `projectOf` and `type NestedProject` from `lockfile/nested.ts`.
- Produces, from `record/map-path.ts`:
  - `packageNode(repoPath: string, lockfile: LockfileState, nested: readonly NestedProject[]): string | null`
  - `interface MappingContext { readonly root: string; readonly index: TreeIndex; readonly lockfile: LockfileState; readonly nested: readonly NestedProject[]; readonly bookkeeping: readonly string[] }`. `nested` is `nestedProjects(vfs.files(), resolver.workspaces().members)`, as `addNestedProjects` computes it; tests give it directly.
  - `type Mapped = { readonly kind: 'nodes'; readonly nodes: readonly string[] } | { readonly kind: 'none'; readonly why: 'node' | 'outside' | 'bookkeeping' } | { readonly kind: 'unmapped'; readonly detail: string }`
  - `mapLocation(location: string, use: 'run' | 'read', ctx: MappingContext): Mapped`

- [ ] **Step 1: Write the failing tests**

Build `ctx` from `fakeRepo` with a `package-lock.json` holding `node_modules/lodash` and `node_modules/a/node_modules/b`. Build a second context whose `pnpm-lock.yaml` (lockfile version `'9.0'`) has `foo@1.0.0` and `@s/bar@2.0.0` as root dependencies; `test/lockfile/pnpm.test.ts` shows the format. Expected results:

| Input | `use` | Result |
|---|---|---|
| `/repo/src/a.ts` | run | `{ kind: 'nodes', nodes: ['f:src/a.ts'] }` |
| `file:///repo/src/a.ts?v=123` | run | same |
| `/@fs/repo/src/a.ts?import` | run | same |
| `C:\repo\src\a.ts`, `c:/repo/src/a.ts`, `file:///C:/repo/src/a.ts` (root `C:\repo`) | run | `nodes: ['f:src/a.ts']` |
| `node:fs`, `node:internal/modules/run_main` | run | `{ kind: 'none', why: 'node' }` |
| `/elsewhere/x.js` | read | `{ kind: 'none', why: 'outside' }` |
| `/repo/node_modules/lodash/index.js` | run | `nodes: ['p:npm:node_modules/lodash']` |
| `/repo/node_modules/a/node_modules/b/x.js` | run | `nodes: ['p:npm:node_modules/a/node_modules/b']` |
| `/repo/node_modules/.pnpm/foo@1.0.0/node_modules/foo/i.js` (pnpm) | run | `nodes: ['p:pnpm:foo@*']` |
| `/repo/node_modules/.pnpm/@s+bar@2.0.0/node_modules/@s/bar/i.js` (pnpm) | run | `nodes: ['p:pnpm:@s/bar@*']` |
| `/repo/node_modules/nobody/i.js` | run | `{ kind: 'unmapped', detail: 'node_modules/nobody/i.js' }` |
| `/repo/tools/x/node_modules/.pnpm/foo@1.0.0/node_modules/foo/i.js` (pnpm, with `nested` holding `tools/x`) | run | `{ kind: 'unmapped', detail: 'tools/x/node_modules/.pnpm/foo@1.0.0/node_modules/foo/i.js' }`, though the root lockfile has `foo` |
| `/repo/tools/x/node_modules/foo/i.js` (pnpm, `nested` holding `tools/x`) | read | `kind: 'unmapped'` |
| `/repo/node_modules/.vite/vitest/deps/x.js` with bookkeeping `['/repo/node_modules/.vite']` | read | `{ kind: 'none', why: 'bookkeeping' }` |
| the same | run | `kind: 'unmapped'` |
| `\0virtual:x`, `virtual:x`, `/@id/__x00__virtual:x`, `data:text/javascript,1` | run | `kind: 'unmapped'`, detail the id without its query |

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/record/map-path.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`mapLocation` applies these rules in order; the first that matches decides:
1. `node:` ids and Node's internal ids;
2. `data:`, `\0`, `virtual:` and `/@id/__x00__` ids;
3. strip `/@fs/`, `/@id/` and any query;
4. `toRepoPath`, where `null` gives `outside` only for an absolute path or `file:` URL, and `unmapped` for any other id (DECISIONS 64 item 6);
5. bookkeeping prefixes;
6. a `node_modules/` segment, through `packageNode`;
7. otherwise `f:<path>`.

`packageNode` returns null for a path below a nested project (`projectOf(repoPath, nested) !== null`; DECISIONS 64 item 6). Otherwise it takes the name after the last `node_modules/` segment (two segments when the first starts with `@`). A name that starts with `.` is no package. Then it builds the npm location key, or the pnpm or yarn name node, and returns it only if its hash is a string. For `use: 'run'`, a path through a workspace link (an npm entry whose hash starts with `link:`, or a name in the lockfile's links) maps to `f:<dir>/<rest>` when exactly one repository directory is linked, and is `unmapped` otherwise.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/record/map-path.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/record/evidence.ts packages/core/src/record/map-path.ts packages/core/src/index.ts packages/core/test/record/map-path.test.ts
git commit -s -F <scratch>/msg.txt   # feat(core): recorder evidence and path mapping (DECISIONS 64)
```

---

### Task 6: `PairResolver`, the map's resolution for one observed pair

**Files:**
- Modify: `packages/core/src/graph/static.ts`, `packages/core/src/index.ts`
- Test: `packages/core/test/graph/pair.test.ts` (create)

**Interfaces:**
- Consumes: `addResolution`, `aliasRecords`, `MapBuilder` and `readLockfile`, all already in `graph/static.ts`.
- Produces:
  ```ts
  export interface PairResolution {
    /** Repository files the pair may load, sorted. */
    readonly targets: readonly string[];
    /** Package names the pair may load from node_modules, sorted. */
    readonly packages: readonly string[];
    readonly builtin: boolean;
    /** The probes as the map would hold them: node → hash, and edges from `f:<importer>` down. */
    readonly nodes: Readonly<Record<string, string | null>>;
    readonly edges: Readonly<Record<string, Readonly<Record<string, number>>>>;
    /** Why the map's own resolution of this pair is uncertain; empty when it is certain. Sorted. */
    readonly causes: readonly string[];
  }
  export class PairResolver {
    constructor(input: Pick<StaticInput, 'index' | 'vfs' | 'aliases'>);
    resolve(importer: string, specifier: string, kind: 'static' | 'require'): PairResolution;
  }
  ```

- [ ] **Step 1: Write the failing tests**

- `gives the probes the map gives the same literal import`: a fake repository with a `package-lock.json` holding `node_modules/lodash`, where `src/a.ts` = `import './b';` and `src/b.ts` exist. Then `pair = new PairResolver(repo).resolve('src/a.ts', './b', 'static')`, and:
  - `pair.targets` equals `['src/b.ts']`;
  - every key of `pair.edges['f:src/a.ts']` is a key of `map.edges['f:src/a.ts']`;
  - every node of `pair.nodes` has the same hash as in `map.nodes`.
- `names the package of a bare specifier`: `resolve('src/a.ts', 'lodash', 'static').packages` equals `['lodash']`, and `nodes` has `p:npm:node_modules/lodash` with the lockfile's hash.
- `knows a builtin`: `resolve('src/a.ts', 'node:fs', 'static').builtin` is `true`, and its targets and packages are empty.
- `adds what a declared alias resolves to`: with `aliases: [{ find: '@', replacement: './src' }]`, `resolve('src/a.ts', '@/b', 'static').targets` contains `src/b.ts`.
- `fails as the map fails`: `resolve('src/a.ts', './missing', 'static')` has no targets and no packages, and its `r:src/missing` hub and edge equal the map's (DECISIONS 32: an absent candidate is no node). A package the lockfile lacks gives `p:npm:node_modules/<name>` as `null`, as in `map.nodes`.
- `a clean pair has no causes`: `causes` is `[]` for `./b` and for `lodash`.
- One test per way the map's resolution is uncertain (DECISIONS 64 item 7). Each asserts that `causes` is non-empty and contains the map's cause text for the same literal import:
  - `is uncertain under a config that cannot be read`: `tsconfig.json` with `extends: "@company/tsconfig-base"` and `import 'foo'`.
  - `is uncertain below a nested lockfile`: `tools/x/package-lock.json` and `tools/x/a.ts` importing `lodash`. The pair also has the map's edge to `f:tools/x/package-lock.json`.
  - `is uncertain for a package the lockfile lacks`: `left-pad`.
  - `is uncertain with no lockfile`: `left-pad` in a repository without one.
  - `is uncertain through an alias that names nothing`: the alias fixture of Task 2.
- `follows a lockfile link as the map does`: an npm lockfile with a `link: true` entry to a directory that is not a workspace. The pair's `targets`, `nodes` and `edges` equal the map's for the same literal import.
- `resolves a workspace package under require as the map does`: a workspace package with `exports: { import, require }`, resolved with kind `require`. Both condition targets are expected, as in the map.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/graph/pair.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

The constructor builds one `Resolver` and the `LockfileState`, as `analyzeStatic` does. `resolve` makes a fresh `MapBuilder`, then resolves the record `{ kind, specifier, line: 0, start: 0, end: 0 }` and every record `aliasRecords` gives for it. It adds each with `addResolution(…, 'module')`, collects targets, package names and builtins from the resolutions, and returns the builder's nodes and edges. `causes` holds the builder's cause texts for the importer, the text of each alias item that is a `cause`, and the nested-lockfile cause `addNestedProjects` would raise for this specifier from this importer, with its lockfile edge.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/graph`
Expected: PASS, golden tests unchanged.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/graph/static.ts packages/core/src/index.ts packages/core/test/graph/pair.test.ts
git commit -s -F <scratch>/msg.txt   # feat(core): PairResolver resolves an observed pair with the map's own code
```

---

### Task 7: Scopes: which evidence each test file holds

**Files:**
- Create: `packages/core/src/record/scope.ts`
- Test: `packages/core/test/record/scope.test.ts`

**Interfaces:**
- Consumes: `RunEvidence` and `Window` (Task 5), `toRepoPath` (Task 4), `Unrecorded` (Task 3).
- Produces:
  ```ts
  export class EvidenceError extends Error {}
  export interface Held { readonly project: string; readonly test: string; readonly windows: readonly Window[] }
  export interface Scoped { readonly held: readonly Held[]; readonly unrecorded: readonly Unrecorded[] }
  export function scopeEvidence(run: RunEvidence): Scoped;
  ```
  `held` and `unrecorded` are sorted by test, then project. Run-scope evidence is not copied here: every record holds `run` itself.

- [ ] **Step 1: Write the failing tests**

- `gives a test in an isolated project its own windows only`.
- `gives every test of a project that is not isolated the union of that project's windows`, and no window of another project.
- `gives a window that names two test files to both`.
- `lists failed, skipped, browser and typecheck test files as unrecorded`: `state: 'fail'` gives `failed`, `'skip'` gives `skipped`, and a project with `mode: 'browser'` gives `browser` for each of its outcomes.
- `refuses two windows from one worker in an isolated project`: two windows with the same `worker` throw an `EvidenceError` whose message contains the project and the worker.
- `refuses a worker that sent windows to two projects when either is isolated`, in both orders.
- `accepts a reused process id with a new worker id`: two isolated windows with `pid: 4100, threadId: 0` and different `worker` ids.
- `refuses a passing test that no window names in a project that is not isolated`.
- `refuses a passing test with no window`, and `a test outside the repository`, each with an `EvidenceError`.
- `does not depend on the order of windows or outcomes`: the same evidence reversed gives an equal result.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/record/scope.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `scopeEvidence`**

Test files are compared as repository paths, after `toRepoPath`. Workers are keyed by `worker` across the whole run (DECISIONS 64 item 3).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/record/scope.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/record/scope.ts packages/core/test/record/scope.test.ts
git commit -s -F <scratch>/msg.txt   # feat(core): capture scopes of recorder evidence (design §4.3)
```

---

### Task 8: Observations: file events and scripts as nodes and flags

**Files:**
- Create: `packages/core/src/record/observe.ts`
- Test: `packages/core/test/record/observe.test.ts`

**Interfaces:**
- Consumes: `mapLocation`, `MappingContext` and `FileEvent` (Task 5); `fileHash` and `TreeIndex`.
- Produces:
  ```ts
  export interface ObserveContext extends MappingContext {
    /** The git blob id of the working-tree file at a repository path, in S's object format; null when there is none. */
    readonly worktreeOid: (path: string) => string | null;
    /** Whether git ignores the repository path. */
    readonly ignored: (path: string) => boolean;
  }
  export interface Observed {
    readonly nodes: ReadonlySet<string>;
    readonly flags: readonly Flag[];
    /** Repository paths of the scripts that ran. */
    readonly ran: ReadonlySet<string>;
    /** Repository paths read through fs. */
    readonly fsRead: ReadonlySet<string>;
    /** Reads outside the repository or in bookkeeping, normalized, for the run report. */
    readonly external: readonly string[];
  }
  export function observe(events: readonly FileEvent[], scripts: readonly string[], ctx: ObserveContext, others?: readonly FileEvent[]): Observed;
  ```
  `events` are every event the record holds: its windows' and the run's. `others` are the run's `write` and `remove` events that the record does not hold; a read whose latest earlier write or removal is among them is flagged, not an output (DECISIONS 64 item 6). Task 11 passes them. Flags are sorted and unique.

- [ ] **Step 1: Write the failing tests**

Fake repository `/repo` with `src/a.json`, `fixtures/one.txt` and a symlink `link.json` → `src/a.json`. `worktreeOid` returns S's oid unless a test overrides it, and `ignored` is true only for `dist`.

| Test | Events | Expected nodes | Expected flags |
|---|---|---|---|
| `a read of a tracked file with S's bytes` | read `src/a.json` | `f:src/a.json` | none |
| `a read of a tracked file the run changed` | the same, with `worktreeOid` giving another id | `f:src/a.json` | `['modified-read', 'src/a.json']` |
| `a read of a file S lacks` | read `src/new.json` | `f:src/new.json` | `['untracked-read', 'src/new.json']` |
| `a read after a write the record holds is an output` | write `out.json` at t=1, read at t=2 | none | none |
| `a read before the write is not` | read at t=1, write at t=2 | `f:out.json` | `['untracked-read', 'out.json']` |
| `a stat miss where S has the file` | stat `src/a.json` with `found: null` | `f:src/a.json` | `['modified-read', 'src/a.json']` |
| `a stat miss where S has nothing` | stat `src/nope.ts` with `found: null` | `f:src/nope.ts` | none |
| `a listing with an ignored extra name` | list the root, `/repo`, with S's names plus `dist` | `d:` (the root's listing) | none |
| `a listing with an untracked extra name` | list `fixtures` with `one.txt` and `two.txt` | `d:fixtures` | `['untracked-read', 'd:fixtures']` |
| `a listing that misses a name of S` | list `fixtures` with no names | `d:fixtures` | `['modified-read', 'd:fixtures']` |
| `a read through a symlink compares bytes at the realpath` | read `link.json`, `real` = `src/a.json` | `f:link.json`, `f:src/a.json` | none |
| `a read of a package file` | read `node_modules/lodash/package.json` | `p:npm:node_modules/lodash` | none |
| `a read in node_modules that no node owns` | read `node_modules/nobody/x.json` | none | `['untracked-read', 'node_modules/nobody/x.json']` |
| `a read outside the repository` | read `/etc/hosts` | none | none, and `external` holds `/etc/hosts` |
| `a script that maps to no node` | script `virtual:x` | none | `['unmapped-script', 'virtual:x']` |
| `a script S lacks` | script `/repo/gen/x.js` | `f:gen/x.js` | `['untracked-read', 'gen/x.js']` |

Add `ran` and `fsRead` assertions to the rows they touch. Also add `a write in an event the record does not hold makes no output`: called with the read alone, it gives `untracked-read` (Review Focus 3). Task 11 checks that a changed file keeps S's hash (Review Focus 2).

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/record/observe.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `observe`**

The rules are DECISIONS 64 item 6. A `stat` of a path that S holds as a tree maps to `d:<path>`, and any other `stat` maps to `f:<path>`. For a symlink, both `path` and `real` are mapped, and bytes are compared at `real`. When `real` maps to another repository path than `path`, S's entry at `path` is checked too: a symlink there is compared by `worktreeOid(path)`, a file or tree there gives `modified-read`, and no entry gives `untracked-read`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/record/observe.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/record/observe.ts packages/core/test/record/observe.test.ts
git commit -s -F <scratch>/msg.txt   # feat(core): file events and scripts become nodes and flags (DECISIONS 64)
```

---

### Task 9: Resolution evidence, clearing, and unexplained loads

**Files:**
- Create: `packages/core/src/record/resolution.ts`
- Test: `packages/core/test/record/resolution.test.ts`

**Interfaces:**
- Consumes: `PairResolver` and `PairResolution` (Task 6), `mapLocation` (Task 5), `CauseKind` and `CLEARABLE` (Task 2).
- Produces:
  ```ts
  export interface Judged {
    /** By importer's repository path: the agreeing pairs' static resolutions. */
    readonly agree: ReadonlyMap<string, readonly PairResolution[]>;
    /** By importer's repository path: the pairs that differ. */
    readonly differ: ReadonlyMap<string, readonly ObservedResolution[]>;
    /** Repository paths that observed resolutions loaded. */
    readonly targets: ReadonlySet<string>;
    /** Pairs whose importer maps to `unmapped`; any of them blocks every clearing (DECISIONS 64 item 7). */
    readonly unattributed: readonly ObservedResolution[];
  }
  export function judgeResolutions(resolutions: readonly ObservedResolution[], pairs: PairResolver, ctx: MappingContext): Judged;
  export interface ClearingInput {
    readonly uncertain: Readonly<Record<string, readonly string[]>>;
    readonly causeKinds: Readonly<Record<string, readonly CauseKind[]>>;
    readonly ran: ReadonlySet<string>;
    readonly transformed: ReadonlySet<string>;
    readonly judged: Judged;
    readonly enabled: boolean;
  }
  /** Sorted [node, cause] pairs, for the u: nodes in `keys`. */
  export function clearedCauses(keys: Iterable<string>, input: ClearingInput): (readonly [string, string])[];
  export function isCleared(key: string, cleared: readonly (readonly [string, string])[], uncertain: ClearingInput['uncertain']): boolean;
  export function unexplainedLoads(ran: ReadonlySet<string>, explained: ReadonlySet<string>): string[];
  ```

- [ ] **Step 1: Write the failing tests**

Fake repository: `src/a.ts`, `src/b.ts`, and a lockfile with `lodash`.
- `agrees when the target is a static target`: a pair (`/repo/src/a.ts`, `./b`, target `/repo/src/b.ts`) puts `src/a.ts` in `agree`, and `targets` holds `src/b.ts`.
- `agrees on a package by name`: target `/repo/node_modules/lodash/lodash.js` for specifier `lodash`.
- `agrees when both are builtins, and when both fail without a cause`: `node:fs` with target `node:fs`, and `data:text/javascript,1` with target `null`, agree; `./missing` with target `null` differs, because the static resolver raises a cause for it (DECISIONS 64 item 7).
- `clears nothing when a pair's importer cannot be mapped`: a differing pair whose importer is `src/dyn.ts` (a relative path, which the contract rules out) leaves `Judged.unattributed` non-empty, and `clearedCauses` clears nothing in the run.
- `differs when Vite found what the static resolver did not`: `@/b` with target `/repo/src/b.ts` and no alias puts it in `differ`.
- `differs on a virtual target`: `virtual:x` with target `\0virtual:x`.
- `differs when the map's own resolution is uncertain`: `left-pad`, which the lockfile lacks, with target `/repo/node_modules/left-pad/index.js` puts `src/a.ts` in `differ`, though the package name matches (DECISIONS 64 item 7).
- `skips importers outside the repository or in node_modules`.

Clearing, with `u:src/a.ts` holding causes `['c1', 'c2']`:

| Kinds | `ran` | `transformed` | `differ` | `enabled` | Cleared |
|---|---|---|---|---|---|
| `['lexer', 'non-literal']` | has `src/a.ts` | has it | empty | true | both, and `isCleared` is true |
| `['lexer', 'resolution']` | has it | has it | empty | true | `[['u:src/a.ts', 'c1']]`, and `isCleared` is false (Review Focus 5) |
| `['lexer']` | lacks it | has it | empty | true | none |
| `['lexer']` | has it | lacks it | empty | true | none |
| `['lexer']` | has it | has it | has `src/a.ts` | true | none |
| `['lexer']` | has it | has it | empty | false | none |
| `['stylesheet']` | has it | has it | empty | true | none |
| `['unlexed']` for `u:src/C.vue` | has `src/C.vue` | has it | empty | true | cleared |

- `explains a loaded file`: `unexplainedLoads(new Set(['src/a.ts', 'src/x.ts']), new Set(['src/a.ts']))` equals `['src/x.ts']`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/record/resolution.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- An importer is mapped with `mapLocation(…, 'run')` and kept only when it gives exactly one `f:` node.
- The observed target's key is:
  - `builtin` for a `node:` id or a name in Node's builtin list (`isBuiltin` from `node:module`);
  - `f:<path>` for a repository file;
  - `pkg:<name>` for a `node_modules` path;
  - `null` for a failure;
  - `other` for anything else.
- A pair whose `PairResolution.causes` is not empty differs, whatever its target (DECISIONS 64 item 7). Otherwise it agrees when:
  - the key is `f:t` and `t` is in `targets`;
  - or it is `pkg:n` and `n` is in `packages`;
  - or it is `builtin` and `builtin` is true;
  - or it is `null` and the resolution has no target, no package and no builtin.

  `require` pairs resolve with kind `require`, and Vite's with kind `static`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/record/resolution.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/record/resolution.ts packages/core/test/record/resolution.test.ts
git commit -s -F <scratch>/msg.txt   # feat(core): judge observed resolutions and clear uncertainty causes (DECISIONS 63)
```

---

### Task 10: The closure, its digest, and its sources

**Files:**
- Create: `packages/core/src/record/closure.ts`
- Test: `packages/core/test/record/closure.test.ts`

**Interfaces:**
- Consumes: `TrommelMap`, `fileHash`, `listingHash`, `LockfileState`, `STATIC`, `DECLARED`, `closureDigest` (Task 3).
- Produces:
  ```ts
  export interface DynamicGraph {
    /** Hashes the record computed itself: the probes of agreeing pairs. */
    readonly nodes: ReadonlyMap<string, string | null>;
    readonly edges: ReadonlyMap<string, ReadonlySet<string>>;
  }
  export interface ClosureContext { readonly map: TrommelMap; readonly index: TreeIndex; readonly lockfile: LockfileState }
  export function closureOf(test: string, dynamic: DynamicGraph, ctx: ClosureContext): { closure: ClosurePair[]; sources: Sources };
  ```

- [ ] **Step 1: Write the failing tests**

- `with no dynamic edge, is the map's forward reach`: on the golden fixture (`test/graph/golden-fixture.ts`), for each test, the set of closure keys equals the keys `forwardReach(mapGraph(map), [id])` marks, and `sources.dynamic` is 0.
- `adds a dynamic node with S's hash`: an edge `f:test/a.test.ts` → `f:fixtures/one.txt` gives the pair `['f:fixtures/one.txt', fileHash(index, 'fixtures/one.txt')]`.
- `holds an absent path as null`: an edge to `f:nope.json` gives `['f:nope.json', null]`.
- `follows the lockfile from a package node the map lacks`: an edge to a pnpm name node gives that node with `lockfile.hash(key)` and its dependencies.
- `follows static edges from a module found only at run time`: when a dynamic edge reaches `f:src/b.ts`, the map's edges from `src/b.ts` are followed too.
- `counts sources`: in a three-node example, one node reached by a static edge, one only by a declared edge and one only by a dynamic edge give `{ static: 2, declared: 1, dynamic: 1 }`. The test file itself counts as static.
- `refuses a node it cannot hash`: an edge to `r:unknown` that is in neither the map nor `dynamic.nodes` throws.
- `refuses a dynamic hash that contradicts the map`: `dynamic.nodes` giving `f:src/b.ts` another hash than `map.nodes` throws.
- `refuses a package node without a parsed lockfile`: a `p:` node reached with `lockfile.kind !== 'parsed'`, held by neither the map nor `dynamic.nodes`, throws.
- `does not depend on insertion order`: two `DynamicGraph`s with the same edges inserted in opposite orders give equal results.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/record/closure.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `closureOf`**

It runs three breadth-first passes from `f:<test>`:
1. edges whose provenance has `STATIC`, plus the lockfile's dependencies;
2. edges with `STATIC` or `DECLARED`, plus the lockfile's dependencies;
3. all edges.

`sources` comes from the differences between the passes.

A node's hash comes from:
- `dynamic.nodes`, which must equal `map.nodes` where both hold the node;
- otherwise `map.nodes`;
- otherwise by its prefix: `f:` from `fileHash`, `d:` from `listingHash`, and `p:` from `lockfile.hash(key) ?? null`, only with a parsed lockfile.

Anything else throws (DECISIONS 64 item 8). Pairs are sorted by key.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/record/closure.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/record/closure.ts packages/core/test/record/closure.test.ts
git commit -s -F <scratch>/msg.txt   # feat(core): a record's closure over the union graph (ADR-0005)
```

---

### Task 11: `buildRecords`, from evidence to a records file

**Files:**
- Create: `packages/core/src/record/build.ts`
- Modify: `packages/core/src/index.ts` (export `record/*`'s public names)
- Test: `packages/core/test/record/build.test.ts`, `packages/core/test/record/run.ts` (a helper that builds `RunEvidence`, create)

**Interfaces:**
- Consumes: everything from Tasks 2 to 10.
- Produces:
  ```ts
  export interface BuildContext extends ObserveContext {
    readonly analysis: StaticAnalysis;
    readonly vfs: Vfs;
    readonly aliases: readonly RunnerAlias[];
    readonly snapshot: { readonly commit: string; readonly tree: string };
    /** SHA-256 of the trommel.config.json bytes, or null. */
    readonly config: string | null;
  }
  export interface RunReport {
    readonly tests: readonly { readonly test: string; readonly project: string; readonly closure: number; readonly dynamicOnly: number; readonly flags: readonly Flag[] }[];
    readonly unrecorded: readonly Unrecorded[];
    readonly external: readonly string[];
  }
  export function buildRecords(run: RunEvidence, ctx: BuildContext): { readonly file: RecordsFile; readonly report: RunReport };
  ```
  `trommel record` (plan 2) calls it.

- [ ] **Step 1: Write the failing tests**

The helper `runEvidence(overrides)` returns a valid `RunEvidence` for a fake repository at `/repo` with these files:
- `src/a.ts` = `import { b } from './b'; export const a = b;`
- `src/b.ts`
- `src/dyn.ts` = `export const load = (n: string) => import(n);`
- `src/x.ts`
- `fixtures/data.json`
- `test/a.test.ts`, which imports `../src/a` and `../src/dyn`
- `test/b.test.ts`
- `vitest.config.ts`

It has one isolated project `''` with a passing window per test, `preload: true` and `clearing: true`. The window for `test/a.test.ts` runs `test/a.test.ts`, `src/a.ts`, `src/b.ts` and `src/dyn.ts`. It reads `fixtures/data.json`, and has the pair (`src/dyn.ts`, `./x`) resolved to `src/x.ts`. `transformed` lists every `.ts` file.

- `records a passing test with its dynamic read`:
  - the record for `test/a.test.ts` has `f:fixtures/data.json` and `f:src/x.ts` in its closure;
  - `digest === closureDigest(closure)`;
  - `flags` is `[]`, `engine === ENGINE` and `recorder === 'trommel-vitest-1'`;
  - `sources.dynamic` is at least 2.
- `clears the non-literal import that the run resolved`: `discharged` equals `[['u:src/dyn.ts', <its cause>]]`.
- `keeps S's hash for a file the run changed` (Review Focus 2): with `worktreeOid` giving another id for `fixtures/data.json`, its closure pair is `['f:fixtures/data.json', fileHash(index, 'fixtures/data.json')]`, and the flags hold `['modified-read', 'fixtures/data.json']`.
- `flags every record when the preload is missing`: `preload: false` gives each record `['preload-missing', '']`.
- `flags every record for a main-process child, and one record for a window's child`:
  - `children: [{ command: 'sass', allowed: false }]` gives every record `['subprocess', 'sass']`;
  - an allowed child gives none;
  - a child in `test/b.test.ts`'s window flags only that record.
- `flags a resolution mismatch on the tests that ran the importer`.
- `flags an unexplained load`: a script `src/x.ts` that ran with no resolution, no fs read and no config naming it gives `['unexplained-load', 'src/x.ts']`.
- `lists the failing test as unrecorded and writes no record for it`.
- `stores each project's reported config under its runner-config digest`, with paths made repository-relative. A path outside the repository adds 1 to `outside`.
- `hashes the environment and adds runner and runner-config`: the keys are `env/*`, `image`, `platform`, `runner`, `runner-config` and `runtime`, and `runner === envHash('vitest 3.0.6')`.
- `gives the same bytes for shuffled evidence`: a fast-check property shuffles windows, events, scripts and resolutions, and `encodeRecords` is unchanged.
- `gives the same bytes for Windows evidence` (Review Focus 1): the same evidence with root `C:\repo` and every path in Windows form gives identical bytes.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/record/build.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `buildRecords`**

The order:
1. `scopeEvidence`.
2. One `PairResolver`; `judgeResolutions` over the run's and every window's resolutions.
3. The transformed set, and module edges from every node each transformed file maps to (a package node included) to its mapped deps. Run scope leaves out the main process's reads of transformed modules' own sources, unless the main process wrote under the root outside bookkeeping (DECISIONS 64 item 3).
4. For each project: its stored config and its digest. Run-scope nodes come from the files and packages the config names. An environment that is a package name resolves through the lockfile like a bare import from the root. Without a parsed lockfile, a package the config names gives no node and flags `untracked-read` with its name.
5. For each held test:
   - `observe` over the record's events and scripts;
   - the flags;
   - the `DynamicGraph`, with edges from `f:<test>` to the observed and config nodes, the module edges, and every agreeing pair's nodes and edges;
   - `closureOf`, then `clearedCauses` over the closure's `u:` keys;
   - the environment, which is the windows' environment plus `runner` and `runner-config`, each value 64 lower-case hex characters or null (`runner-config` is the digest itself);
   - `envRead`, sorted and unique.

   The test's windows must agree on their environment, or `EvidenceError` is thrown.
6. The report.

The explained set for `unexplainedLoads` is, per record (design §4.4):
- the test files and the config's files;
- the targets of the pairs whose importer is in the record's `ran`, not every target of the run;
- the files the record's windows read through `fs`, not the main process's reads, which include every module's source being transformed.

`observe` is given the run's `write` and `remove` events that the record does not hold, as `others`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/record`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/record/build.ts packages/core/src/index.ts packages/core/test/record/build.test.ts packages/core/test/record/evidence.ts
git commit -s -F <scratch>/msg.txt   # feat(core): buildRecords turns recorder evidence into trommel-records-1
```

---

### Task 12: Merging records files

**Files:**
- Create: `packages/core/src/record/merge.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/record/merge.test.ts`

**Interfaces:**
- Consumes: `compareRecords`, `environmentDigest`, `encodeRecords` and `RecordsError` (Task 3), and `sampleRecord`.
- Produces: `mergeRecords(files: readonly RecordsFile[]): RecordsFile`.

- [ ] **Step 1: Write the failing tests**

- A fast-check property, `any split of a record set into shards, merged in any order, gives the same bytes`:
  - arbitrary records come from `sampleRecord` over:
    - `test` from `['a.test.ts', 'b.test.ts']`;
    - `project` from `['', 'p']`;
    - an environment value from `['x', 'y']`;
    - one closure pair from `['f:a', 'f:b']` × `['1', '2', null]`;
    - `time` from two values;
    - an optional flag;
  - they are split into 1 to 4 files by arbitrary indices;
  - `encodeRecords(mergeRecords(shuffled files))` equals `encodeRecords(mergeRecords([one file with everything]))`.
- `is idempotent`: `mergeRecords([f, f])` encodes like `mergeRecords([f])`.
- `is associative`: `mergeRecords([mergeRecords([a, b]), c])` encodes like `mergeRecords([a, mergeRecords([b, c])])`.
- `keeps one of two equal records, the earliest`: equal but for `time` keeps the earlier `time`.
- `keeps both of two records that differ in flags or environment`.
- `refuses one config key with two contents`: it throws a `RecordsError` naming the key.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/core/test/record/merge.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `mergeRecords`**

Records are grouped by (project, test, digest, environment digest, canonical flags). Each group keeps its minimum by (`time`, then canonical JSON). The result is sorted as `encodeRecords` sorts it.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- packages/core/test/record/merge.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/record/merge.ts packages/core/src/index.ts packages/core/test/record/merge.test.ts
git commit -s -F <scratch>/msg.txt   # feat(core): merge records files independently of shard order (design §6.2)
```

---

### Task 13: `trommel record merge`, and the hand-off

**Files:**
- Modify: `packages/cli/src/args.ts` (a `record-merge` command, and `USAGE`), `packages/cli/src/cli.ts` (its handler)
- Modify: `HANDOFF.md` §4's repository map (rows for `packages/core/src/record/`, `analyzeStatic` and `PairResolver`), and §1's health line (test count)
- Test: `packages/cli/test/args.test.ts`, `packages/cli/test/cli.test.ts`

**Interfaces:**
- Consumes: `parseRecords`, `mergeRecords`, `encodeRecords` and `RecordsError` from `@trommel/core`.
- Produces: `Command` gains `{ readonly name: 'record-merge'; readonly files: readonly string[]; readonly out: string }`.

- [ ] **Step 1: Write the failing tests**

In `args.test.ts`:
- `record merge a.json b.json --out m.json` parses to `{ name: 'record-merge', files: ['a.json', 'b.json'], out: 'm.json' }`;
- `record merge --out m.json` (no files) throws `UsageError`;
- `record merge a.json` (no `--out`) throws `UsageError`;
- `record -- vitest run` throws `UsageError('trommel record -- <command> arrives with the recorder (M2 plan 2); only trommel record merge is built')`.

In `cli.test.ts`, a `describe('trommel record merge')` block. It writes two records files with `encodeRecords` from `sampleRecord`s into the temporary repository, then:
- `merges in either order to the same bytes`: two runs with the files swapped write identical `--out` files, exit 0, and stderr reports `2 files, 3 records, 0 unrecorded`;
- `merges a file with itself to its own bytes` (Review Focus 4);
- `exits 1 and names the file it cannot read`: an invalid file gives status 1, and stderr contains its name and `RecordsError`'s message.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- packages/cli/test/args.test.ts packages/cli/test/cli.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `USAGE` gains:
  ```
    record merge <file…> --out <file>
        Merge records files from shards into one. The result does not depend on the order of
        the files.
  ```
- The handler resolves paths from `io.cwd`, writes `encodeRecords(mergeRecords(files))`, creates the output's directory, and reports on stderr.

- [ ] **Step 4: Run the whole check**

Run: `npm test`, `npm run lint`, `npm run typecheck`, `npm run check:deps`
Expected: all clean. Put the new test count in HANDOFF §1's health line.

- [ ] **Step 5: Commit**

```bash
git add packages/cli/src/args.ts packages/cli/src/cli.ts packages/cli/test/args.test.ts packages/cli/test/cli.test.ts HANDOFF.md
git commit -s -F <scratch>/msg.txt   # feat(cli): trommel record merge
```

---

## Carried to plan 2

The reviews of this plan's units found these. They belong to the recorder or to later precision work, not to this plan's code:

1. **The evidence contract** (DECISIONS 64 item 5) is the recorder's to keep:
   - the realpathed root;
   - `real` for misses;
   - absolute, realpathed scripts;
   - `t` before reads and after writes;
   - a `read` logged with every write that keeps old contents;
   - a worker id unique in the run;
   - narrow bookkeeping;
   - `worktreeOid` for symlinks;
   - `ignored` for directories.

   Plan 2's spike checks each against a real Vitest run.
2. **`.git` and run scope.** Vite's `searchForWorkspaceRoot` stats `.git`, which S does not hold, so every record would get `untracked-read .git` through run scope. Plan 2 decides whether `.git` (a directory or a gitdir file) is bookkeeping.
3. **Mode-only changes.** A `chmod` of a tracked file is not seen, because `worktreeOid` compares contents only. A file whose mode decides behaviour runs through a child process, which `subprocess` flags. M4 can compare modes.
4. **Shared package stores** outside the repository, such as Yarn's global cache and pnpm's global virtual store, map to `outside`. They are covered today by reaching `p:<kind>:#lockfile` and by resolution evidence. Plan 2 confirms this on a Yarn 4 and a pnpm fixture.
5. **Clock skew.** Cross-process `t` relies on each process's clock. The spike measures the skew between the main process and its workers.
6. **Precision.** A tracked file under a `node_modules` directory, such as a resolver fixture, is flagged rather than mapped to `f:`. Checking S's index first would fix that in M4.
7. **Main-process stats.** Vite's resolver stats each file it resolves, in the main process, so a stat of every resolved module is run scope, and its contents reach every record. The spike measures how much this adds. The candidate rule is that a stat of a transformed module is that module, as its read is: its resolution is covered by the pairs that load it.
8. **One worker, two environments.** When projects that are not isolated share a worker whose windows disagree on the environment, the run throws and writes no records. This is fail-safe. The spike checks whether Vitest ever does this.
9. **Vite's config bundle.** For an ESM config, Vite writes a bundle under `node_modules/.vite-temp/`, imports it and removes it. That write is not bookkeeping today, so it keeps every transformed module's read in run scope (DECISIONS 64 item 3), and every record holds every module. Plan 2 checks this on a real run. If it holds, plan 2 names that directory as bookkeeping, or narrows the rule to a main-process write that a worker later read or ran.
10. **For M3: hashing a record at H.** A record stores its closure's pairs, not its edges, so `closureOf` cannot be rerun at H: it cannot hash an `r:`, `c:`, `g:` or `u:` key the map lacks. M3 hashes each stored key from H directly: `f:` and `d:` from the tree, `p:` from the lockfile, hubs through `Resolver.hub` and `hubHash`, and a `u:` node from H's map, or ⊥ when its cause is gone.
