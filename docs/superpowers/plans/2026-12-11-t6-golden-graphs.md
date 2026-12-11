# T6 on the golden-graph repositories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Measure T6 (under 30 s cold, under 3 s incremental) on the six golden-graph repositories, record the numbers, and update every document that tracks T6.

**Architecture:** Four testable helpers in a new `tools/golden/src/t6.ts` pick the edited file, make the edit commit, compare map structure and read the plan's report. A thin `bench/golden-graph.ts` uses them with the golden tool's existing `verifyPin` and `goldenCommit`, times three fresh CLI processes per run (cold, incremental, plan), and prints canonical JSON. The documents land in the same pull request.

**Tech Stack:** TypeScript on Node 22.18+ through type stripping, git, Vitest 5.1.

**Spec:** [docs/superpowers/specs/2026-12-11-t6-golden-graphs-design.md](../specs/2026-12-11-t6-golden-graphs-design.md), which refreshes [golden-graphs spec](../specs/2026-11-21-golden-graphs-design.md) §11. Read both first.

## Global Constraints

- Zero runtime dependencies in `packages/{core,cli,vitest,jest}` (ADR-0002). Nothing new is installed: a new package is a download.
- No download at all. The bench reads `.trommel/golden` only; the cache is filled from the local clones with `node tools/golden/src/main.ts fetch --from ~/Projects/trommel-clones`. The clones are read through git only and never written to.
- Same input, same bytes out: the edit commit has a fixed author, committer, date and message, and output is `canonicalJsonPretty` from `@trommel/core`.
- Node 22.18 is the floor and `@types/node` is 22. `erasableSyntaxOnly`: no enums, namespaces or constructor parameter properties. Relative imports carry `.ts` extensions, and types use `import type`.
- Every git the helpers run drops the caller's `GIT_` variables with `withoutGitVariables` from `tools/golden/src/tree.ts`, then adds only its own.
- Tests come first. After a test file passes, mutate the code by hand once to prove the tests can fail, and say which mutation in the commit message.
- Commits are small and conventional, `git commit -s`, and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Write commit messages with the Write tool to a scratch file and commit with `-F`, never a shell heredoc.
- Ask Ojas before the first push and before any merge.
- `bench/TARGETS.md`'s targets are never edited. Its amendment is committed before any number is recorded.
- In a worktree, `node_modules/@trommel/{core,cli,vitest,jest}` must be junctions to this worktree's `packages/*`; check with `Get-ChildItem node_modules/@trommel | Select-Object Name, Target`. Delete `node_modules/.vitest-cache` if it exists.
- Verification before each commit: `npm test -- <files>`. Before the pull request: `npm test`, `npm run lint`, `npm run typecheck` and `npm run check:deps`, all clean.

## Review Focus

1. **An empty or unverified cache,** as in a fresh worktree. Expect exit status 2 and a message naming the repository and the `fetch --from` command, and no network access. Task 2, Step 6 runs the bench on an empty `--cache`.
2. **A caller's `GIT_` variables,** such as a hook's `GIT_DIR` or `GIT_INDEX_FILE`. `editCommit` sets its own `GIT_INDEX_FILE`, so expect the edit to land in the cache repository with the same id as without them, and the decoy repository and index untouched. Task 1 tests it.
3. **An edited file that has no final newline, uses CRLF, or is executable.** Expect the blob to be the original bytes plus exactly `EDIT_LINE`, and the mode kept. Task 1 tests all three.
4. **A plan that falls back to running every test,** because the map has another engine id or cannot be read. Its time is not the plan's, so expect a refusal naming the fallback, never a number. Task 1 tests `planSelected`.
5. **An edit that changes the graph,** so that "incremental" does other work than the cold build. Expect a refusal. Task 1 tests `sameStructure`, and Task 2 applies it to every repository.

---

### Task 1: The T6 helpers in `tools/golden`

**Files:**
- Create: `tools/golden/src/t6.ts`
- Test: `tools/golden/test/t6.test.ts`

**Interfaces:**
- Consumes: `withoutGitVariables`, `goldenCommit` and `type Golden` from `tools/golden/src/tree.ts`; `removeDir` from `tools/golden/src/remove.ts`; `buildGolden` from `tools/golden/src/build.ts` (tests only); `isLexed`, `reverseReach`, `canonicalJson`, `mapGraph`, `type Graph`, `type TrommelMap` from `@trommel/core`; `makeRepo` and `removeDir` from `tools/golden/test/repo.ts`.
- Produces:
  - `export const EDIT_LINE = '\n// trommel-golden edit\n';`
  - `export class T6Error extends Error`, with `override readonly name = 'T6Error'`. Every refusal below throws it.
  - `export interface Target { readonly path: string; readonly testsReaching: number }`
  - `export function pickEditTarget(map: Pick<TrommelMap, 'nodes' | 'tests' | 'snapshot'>, graph: Graph): Target`
  - `export interface Edit { readonly commit: string; readonly tree: string; readonly blob: string }`
  - `export function editCommit(repoDir: string, base: Pick<Golden, 'commit' | 'tree'>, path: string): Promise<Edit>`
  - `export function sameStructure(a: Pick<TrommelMap, 'nodes' | 'edges'>, b: Pick<TrommelMap, 'nodes' | 'edges'>): boolean`
  - `export function planSelected(stdout: string): number`

- [ ] **Step 1: Write the failing tests for `pickEditTarget`.**

  Start the file with the `scratch()` helper and `afterEach(removeDir)` cleanup of `tools/golden/test/tree.test.ts`. Build maps by hand. File nodes are `f:<path>`, an uncertain file also has `u:<path>`, `tests` holds paths, and edges run from dependent to dependency. A helper `mapOf(files: Record<string, string[]>, extra?: { uncertain?: string[]; modes?: Record<string, string>; tests: string[] })` makes `nodes` (every `f:` key, plus `u:` keys for `uncertain`), `edges` (`f:<file>` → `f:<import>`, provenance 1), `snapshot` (`[mode ?? '100644', '0'.repeat(40), path]` per file, sorted by path) and `tests`. The graph is `mapGraph(map)`.

  ```ts
  describe('pickEditTarget', () => {
    it('picks the certain lexed file that the most tests reach', () => {
      const map = mapOf({ 'src/core.ts': [], 'src/a.ts': ['src/core.ts'], 'src/a.test.ts': ['src/a.ts'], 'src/b.test.ts': ['src/core.ts'] },
        { tests: ['src/a.test.ts', 'src/b.test.ts'] });
      expect(pickEditTarget(map, mapGraph(map))).toEqual({ path: 'src/core.ts', testsReaching: 2 });
    });

    it('skips an uncertain file however many tests reach it', () => {
      // src/odd.ts is reached by three tests, src/core.ts by two.
      const map = mapOf({ 'src/core.ts': [], 'src/odd.ts': [], 'src/a.test.ts': ['src/core.ts', 'src/odd.ts'],
        'src/b.test.ts': ['src/core.ts', 'src/odd.ts'], 'src/c.test.ts': ['src/odd.ts'] },
        { uncertain: ['src/odd.ts'], tests: ['src/a.test.ts', 'src/b.test.ts', 'src/c.test.ts'] });
      expect(pickEditTarget(map, mapGraph(map))).toEqual({ path: 'src/core.ts', testsReaching: 2 });
    });

    it('skips files the engine does not lex and files that are not regular', () => {
      const all = ['src/data.json', 'src/types.d.ts', 'src/link.ts', 'src/core.ts'];
      const map = mapOf({ 'src/data.json': [], 'src/types.d.ts': [], 'src/link.ts': [], 'src/core.ts': [],
        'src/a.test.ts': all, 'src/b.test.ts': ['src/data.json', 'src/types.d.ts', 'src/link.ts'] },
        { modes: { 'src/link.ts': '120000' }, tests: ['src/a.test.ts', 'src/b.test.ts'] });
      expect(pickEditTarget(map, mapGraph(map))).toEqual({ path: 'src/core.ts', testsReaching: 1 });
    });

    it('breaks a tie with the smaller path', () => {
      const map = mapOf({ 'src/core.ts': [], 'src/base.ts': [], 'src/a.test.ts': ['src/core.ts', 'src/base.ts'],
        'src/b.test.ts': ['src/core.ts', 'src/base.ts'] }, { tests: ['src/a.test.ts', 'src/b.test.ts'] });
      expect(pickEditTarget(map, mapGraph(map)).path).toBe('src/base.ts');
    });

    it('refuses a map with no certain lexed file', () => {
      const map = mapOf({ 'package.json': [], 'src/odd.ts': [] }, { uncertain: ['src/odd.ts'], tests: [] });
      expect(() => pickEditTarget(map, mapGraph(map))).toThrow(T6Error);
      expect(() => pickEditTarget(map, mapGraph(map))).toThrow(/no certain lexed file/);
    });

    it('agrees with a map the CLI built', async () => {
      // Proves the key conventions above against the engine itself.
      const repo = makeRepo({
        'package.json': '{"name":"widget","type":"module"}\n',
        'src/core.ts': 'export const core = 1;\n',
        'src/a.ts': "import { core } from './core.ts';\nexport const a = core;\n",
        'src/odd.ts': 'export const load = (name: string) => import(name);\n',
        'src/a.test.ts': "import { a } from './a.ts';\nimport { load } from './odd.ts';\n",
        'src/b.test.ts': "import { core } from './core.ts';\nimport { load } from './odd.ts';\n",
        'src/c.test.ts': "import { load } from './odd.ts';\n",
      });
      const { map } = await buildGolden(repo.dir, repo.commit, scratch());
      expect(Object.keys(map.uncertain)).toContain('u:src/odd.ts');
      expect(pickEditTarget(map, mapGraph(map))).toEqual({ path: 'src/core.ts', testsReaching: 2 });
    });
  });
  ```

- [ ] **Step 2: Run them to see them fail.**
  Run: `npm test -- tools/golden/test/t6.test.ts`
  Expected: FAIL, `t6.ts` does not exist.

- [ ] **Step 3: Implement `EDIT_LINE`, `T6Error`, `Target` and `pickEditTarget` in `tools/golden/src/t6.ts`.**
  The candidates are the `snapshot` entries whose mode is `100644` or `100755`, whose path `isLexed`, which have an `f:` node in `graph`, and which have no `u:<path>` in `map.nodes`. For each, one `reverseReach` from its node counts the tests `t` whose `f:<t>` node is reached. The most wins; ties go to the path that compares smaller with `<`. One reverse reach per candidate is a few seconds on prettier (about 6,000 candidates, 83,000 edges), outside every timing. No candidate throws `T6Error('no certain lexed file to edit')`.

- [ ] **Step 4: Run the tests to see them pass.**
  Run: `npm test -- tools/golden/test/t6.test.ts`
  Expected: PASS, 6 tests.

- [ ] **Step 5: Write the failing tests for `editCommit`.**

  Use the file's `scratch()` helper, the `withEnv` helper copied from `tools/golden/test/tree.test.ts`, and a `git(cwd, ...args)` helper that returns trimmed UTF-8 stdout. The base comes from `goldenCommit`, whose id is fixed, so two repositories give the same base.

  ```ts
  const FILES = {
    'package.json': '{"name":"widget"}\n',
    'src/deep dir/mod.ts': 'export const m = 1;', // no final newline
    'src/crlf.ts': 'export const c = 1;\r\n',
    'bin/run.ts': '#!/usr/bin/env node\n',
  };
  const CONFIG = new TextEncoder().encode('{}\n');

  /** A repository with FILES, bin/run.ts executable, and its golden commit. */
  async function based(): Promise<{ dir: string; base: Golden }> {
    const repo = makeRepo(FILES);
    git(repo.dir, 'update-index', '--chmod=+x', 'bin/run.ts');
    git(repo.dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'x');
    const pin: Pin = { name: 'acme/widget', url: 'https://example.invalid/w.git', commit: git(repo.dir, 'rev-parse', 'HEAD'),
      tree: git(repo.dir, 'rev-parse', 'HEAD^{tree}'), objectFormat: 'sha1' };
    return { dir: repo.dir, base: await goldenCommit(repo.dir, pin, CONFIG) };
  }

  describe('editCommit', () => {
    it('appends the edit line to the exact bytes and changes nothing else', async () => {
      const { dir, base } = await based();
      const edit = await editCommit(dir, base, 'src/deep dir/mod.ts');
      expect(git(dir, 'cat-file', 'blob', `${edit.commit}:src/deep dir/mod.ts`)).toBe(`export const m = 1;${EDIT_LINE}`.trimEnd());
      expect(git(dir, 'rev-parse', `${edit.commit}^`)).toBe(base.commit);
      expect(git(dir, 'rev-parse', `${edit.commit}^{tree}`)).toBe(edit.tree);
      expect(git(dir, 'diff-tree', '-r', '--name-only', base.commit, edit.commit)).toBe('src/deep dir/mod.ts');
    });

    it('keeps CRLF bytes as they are', async () => {
      const { dir, base } = await based();
      const edit = await editCommit(dir, base, 'src/crlf.ts');
      expect(git(dir, 'cat-file', 'blob', edit.blob)).toBe(`export const c = 1;\r\n${EDIT_LINE}`.trimEnd());
    });

    it('keeps the mode of an executable file', async () => {
      const { dir, base } = await based();
      const edit = await editCommit(dir, base, 'bin/run.ts');
      expect(git(dir, 'ls-tree', edit.commit, 'bin/run.ts')).toMatch(/^100755 blob /);
    });

    it('makes the same commit in two repositories', async () => {
      const a = await based();
      const b = await based();
      expect(a.base.commit).toBe(b.base.commit);
      expect((await editCommit(a.dir, a.base, 'src/crlf.ts')).commit).toBe((await editCommit(b.dir, b.base, 'src/crlf.ts')).commit);
    });

    it("keeps the caller's GIT_ variables out", async () => {
      const plain = await based();
      const expected = (await editCommit(plain.dir, plain.base, 'src/crlf.ts')).commit;
      const decoy = makeRepo({ 'x.txt': 'x\n' });
      const index = join(scratch(), 'decoy-index');
      const before = git(decoy.dir, 'count-objects', '-v');
      const { dir, base } = await based();
      const vars = { GIT_DIR: join(decoy.dir, '.git'), GIT_INDEX_FILE: index, GIT_AUTHOR_DATE: '2001-01-01T00:00:00Z' };
      const edit = await withEnv(vars, () => editCommit(dir, base, 'src/crlf.ts'));
      expect(edit.commit).toBe(expected);
      expect(git(dir, 'cat-file', '-t', edit.commit)).toBe('commit');
      expect(git(decoy.dir, 'count-objects', '-v')).toBe(before);
      expect(existsSync(index)).toBe(false);
    });

    it('refuses a path that is not a file of the base', async () => {
      const { dir, base } = await based();
      await expect(editCommit(dir, base, 'src/missing.ts')).rejects.toThrow(T6Error);
      await expect(editCommit(dir, base, 'src/missing.ts')).rejects.toThrow(/src\/missing\.ts/);
      await expect(editCommit(dir, base, 'src/deep dir')).rejects.toThrow(T6Error);
    });
  });
  ```

  `.trimEnd()` is there because the `git` helper trims stdout; compare raw bytes instead if you prefer (`execFileSync` with no encoding).

- [ ] **Step 6: Run them to see them fail.**
  Run: `npm test -- tools/golden/test/t6.test.ts`
  Expected: FAIL, `editCommit` is not exported.

- [ ] **Step 7: Implement `Edit` and `editCommit` in `tools/golden/src/t6.ts`.**
  Run git with `execFile`, never a shell, with `env: { ...withoutGitVariables(process.env), ...own }`. Take the entry with `ls-tree -z <base.commit> -- <path>`. Anything other than one `100644` or `100755` blob at exactly `path` throws `T6Error` naming the path. Read the blob as bytes (`cat-file blob`, buffer output). Write the new blob with `hash-object -w --stdin` on the bytes plus `EDIT_LINE`; with `--stdin` and no `--path`, git applies no filters. Write the tree through a temporary index in a `mkdtemp` directory, removed with `removeDir` in a `finally`: `read-tree <base.tree>`, `update-index --cacheinfo <mode>,<blob>,<path>`, `write-tree`, each with `GIT_INDEX_FILE` set to that file. Commit with `-c i18n.commitEncoding=UTF-8 commit-tree <tree> -p <base.commit> -m 'trommel-golden edit'`, with author and committer `trommel-golden <golden@trommel.invalid>` dated `2026-12-11T00:00:00Z`.

- [ ] **Step 8: Run the tests to see them pass.**
  Run: `npm test -- tools/golden/test/t6.test.ts`
  Expected: PASS, 12 tests.

- [ ] **Step 9: Write the failing tests for `sameStructure` and `planSelected`.**

  ```ts
  describe('sameStructure', () => {
    const base = { nodes: { 'f:a.ts': '1', 'f:b.ts': '2' }, edges: { 'f:a.ts': { 'f:b.ts': 1 } } };
    it('ignores node hashes', () => {
      expect(sameStructure(base, { ...base, nodes: { 'f:a.ts': '9', 'f:b.ts': '8' } })).toBe(true);
    });
    it('sees a node added', () => {
      expect(sameStructure(base, { ...base, nodes: { ...base.nodes, 'f:c.ts': '3' } })).toBe(false);
    });
    it('sees an edge added or its provenance changed', () => {
      expect(sameStructure(base, { ...base, edges: { 'f:a.ts': { 'f:b.ts': 1 }, 'f:b.ts': { 'f:a.ts': 1 } } })).toBe(false);
      expect(sameStructure(base, { ...base, edges: { 'f:a.ts': { 'f:b.ts': 2 } } })).toBe(false);
    });
  });

  describe('planSelected', () => {
    it('gives the number of tests static reachability would run', () => {
      expect(planSelected('{\n  "wouldRun": 12,\n  "wouldSkip": ["x.test.ts"]\n}\n')).toBe(12);
    });
    it('refuses a plan that fell back to running everything', () => {
      const out = '{"fallback": "the map was built by engine \\"trommel-static-5\\", expected trommel-static-6", "wouldRun": 3}';
      expect(() => planSelected(out)).toThrow(T6Error);
      expect(() => planSelected(out)).toThrow(/trommel-static-5/);
    });
    it('refuses output that is not a plan report', () => {
      expect(() => planSelected('trommel plan: oops')).toThrow(/not a plan report/);
      expect(() => planSelected('{"wouldSkip": []}')).toThrow(/not a plan report/);
    });
  });
  ```

- [ ] **Step 10: Run them to see them fail.**
  Run: `npm test -- tools/golden/test/t6.test.ts`
  Expected: FAIL, the two functions are not exported.

- [ ] **Step 11: Implement `sameStructure` and `planSelected` in `tools/golden/src/t6.ts`.**
  `sameStructure` compares the sorted node keys and `canonicalJson` of `edges`. `planSelected` parses the JSON. A `fallback` string throws `T6Error` that quotes it, and a missing or non-integer `wouldRun` throws `T6Error('not a plan report: …')`.

- [ ] **Step 12: Run the file to see it pass, then mutate by hand.**
  Run: `npm test -- tools/golden/test/t6.test.ts`
  Expected: PASS, 18 tests. Then, one at a time, (a) drop the `u:` check in `pickEditTarget` and (b) drop `withoutGitVariables` in `editCommit`. Each must fail a test. Restore both.

- [ ] **Step 13: Lint, typecheck and commit.**
  Run: `npm run lint` and `npm run typecheck`. Expected: clean.
  Message: `feat(golden): the T6 helpers: the edited file, the edit commit, structure and plan checks`, naming the two hand mutations and the tests that caught them.

---

### Task 2: The bench, its amendment and the numbers

**Files:**
- Modify: `bench/TARGETS.md` (the Amendments section)
- Create: `bench/golden-graph.ts`
- Create: `bench/results/<YYYY-MM-DD>-golden-graph-win32.json`, dated the day of the run
- Modify: `bench/README.md` (a new section)

**Interfaces:**
- Consumes: Task 1's `EDIT_LINE`, `T6Error`, `pickEditTarget`, `editCommit`, `sameStructure`, `planSelected`; `parsePins`, `dirName`, `type Pin` from `tools/golden/src/pins.ts`; `verifyPin`, `goldenCommit`, `withoutGitVariables`, `TreeError`, `CONFIG_NAME` from `tools/golden/src/tree.ts`; `removeDir` from `tools/golden/src/remove.ts`; `decodeSmap`, `canonicalJsonPretty`, `repoRoot`, `ENGINE` from `@trommel/core`.
- Produces: `node bench/golden-graph.ts [--cache <dir>] [--runs <n>] [--only <name>]`. It prints canonical JSON on stdout and exits 0. It exits 2 on a usage or setup error, a `TreeError` or a `T6Error`, with one line on stderr naming the repository.

- [ ] **Step 1: Write the amendment and commit it before any measurement.**
  In `bench/TARGETS.md`, replace `None.` under `## Amendments` with:

  ```markdown
  ### 2026-12-11: T6's "incremental", before its first measurement

  - **What it means.** T6's incremental build is the map of a commit one edit after a golden-graph pin, built in a fresh process while the pin's map exists. The edit appends one comment line to the lexed file, not uncertain, that the most tests reach.
  - **What it is today.** Trommel does not cache extraction yet. Architecture §3.2 and DECISIONS 15 plan a cache keyed by blob OID and extractor version, but nothing has built it, so this build re-reads, re-lexes and re-resolves every file. In M1, "incremental" is a full rebuild.
  - **Why measure it anyway.** T6 is an M1 target, and the build M1 runs after an edit is this one. When an extraction cache lands, incremental is measured again against the same target.
  - **The target is unchanged:** under 3 s. Decided in the golden-graphs design (§11) and DECISIONS 43, refreshed in `docs/superpowers/specs/2026-12-11-t6-golden-graphs-design.md`.
  ```

  Message: `docs(bench): what T6's incremental build means, before its first measurement`.

- [ ] **Step 2: Fill the cache from the local clones.**
  Run: `node tools/golden/src/main.ts fetch --from ~/Projects/trommel-clones`
  Expected: six `<name>: <commit> ready` lines, exit 0. No network: `--from` reads the clones.

- [ ] **Step 3: Write `bench/golden-graph.ts`.**
  Follow `bench/static-graph.ts`: a header comment with the usage, `parseArgs`, and `canonicalJsonPretty` on stdout.
  - **Arguments.** `--cache` defaults to `.trommel/golden` under `repoRoot` of this repository. `--runs` must be a positive integer and defaults to 5. `--only` names one pin; an unknown name is a usage error, as in `tools/golden/src/main.ts`.
  - **Per repository, untimed:**
    1. `verifyPin`. If it returns null, exit 2 with `<name>: no verified tree of <commit> in <cache>; run node tools/golden/src/main.ts fetch --from ~/Projects/trommel-clones`.
    2. `goldenCommit` with the bytes of `tools/golden/repos/<dirName>/trommel.config.json`.
    3. In a `mkdtemp` scratch directory, build `<scratch>/base/map.smap` with the CLI, then `decodeSmap` it.
    4. `pickEditTarget`, then `editCommit`. Build the edit's map with the CLI, decode it, and refuse with `T6Error` unless `sameStructure(golden, edit)`.
  - **Timed, `runs` times in this order:**
    - `graph --rev <golden> --out <scratch>/cold.smap`;
    - `graph --rev <edit> --out <scratch>/incremental.smap`;
    - `plan --mode shadow --static --map <scratch>/base --head <edit>`, whose stdout goes through `planSelected`.
    Each is `spawnSync(process.execPath, [CLI, ...])` in the cache repository, where `CLI` is `join(import.meta.dirname, '..', 'packages', 'cli', 'src', 'main.ts')` as in `bench/static-graph.ts`, timed with `performance.now()` around the call. The env is `withoutGitVariables(process.env)` without `GITHUB_OUTPUT` and `GITHUB_STEP_SUMMARY`. A non-zero status throws, with the command and its stderr.
  - **The report:**
    - `benchmark: 'golden-graph'`;
    - `engine: ENGINE`;
    - `environment` (`node`, `os`, `cpu`, `git`), as in `bench/static-graph.ts`;
    - `trommel: { commit, dirty }` (`git rev-parse HEAD`, and whether `git status --porcelain` printed anything);
    - `runs`;
    - `repos`, keyed by pin name.

    Each repository's entry holds:
    - `files`: snapshot entries whose mode is not `040000`;
    - `lexedFiles`, `nodes`, `edges`, `tests`, `uncertainFiles`, all counted on the golden map;
    - `mapBytes`: the size of the golden SMAP file;
    - `golden`, `edit`, `editedFile` and `testsReaching`;
    - `selected`: what `planSelected` returns;
    - `coldMs`, `incrementalMs` and `planMs`: medians, rounded to whole milliseconds, with an even count taking the mean of the middle two;
    - `runs`;
    - `samplesMs`: `{ cold, incremental, plan }`, every timing in run order.
  - The scratch directory is removed with `removeDir` in a `finally`.

- [ ] **Step 4: Lint and typecheck.**
  Run: `npm run lint` and `npm run typecheck`. Expected: clean.

- [ ] **Step 5: Smoke-run one repository.**
  Run: `node bench/golden-graph.ts --only honojs/hono --runs 1`
  Expected: exit 0. `repos["honojs/hono"]` has `files` 586, matching `counts.files` in `tools/golden/repos/honojs__hono/summary.json`, and `selected` ≥ `testsReaching`. Its `editedFile` is a `.ts` or `.tsx` file. Discard this output.

- [ ] **Step 6: Check the refusal on an empty cache.**
  Run: `node bench/golden-graph.ts --cache <a new empty scratch directory> --only honojs/hono`
  Expected: exit 2, and one stderr line naming `honojs/hono` and `fetch --from`. Nothing is fetched.

- [ ] **Step 7: Commit the script.**
  Message: `feat(bench): T6 on the golden-graph repositories`.

- [ ] **Step 8: Run it on a clean tree.**
  Run: `git status --porcelain` (expected: empty), then `node bench/golden-graph.ts > bench/results/<YYYY-MM-DD>-golden-graph-win32.json`.
  Expected: exit 0, `trommel.dirty` false, and `engine` `trommel-static-6`. For prettier, `files` is 9806, `coldMs` is under 30,000 and `incrementalMs` under 3,000. A miss is recorded as it is, never rerun until it passes.

- [ ] **Step 9: Add the README section.**
  In `bench/README.md`, after "The lockfile corpus check", add `## Golden graphs: node bench/golden-graph.ts [--cache <dir>] [--runs <n>] [--only <name>]`, covering:
  - What it times, in one paragraph: the three processes, and what "cold" means here (a fresh process with no Trommel cache, while the OS file cache is warm), linking the TARGETS.md amendment for "incremental".
  - That it never downloads, and the `fetch --from` command that fills the cache.
  - A table with one row per repository, largest first: Date, Repository, Files, Lexed, Nodes, Edges, Tests, Uncertain, Cold, Incremental, Plan, Edited file (tests reaching), Selected.
  - The verdict against T6 as the protocol asks, misses included. Say that none of the six has 10,000 files: prettier, at 9,806, is the nearest, and the synthetic 10,000-file row above stands beside it.
  - The raw output's path.

- [ ] **Step 10: Commit the numbers.**
  Message: `chore(bench): T6 measured on the six golden-graph repositories`, giving prettier's three medians in the body.

---

### Task 3: Documents

**Files:**
- Modify: `DECISIONS.md`, `HANDOFF.md`, `docs/roadmap.md`, `docs/superpowers/specs/2026-11-21-golden-graphs-design.md`, `docs/superpowers/specs/2026-12-11-t6-golden-graphs-design.md`, `docs/superpowers/plans/2026-11-21-golden-graphs.md`, `tools/golden/README.md`

**Interfaces:**
- Consumes: the results file of Task 2 and its README section.

- [ ] **Step 1: Take the DECISIONS number.**
  Run: `git fetch origin` then `git grep -n "^## [0-9]*\." origin/main -- DECISIONS.md | tail -3`
  Expected: the last entry is 57, so this one is 58. If `main` moved, take the next free number and use it everywhere below.

- [ ] **Step 2: Write DECISIONS 58, "T6 measured on the golden-graph repositories (<date>)",** in the log's Context, Decision and Evidence form:
  - **Context:** T6, spec §11 and DECISIONS 43's call on "incremental", and the 2026-12-11 design.
  - **Decision:** the bench and its four calls: no download, the certain lexed file that most tests reach, the structure check, and the TARGETS.md amendment committed before the numbers.
  - **Evidence:** each repository's medians, prettier's against both targets, the tests added in Task 1 with their hand mutations, and the full-suite count.
  - **Implication:** T6 is met (or missed, as measured). Once an extraction cache lands, incremental is measured again.

- [ ] **Step 3: Update HANDOFF.**
  - The header's update line: a dated sentence for T6.
  - §1: a bullet like the 2026-12-11 one, with the numbers and the test count.
  - The "Not built yet" line under the golden graphs.
  - The worklist: item 2 is done; renumber.
  - §8: strike plan item 2, and rewrite the T6 bullet with the numbers.
  - §9: a row for T6 on the golden repositories, with the results file.
  - §13: the table row for entry 58.

- [ ] **Step 4: Update the rest.**
  - `docs/roadmap.md`'s progress line: the §8 fixes are done, as are T6 (DECISIONS 58), so only the reviews' final sign-off is left.
  - The golden-graphs spec's status line: T6 is built, with the date and the entry number.
  - This plan's design note: a status line saying it is built on this branch.
  - The golden-graphs plan's Task 13: its checkboxes ticked, and a pointer to this plan.
  - `tools/golden/README.md`: one line saying that `src/t6.ts` serves `bench/golden-graph.ts` and never fetches.

- [ ] **Step 5: Verify everything.**
  Run: `npm test`, `npm run lint`, `npm run typecheck` and `npm run check:deps`.
  Expected: all clean. The test count is 1,507 + 18 in 64 files; write the real figure into HANDOFF §1 and DECISIONS 58. No engine change is made, so no golden summary moves. To confirm, `node tools/golden/src/main.ts check` exits 0.

- [ ] **Step 6: Commit, then stop.**
  Message: `docs: record T6 on the golden-graph repositories (DECISIONS 58)`. Ask Ojas before pushing the branch and opening the pull request.
