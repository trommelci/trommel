# Golden graphs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pin six corpus repositories, check every import of each against TypeScript, commit reviewable summaries and reviews, enforce them in CI, and measure T6 on them.

**Architecture:** A new workspace, `tools/golden`, fetches each pinned tree into `.trommel/golden/`, adds the golden config as a deterministic commit, builds the map with the CLI's own `run`, and summarizes it. An oracle built on TypeScript 6.0.3's parser and resolver, over git objects, finds every import site and every repository file it loads. Containment checks compare those with the lexer and the map. `.github/workflows/golden.yml` runs `fetch` and `check` on Ubuntu and Windows.

**Tech Stack:** TypeScript on Node 22.18+ through type stripping, git, the `typescript` 6.0.3 compiler API, Vitest 5.1, fast-check, GitHub Actions.

**Spec:** [docs/superpowers/specs/2026-11-21-golden-graphs-design.md](../specs/2026-11-21-golden-graphs-design.md). Read it first. Section numbers below (§n) are the spec's.

**Status:** done (2026-12-12). The plan's final review ticked each step from its task's commits on `main`:
- Task 1: `fa858af`, in #31 (DECISIONS 41).
- Tasks 2 to 10: `eb41380` to `4bbfb30`, in #32 (DECISIONS 43).
- Task 11: the first reviews from `d3face3`, in #33.
- Task 12: `55dec28`, in #38.
- Task 13: `7931006`, in #45 (DECISIONS 58).
- Task 14: `36bba33`, in #32. Later merges kept its documents current.

The final review itself (DECISIONS 62) is the final pass of the six reviews and the triage of [the deferred notes](2026-11-21-golden-graphs-deferred.md).

**Scope.** This plan is the spec's landing step 1 (§12), plus the one fix that must merge before it: Task 1, `createRequire`, which the check reports as unsafe on hono, vuejs/core and es-toolkit (§5). The other four known gaps of §8.1 and the phantom-dependency fix of §8.2 each get their own plan after this one lands, and each regenerates the summaries it moves.

**Branches.**
- Task 1: `m1/create-require`, from `origin/main`, with its own pull request.
- Tasks 2 to 14: `m1/golden-graphs`, from `m1/create-require`. Cherry-pick the spec commit `daf005b` and this plan's commit onto it from `claude/milestone-1-next-steps-98d27a`. Retarget the pull request to `main` after `m1/create-require` merges.
- Any unsafe finding of Task 10 gets its own branch and pull request, merged before `m1/golden-graphs` (§7.3), which then rebases onto it.

## Global Constraints

- Zero runtime dependencies in `packages/{core,cli,vitest,jest}` (ADR-0002). `tools/golden` uses only the pinned `typescript` 6.0.3 and nothing new, since a new package is a download.
- Same input, same bytes out: summaries and check results are canonical JSON (`canonicalJsonPretty` from `@trommel/core`), and samples are chosen by hash, never at random.
- Corpus repositories are read through git only. Their dependencies are never installed, their code never runs, and the six clones at `~/Projects/trommel-clones` are never written to.
- Node 22.18 is the floor and `@types/node` is 22. `erasableSyntaxOnly`: no enums, namespaces or constructor parameter properties. Relative imports carry `.ts` extensions, and types use `import type`.
- Tests come first. Property tests are seeded (`TROMMEL_FC_SEED`, default `20261116`). After a test file passes, mutate the code by hand once to prove the tests can fail, and say which mutation in the commit message.
- Commits are small and conventional, `git commit -s`, and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Write commit messages and scripts with the Write tool, not shell heredocs.
- Ask Ojas before the session's first push and before any merge. CI's fetch of the six trees is approved (§3). No other download.
- A change that moves a golden hash says whether the engine id changes (HANDOFF §1.1 item 2).
- In a worktree, junction `packages/*` and `tools/golden` into `node_modules/@trommel/`, and delete `node_modules/.vitest-cache`, or tests load another checkout's code (HANDOFF §12).
- Verification before each commit: `npm test -- <files>`. Before each pull request: `npm test`, `npm run lint`, `npm run typecheck` and `npm run check:deps`, all clean.

## Review Focus

1. **A pin that cannot be fetched,** from GitHub after an upstream force-push, or from a local clone that refuses a want by commit id. Expect an error that names the repository and commit, and an exit status of 2, never a check run on the wrong tree. Task 3 tests a source that lacks the commit.
2. **Windows paths inside the TypeScript host.** A backslash or a drive letter reaching a summary would break byte equality across OSes. Expect identical summary bytes on both CI jobs. Task 6 asserts that every landing is a POSIX repository path.
3. **Huge minified files,** such as Yarn's 3 MB bundled release. Expect the check to finish and compare them like any other file. Task 5 tests a one-line minified file with several requires.
4. **A cache directory left half-done** by an interrupted fetch, or not a git repository at all. Expect `fetch` to repair it or fail clearly, and `check` never to read an unverified tree. Task 3 tests a corrupt cache entry.
5. **A golden config the CLI rejects.** Expect `update` to fail naming the file and the CLI's message, not to write a summary. Task 9 tests an invalid config.

---

### Task 1: `createRequire` under any name gives records (M6, probe 7)

**Files:**
- Modify: `packages/core/src/lex/ts.ts` (`recognize`: a pre-pass, plus the `require` branch near line 954)
- Test: `packages/core/test/lex/lexer.test.ts`, new fixture `packages/core/test/fixtures/lex/create-require.mjs` with `create-require.mjs.expected.json`
- Test: `packages/core/test/graph/static.test.ts` (one builder test)
- Docs: `DECISIONS.md` (next number on `origin/main`), `HANDOFF.md` §4 lexer row and §11 (the `createRequire` bullet goes)

**Interfaces:**
- Produces: no new exports. `lexImports` gains records of kind `require` and `require-resolve` for calls through a `createRequire` result.

- [x] **Step 1: Write the failing tests** in `lexer.test.ts`, with `const specs = (src: string) => lexImports(src, 'js').imports.map((r) => [r.kind, r.specifier]);`

```ts
describe('createRequire', () => {
  it('records calls through a bound name (the review probe)', () => {
    expect(specs("const load = createRequire(import.meta.url);\nload('./x.cjs');\nload.resolve('./y.cjs');")).toEqual([['require', './x.cjs'], ['require-resolve', './y.cjs']]);
  });
  it('records a call chained on createRequire (hono, vuejs/core)', () => {
    expect(specs("createRequire(import.meta.url).resolve('typescript/bin/tsc');")).toEqual([['require-resolve', 'typescript/bin/tsc']]);
    expect(specs("createRequire(import.meta.url)('../package.json').version;")).toEqual([['require', '../package.json']]);
  });
  it('treats module.createRequire and m.createRequire alike', () => {
    expect(specs("const load = m.createRequire(__filename);\nload('./z');")).toEqual([['require', './z']]);
  });
  it('gives a non-literal record for a non-literal call (es-toolkit SDK)', () => {
    expect(specs('const absRequire = createRequire(p);\nabsRequire(p2).setup();')).toEqual([['require', null]]);
  });
  it('gives a non-literal record when the function escapes', () => {
    expect(specs('const r = createRequire(u);\nuse(r);')).toEqual([['require', null]]);
    expect(specs('module.exports = createRequire(import.meta.url);')).toEqual([['require', null]]);
  });
  it('leaves `const require = createRequire(…)` as it was', () => {
    expect(specs("const require = createRequire(import.meta.url);\nrequire('./a');")).toEqual([['require', './a']]);
  });
  it('ignores an import of createRequire that is never called', () => {
    expect(specs("import { createRequire } from 'node:module';")).toEqual([['static', 'node:module']]);
  });
});
```

Add `create-require.mjs` with the hono, vuejs/core and es-toolkit lines from §5 plus a bound call, and write its `.expected.json` by hand, in the shape `golden.test.ts` projects.

In `static.test.ts`, add `it('links a test that resolves through createRequire to the package')`: a repository whose test calls `createRequire(import.meta.url).resolve('typescript/bin/tsc')` and whose lockfile has `typescript`. The map has an edge from the test toward `typescript`'s `p:` node, and the file is not in `uncertain`.

- [x] **Step 2: Run them and watch them fail**

Run: `npm test -- packages/core/test/lex packages/core/test/graph/static.test.ts`
Expected: the seven new `createRequire` tests and the fixture fail with missing records; everything else passes.

- [x] **Step 3: Implement in `recognize`**

A pre-pass over the tokens finds each identifier `createRequire` followed by `(`, after a dot or not, and its matching `)` at `close`:
- `close + 1` is `(`: `call('require', i, close + 1)`;
- `close + 1..3` is `.resolve(`: `call('require-resolve', i, close + 3)`;
- after skipping back over a receiver (`m.` or `module.`), the three tokens before it are `const|let|var`, an identifier `X` and `=`: `X === 'require'` needs nothing (the existing branch handles it); otherwise add `X` to a set `aliases`, remembering the index of its binding token;
- anything else: `push('require', i, null)`.

In the main loop, a word in `aliases` (not after a dot) is handled like `require`: `X(` gives `call('require', …)`, and `X.resolve(` gives `call('require-resolve', …)`. Any other occurrence except its binding gives `push('require', i, null)`. Names are file-wide, with no scope analysis: a second variable of the same name costs precision only.

- [x] **Step 4: Run the tests and watch them pass.** Run the same command. Expected: PASS.

- [x] **Step 5: Prove the tests can fail.** Remove the escape rule. Expected: the escape test fails. Restore it.

- [x] **Step 6: Check the engine id and replay this repository's history.** `packages/core/test/graph/golden.test.ts` and `smap/golden.test.ts` still pass unchanged, since the fixture has no `createRequire`. The engine stays `trommel-static-4` by entry 26's rule: a map from the older builder lacks only edges that were missing anyway, so planning from it is no less safe than before. Replay the last 70 non-merge commits of this repository with `main`'s CLI and this branch's, as memory `sieve-planner-history-replay` describes. Expected: identical `run` minus `wouldSkip` on all 70.

- [x] **Step 7: Write the DECISIONS entry and HANDOFF edits, then commit**

The DECISIONS entry gives context (review M6 probe 7, found on three golden repositories), the decision (the rules of Step 3, the engine id kept) and evidence (the tests, the mutation, the replay counts).

```bash
git add packages/core/src/lex/ts.ts packages/core/test DECISIONS.md HANDOFF.md
git commit -s -F <message file>
```
Message: `fix(core/lex): record calls through createRequire under any name`.

---

### Task 2: The `tools/golden` workspace and its pins

**Files:**
- Create: `tools/golden/package.json`, `tools/golden/README.md`, `tools/golden/repos.json`, `tools/golden/src/pins.ts`
- Test: `tools/golden/test/pins.test.ts`
- Modify: `package-lock.json` (`npm install --package-lock-only --offline`)

**Interfaces:**
- Produces: `interface Pin { readonly name: string; readonly url: string; readonly commit: string; readonly tree: string; readonly objectFormat: 'sha1' | 'sha256' }`, `class PinError extends Error`, `parsePins(text: string): Pin[]`, and `dirName(pin: Pin): string` (`'honojs/hono'` → `'honojs__hono'`).

- [x] **Step 1: Write `package.json` and `repos.json`.** The package is `@trommel/tool-golden`, private, Apache-2.0, `"type": "module"`, with `"dependencies": { "@trommel/core": "0.0.0", "@trommel/cli": "0.0.0", "typescript": "6.0.3" }`. `repos.json` is `{ "repos": [ … ] }`, holding the six pins of §5 in the table's order, each `{ name, url: "https://github.com/<name>.git", commit, tree, objectFormat: "sha1" }`. Then run `npm install --package-lock-only --offline`. Expected: `package-lock.json` gains `tools/golden` and its link, and nothing is downloaded.

- [x] **Step 2: Write the failing tests**

```ts
it('reads the six pins in order', () => {
  const pins = parsePins(readFileSync(new URL('../repos.json', import.meta.url), 'utf8'));
  expect(pins.map(dirName)).toEqual(['honojs__hono', 'excalidraw__excalidraw', 'vuejs__core', 'toss__es-toolkit', 'prettier__prettier', 'typescript-eslint__typescript-eslint']);
  expect(pins[0]).toEqual({ name: 'honojs/hono', url: 'https://github.com/honojs/hono.git', commit: '75ff8e3ea18485589816881c6278bc9783e56602', tree: '8b92624c4bf568f56ebf8b4532458432b40f7e6b', objectFormat: 'sha1' });
});
it.each([
  ['a short commit', { commit: '75ff8e3' }, /commit/],
  ['a URL that is not the name', { url: 'https://github.com/other/x.git' }, /url/],
  ['an unknown field', { extra: 1 }, /extra/],
  ['an unknown object format', { objectFormat: 'md5' }, /objectFormat/],
])('refuses %s', (_, change, message) => {
  expect(() => parsePins(JSON.stringify({ repos: [{ ...HONO, ...change }] }))).toThrow(message);
});
it('refuses a repeated name', () => expect(() => parsePins(JSON.stringify({ repos: [HONO, HONO] }))).toThrow(/twice/));
```

(`HONO` is the first pin as a literal object.)

- [x] **Step 3: Run them and watch them fail.** Run: `npm test -- tools/golden/test/pins.test.ts`. Expected: FAIL, `parsePins` not defined.
- [x] **Step 4: Implement `pins.ts`.** Validate by hand, as `packages/cli/src/config.ts` does. The commit and the tree are lowercase hex of 40 characters for SHA-1, or 64 for SHA-256.
- [x] **Step 5: Run them and watch them pass;** mutate (accept a duplicate name) and restore.
- [x] **Step 6: Commit.** `README.md` states the three commands, the local rule of §9, and that a pin moves only in a reviewed pull request. Message: `feat(tools/golden): the workspace and the six pins`.

---

### Task 3: Fetching a pin and making the golden commit

**Files:**
- Create: `tools/golden/src/tree.ts`, `tools/golden/test/repo.ts` (the fixture helper)
- Test: `tools/golden/test/tree.test.ts`

**Interfaces:**
- Consumes: `Pin`, `dirName` (Task 2).
- Produces:
  - `fetchPin(pin: Pin, cacheDir: string, from: string | null): Promise<string>`, which returns the repository directory `<cacheDir>/<dirName>`;
  - `goldenCommit(repoDir: string, pin: Pin, config: Uint8Array): Promise<Golden>`, with `interface Golden { readonly commit: string; readonly tree: string; readonly configBlob: string }`;
  - `class TreeError extends Error`;
  - in the test helper, `makeRepo(files: Record<string, string>): { dir: string; commit: string; tree: string }`, which uses git with the `-c user.*` and `core.autocrlf=false` settings of `packages/cli/test/cli.test.ts`.

- [x] **Step 1: Write the failing tests.** Each uses a source directory `clones/<owner>__<name>` made by `makeRepo`:
  - `fetches from local clones and verifies the tree`: after `fetchPin`, `git -C <repo> rev-parse <commit>^{tree}` equals `pin.tree`;
  - `does not fetch again`: delete the source, and a second `fetchPin` still returns;
  - `refuses a tree that is not the pin's`, a `TreeError` naming `pin.name`;
  - `names the repository and commit when the source lacks it`, a `TreeError` matching both;
  - `repairs a cache entry that is not a repository`: a plain directory at the target is replaced;
  - `never writes to the source`: the source's refs and `git count-objects -v` are unchanged;
  - `makes the same golden commit everywhere`: two cache directories give equal `commit` values; `git show <commit>:trommel.config.json` gives the config bytes; `configBlob` equals `git hash-object` of them; and the golden tree minus `trommel.config.json` equals the pinned tree's entries;
  - `refuses a pinned tree that has trommel.config.json`.
- [x] **Step 2: Run them and watch them fail.** Run: `npm test -- tools/golden/test/tree.test.ts`.
- [x] **Step 3: Implement `tree.ts`**
  - **Fetching:** `git init -q`, then `git fetch --depth 1 --no-tags <source> <commit>`. The source is `pin.url`, or `pathToFileURL(join(from, dirName(pin))).href`. If a local clone refuses a want by commit id, pass `--upload-pack "git -c uploadpack.allowAnySHA1InWant=true upload-pack"`; that setting applies only to the local process.
  - **The golden commit:** `git hash-object -w --stdin`, then `git mktree` fed by `git ls-tree <tree>` plus the config entry, then `git commit-tree <tree> -m golden`. Set the environment `GIT_AUTHOR_NAME=trommel-golden`, `GIT_AUTHOR_EMAIL=golden@trommel.invalid` and `GIT_AUTHOR_DATE=2026-11-21T00:00:00Z`, and the same three for the committer.
- [x] **Step 4: Run them and watch them pass;** mutate (skip the tree check) and restore.
- [x] **Step 5: Commit.** Message: `feat(tools/golden): fetch a pinned tree and add the golden config`.

---

### Task 4: Building the map, sampling it and summarizing it

**Files:**
- Create: `tools/golden/src/build.ts`, `tools/golden/src/sample.ts`, `tools/golden/src/summary.ts`
- Test: `tools/golden/test/build.test.ts`, `sample.test.ts`, `summary.test.ts`

**Interfaces:**
- Consumes: `run` from `@trommel/cli/src/cli.ts`; `TrommelMap`, `canonicalJson`, `canonicalJsonPretty`, `decodeSmap`, `isLexed`, `mapGraph`, `reverseReach`, `STATIC`, `DYNAMIC` and `DECLARED` from `@trommel/core`; `Golden` (Task 3).
- Produces:
  - `buildGolden(repoDir: string, commit: string, scratch: string): Promise<Built>`, with `interface Built { readonly map: TrommelMap; readonly json: string; readonly smap: Uint8Array }`. `json` is the CLI's stdout without its final newline;
  - `type SampledEdge = readonly [from: string, to: string, provenance: number]` and `sampleEdges(map: TrommelMap, size: number): SampledEdge[]`;
  - `interface Summary`, exactly: `repo`, `commit`, `tree`, `goldenTree`, `engine`, `config`, `map: { jsonSha256, smapLength, smapSha256 }`, `counts: { files, lexed, tests, nodes: Record<kind, number>, edges: { static, dynamic, declared }, uncertainFiles, testsReachingUncertain }`, `testsSha256`, `uncertain` (the map's table), `causes: Record<string, number>`, `patterns: Patterns` (Task 8), `sample: SampledEdge[]` and `check: CheckTotals`;
  - `interface CheckTotals { files; unparsed; sites; resolutions; disagreements; accepted; open }`, all numbers;
  - `summarize(input: { pin: Pin; golden: Golden; built: Built; patterns: Patterns; totals: CheckTotals }): Summary`;
  - `causeClass(reason: string): string`, `renderSummary(s: Summary): string` (`canonicalJsonPretty`) and `diffSummaries(committed: Summary, current: Summary): string[]`.
- Until Task 8 lands, `Patterns` is declared in `summary.ts` with Task 8's five fields (`unlexedImports`, `fileLinks`, `createRequire`, `globBars`, `shadowedWorkspaces`), and Task 8 moves it to `patterns.ts`.

- [x] **Step 1: Write the failing tests**
  - **build:** on a fixture repository with a golden commit, `createHash('sha256').update(built.json)` equals the hash of `canonicalJson(built.map)`, and `decodeSmap(built.smap).map` deep-equals `built.map`.
  - **sample:** the same map gives the same sample; `size` caps it; every stratum (`<kind of from>><kind of to>`, such as `f>r`) appears when `size` is at least the number of strata. Add a seeded property test over random edge sets: removing an edge that is not sampled, from a stratum with more edges than it had sampled, leaves the sample unchanged.
  - **summary:** on a hand-built map, check node counts by key prefix, edge counts by provenance bit, `testsReachingUncertain` (tests whose forward closure holds a `u:` node), and `testsSha256` (the SHA-256 of the sorted tests joined by `\n`).
  - **causeClass:**

    ```ts
    expect(causeClass('line 12: hono is unresolved (not found)')).toBe('<name> is unresolved (not found)');
    expect(causeClass('line 3: lexer jsx-syntax')).toBe('lexer jsx-syntax');
    expect(causeClass('line 1: mitata is not in pnpm-lock.yaml')).toBe('<name> is not in pnpm-lock.yaml');
    expect(causeClass('line 4: a require import with a non-literal specifier is unresolved (non-literal)')).toBe('a require import with a non-literal specifier is unresolved (non-literal)');
    ```

  - **diffSummaries:** one changed node count and one added uncertain file give exactly `['counts.nodes.f: 607 → 610', '+ uncertain src/x.ts: line 3: lexer jsx-syntax']`, and equal summaries give `[]`.
- [x] **Step 2: Run them and watch them fail.** Run: `npm test -- tools/golden/test/build.test.ts tools/golden/test/sample.test.ts tools/golden/test/summary.test.ts`. Expected: FAIL, the functions not defined.
- [x] **Step 3: Implement.**
  - The sample ranks each edge by the SHA-256 of `` `${from}\0${to}` ``, then takes the lowest-ranked remaining edge from each stratum in turn, in sorted stratum order, until `size`. It returns the edges sorted by `from`, then `to`.
  - `causeClass` drops the `line N: ` prefix and replaces a leading specifier before ` is ` with `<name>`, unless the reason starts with `a `.
  - The default size is 100.
- [x] **Step 4: Run them and watch them pass;** mutate (rank by key instead of hash) and restore.
- [x] **Step 5: Commit.** Message: `feat(tools/golden): build, sample and summarize a golden map`.

---

### Task 5: The oracle's import sites, from TypeScript's parser

**Files:**
- Create: `tools/golden/src/oracle/sites.ts`
- Test: `tools/golden/test/sites.test.ts`

**Interfaces:**
- Consumes: `ImportKind` (a type) from `@trommel/core`, and `typescript`.
- Produces:
  - `interface Site { readonly kind: ImportKind; readonly specifier: string | null; readonly line: number; readonly patterns?: readonly string[] | null; readonly viaCreateRequire?: true; readonly runtime: true }`;
  - `interface SiteScan { readonly sites: readonly Site[]; readonly parseErrors: number }`;
  - `importSites(path: string, text: string): SiteScan`;
  - the call lists `VITEST_MOCK = ['mock', 'doMock', 'unmock', 'doUnmock', 'importMock']`, `VITEST_ACTUAL = ['importActual']`, `JEST_MOCK = ['mock', 'doMock', 'unmock', 'deepUnmock', 'dontMock', 'setMock', 'requireMock', 'createMockFromModule', 'genMockFromModule']` and `JEST_ACTUAL = ['requireActual']`, from the Vitest and Jest API documentation, not from the lexer.

- [x] **Step 1: Write the failing tests**, with `const kinds = (src: string, path = 'a.ts') => importSites(path, src).sites.map((s) => [s.kind, s.specifier]);`

```ts
it('reads the twelve kinds', () => {
  expect(kinds(["import a from './a'", "import './side'", "export * from './re'", "import x = require('./eq')", "require('./r')", "require.resolve('./rr')", "await import('./dyn')", "import.meta.resolve('./mr')", "import.meta.glob('./g/*.ts')", "new URL('./u.json', import.meta.url)", "vi.mock('./m')", "vi.importActual('./act')"].join(';\n'))).toEqual([
    ['static', './a'], ['side-effect', './side'], ['reexport', './re'], ['import-equals', './eq'], ['require', './r'], ['require-resolve', './rr'],
    ['dynamic', './dyn'], ['meta-resolve', './mr'], ['glob', null], ['url', './u.json'], ['mock', './m'], ['actual', './act']]);
});
it('skips what never runs', () => {
  expect(kinds("import type { A } from './t';\nexport type { B } from './t2';\ntype Q = typeof import('./t4');\ndeclare module '../..' { interface X {} }\n// require('./c')\nconst s = \"require('./s')\";")).toEqual([]);
});
it('keeps an import whose names are all inline types', () => expect(kinds("import { type A } from './inline';")).toEqual([['static', './inline']]));
it('reads non-literal and template specifiers', () => {
  expect(kinds('require(name);\nimport(`./${x}`);\nrequire(`./nt`);')).toEqual([['require', null], ['dynamic', null], ['require', './nt']]);
});
it('reads createRequire under any name', () => {
  expect(importSites('a.mjs', "const load = createRequire(import.meta.url);\nload('./x');\ncreateRequire(u).resolve('y');").sites).toEqual([
    expect.objectContaining({ kind: 'require', specifier: './x', viaCreateRequire: true }), expect.objectContaining({ kind: 'require-resolve', specifier: 'y', viaCreateRequire: true })]);
});
it('reads both runners documented calls', () => {
  expect(kinds("jest.dontMock('./d'); jest.deepUnmock('./du'); jest.requireActual('./ra'); vi.doUnmock('./vu'); other.mock('./no');")).toEqual([['mock', './d'], ['mock', './du'], ['actual', './ra'], ['mock', './vu']]);
});
it('counts parse errors (Flow)', () => expect(importSites('f.js', 'function f(x: ?string) {}').parseErrors).toBeGreaterThan(0));
it('parses JSX elements with type arguments', () => {
  expect(importSites('c.tsx', "import X from './x';\nconst e = <RadioSelection<StrokeWidthKey> group=\"s\" />;").parseErrors).toBe(0);
});
it('reads a one-line minified bundle', () => {
  expect(kinds('var a=require("fs"),b=require("path");function c(){return require("./d")}', 'r.cjs')).toEqual([['require', 'fs'], ['require', 'path'], ['require', './d']]);
});
```

- [x] **Step 2: Run them and watch them fail.** Run: `npm test -- tools/golden/test/sites.test.ts`. Expected: FAIL, `importSites` not defined.
- [x] **Step 3: Implement `importSites`** with `ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKindOf(path))` and one recursive walk.
  - **What it skips:** `ImportDeclaration` and `ExportDeclaration` with `isTypeOnly`, `ImportEqualsDeclaration` with `isTypeOnly`, a `ModuleDeclaration` whose name is a string literal (the whole block), and every type node (`ts.isTypeNode` stops the walk).
  - **Literals:** a `StringLiteral` or `NoSubstitutionTemplateLiteral` is a literal specifier, and anything else is `null`.
  - **Parse errors:** `parseErrors` is `(sf as unknown as { parseDiagnostics: readonly unknown[] }).parseDiagnostics.length`.
  - **`createRequire`:** a binding `const X = createRequire(…)`, under any receiver, makes calls `X(…)` and `X.resolve(…)` sites. So does a call chained straight on `createRequire(…)`.
- [x] **Step 4: Run them and watch them pass;** mutate (do not skip `declare module`) and restore.
- [x] **Step 5: Commit.** Message: `feat(tools/golden): import sites from TypeScript's parser`.

---

### Task 6: The oracle's host, workspace members and resolutions

**Files:**
- Create: `tools/golden/src/oracle/host.ts`, `workspaces.ts`, `resolve.ts`
- Test: `tools/golden/test/host.test.ts`, `workspaces.test.ts`, `resolve.test.ts` (over `MemoryVfs` from `@trommel/core`)

**Interfaces:**
- Consumes: `Vfs` and `MemoryVfs` from `@trommel/core`; `Site` (Task 5).
- Produces:
  - `workspaceMembers(tree: Vfs): Map<string, string>`, from package name to member directory, sorted by name;
  - `ROOT = '/golden'`;
  - `class TreeHost implements ts.ModuleResolutionHost, ts.ParseConfigHost`, constructed as `new TreeHost(tree: Vfs, members: ReadonlyMap<string, string>)`, with `toRepoPath(abs: string): string | null`;
  - `nearestTsconfig(tree: Vfs, file: string): string | null`;
  - `parseTsconfig(host: TreeHost, path: string): { options: ts.CompilerOptions; files: string[] }`, where `files` is the config and its `extends` chain as repository paths;
  - `type Mode = 'bundler' | 'node16' | 'node10'`;
  - `interface Landing { readonly mode: Mode | 'url' | 'glob'; readonly paths: boolean; readonly file: string }`;
  - `class Resolutions`, constructed as `new Resolutions(host: TreeHost, tree: Vfs)`, with `land(importer: string, site: Site): Landing[]` and `configsOf(file: string): string[]`, which gives the nearest `package.json`, the nearest `tsconfig.json` and that config's `extends` chain.

- [x] **Step 1: Write the failing tests**
  - **workspaces:**
    - `{"workspaces":["packages/*"]}` with `packages/a/package.json` named `@x/a` gives `Map { '@x/a' => 'packages/a' }`;
    - `{"workspaces":{"packages":["libs/**"]}}` works the same way;
    - a `pnpm-workspace.yaml` of `packages:\n  - 'packages/*'\n  - '!packages/skip'` leaves out `packages/skip`;
    - a matched directory with no `package.json` is left out.
  - **host:**
    - `/golden/node_modules/@x/a` exists, and `realpath` gives `/golden/packages/a`;
    - `toRepoPath` gives repository paths for real and linked files, and `null` outside `ROOT`;
    - no returned path contains `\`.
  - **tsconfig:** `tsconfig.json` with `"extends": "./base.json"` gives `files: ['tsconfig.json', 'base.json']`, and the base's `paths` reach `options`; a `baseUrl` raises no deprecation error.
  - **resolve,** where `files(landings)` lists the landed files and `runs(landings)` the six mode-and-paths pairs:
    - `./b` from `src/a.ts` lands on `src/b.ts` in all six runs;
    - `./x.js`, with only `src/x.ts` present, lands on `src/x.ts`;
    - `./h`, with both `h.d.ts` and `h.js` present, lands on `h.js` and never on the `.d.ts`;
    - `@/c`, under paths `{"@/*":["src/*"]}`, lands on `src/c.ts` only in the three with-paths runs;
    - `@x/a`, whose `exports` point at `./src/index.ts`, lands on `packages/a/src/index.ts`; with `exports` pointing at an absent `./dist/index.js` it lands nowhere;
    - an extensionless `./e`, imported from a `"type": "module"` package, has no `node16` landing but has a `bundler` one;
    - `new URL('./data/', import.meta.url)` lands on every file below `data/`, and `import.meta.glob('./g/*.ts')` lands on each match;
    - `fs` and `node:fs` land nowhere.
- [x] **Step 2: Run them and watch them fail.** Run: `npm test -- tools/golden/test/host.test.ts tools/golden/test/workspaces.test.ts tools/golden/test/resolve.test.ts`. Expected: FAIL, the modules not found.
- [x] **Step 3: Implement**
  - **Each run's options:** `{ ...parsed, moduleResolution, module, ignoreDeprecations: '6.0', allowJs: true, resolveJsonModule: true, noDtsResolution: true }`, without `paths` and `baseUrl` in the runs without paths. `noDtsResolution` is an internal TypeScript option that the `h.d.ts` test pins.
  - **Modules by mode:** `bundler` uses `ESNext`, `node16` uses `Node16`, and `node10` uses `CommonJS`.
  - **The `node16` resolution mode:** `ESNext` for `dynamic` and `meta-resolve` sites; `CommonJS` for `require`, `require-resolve` and `import-equals`; and the file's implied format (`ts.getImpliedNodeFormatForFile`) for the rest.
  - **What lands:** a landing under `node_modules/` that `realpath` does not map into a member is dropped, and so is a `.d.ts`.
  - **Globs** match with `path.posix.matchesGlob`, after joining the pattern with the importer's directory and removing `./`.
  - **Workspace members** come from the check's own small reader of the `packages:` list, never from `parsePnpmWorkspace` or `Resolver.workspaces()`.
- [x] **Step 4: Run them and watch them pass;** mutate (leave `noDtsResolution` out) and restore.
- [x] **Step 5: Commit.** Message: `feat(tools/golden): a TypeScript host and resolutions over a snapshot`.

---

### Task 7: The checks and the accepted list

**Files:**
- Create: `tools/golden/src/check.ts`, `tools/golden/src/accepted.ts`
- Test: `tools/golden/test/check.test.ts`, `accepted.test.ts`

**Interfaces:**
- Consumes: `TrommelMap` and `LexResult` from `@trommel/core`; `Site` and `SiteScan` (Task 5); `Landing` (Task 6).
- Produces:
  - `type CheckName = 'imports' | 'resolution' | 'configs' | 'packages' | 'tests'`;
  - `interface Disagreement { readonly check: CheckName; readonly file: string; readonly line: number; readonly specifier: string | null; readonly mode?: string; readonly expected?: string; readonly detail: string }`, where `mode` reads like `node16`, or `node16 without paths`;
  - `evidenceOf(map: TrommelMap, file: string): Set<string>`, the repository paths reachable from `f:<file>` by a direct edge or through `r:` and `c:` nodes only;
  - `checkImports(file: string, scan: SiteScan, lexed: LexResult): Disagreement[]`;
  - `checkResolution(file: string, scan: SiteScan, landings: readonly (readonly Landing[])[], evidence: ReadonlySet<string>): Disagreement[]`;
  - `checkConfigs(file: string, configs: readonly string[], evidence: ReadonlySet<string>): Disagreement[]`;
  - `checkPackages(file: string, scan: SiteScan, landings: readonly (readonly Landing[])[], map: TrommelMap): Disagreement[]`;
  - `checkTests(matched: readonly string[], map: TrommelMap): Disagreement[]`;
  - `pickFiles(paths: readonly string[]): string[]`: every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` path except `.d.ts`, `.d.mts` and `.d.cts`, by extension and never through `isLexed` (§7.2). A picked file the builder skipped has no `c:` hub, so `checkConfigs` reports it;
  - in `accepted.ts`, `type AcceptClass = 'not-runtime' | 'builtin' | 'oracle-error' | 'open'`, `interface Accepted { check: CheckName; file: string; specifier: string | null; mode?: string; class: AcceptClass; reason: string }`, `parseAccepted(text: string): Accepted[]`, and `applyAccepted(found: readonly Disagreement[], accepted: readonly Accepted[]): { unaccepted: Disagreement[]; accepted: number; open: Accepted[]; stale: Accepted[] }`.

- [x] **Step 1: Write the failing tests**
  - **checkImports:**
    - a site that no lexer record has gives detail `'missing'`;
    - a runtime site whose record is `typeOnly` gives `'type-only'`;
    - a non-literal site with no `null` record gives `'non-literal'`;
    - a glob site matches a record with the same sorted patterns;
    - nothing is reported when `lexed.uncertain` is true or `parseErrors > 0`.
  - **evidenceOf:** the edges `f:a→r:x→f:x`, `f:a→c:src→f:tsconfig.json`, `f:a→f:b` and `f:a→f:c→f:d` give `{'x', 'tsconfig.json', 'b', 'c'}`, without `d`.
  - **checkResolution:** a landing outside the evidence gives one disagreement per run, with `mode` and `expected`. An importer with a `u:` node is skipped.
  - **checkConfigs:** a missing `extends` file is reported.
  - **checkPackages:**
    - bare `lodash` with no landing and no `p:` edge is reported;
    - an edge to `p:npm:node_modules/lodash` clears it;
    - `fs` is never reported (`isBuiltin` from `node:module`).
  - **checkTests:** a matched file missing from `map.tests` is reported.
  - **pickFiles:** `['a.mts', 'b.d.ts', 'c.d.mts', 'd.json', 'e.cjs']` gives `['a.mts', 'e.cjs']`.
  - **accepted:**
    - `parseAccepted` refuses an unknown class, an empty reason, `builtin` outside `imports`, and `not-runtime` outside `resolution`;
    - `applyAccepted` matches by `check`, `file`, `specifier` and `mode`;
    - an entry that matches nothing is `stale`;
    - `open` entries are listed and are never failures;
    - a `builtin` entry whose specifier is not a builtin accepts nothing.
- [x] **Step 2: Run them and watch them fail.** Run: `npm test -- tools/golden/test/check.test.ts tools/golden/test/accepted.test.ts`. Expected: FAIL, the modules not found.
- [x] **Step 3: Implement** the functions as specified. A check never reads a file that Trommel marks uncertain (`'u:' + file` in `map.uncertain`).
- [x] **Step 4: Run them and watch them pass;** mutate (let `evidenceOf` cross an `f:` node) and restore.
- [x] **Step 5: Commit.** Message: `feat(tools/golden): containment checks and the accepted list`.

---

### Task 8: The known-gap patterns

**Files:**
- Create: `tools/golden/src/patterns.ts` (moves `Patterns` out of `summary.ts`)
- Test: `tools/golden/test/patterns.test.ts`

**Interfaces:**
- Consumes: `Site` (Task 5), `workspaceMembers` (Task 6) and `TrommelMap`.
- Produces: `interface Patterns { readonly unlexedImports: number; readonly fileLinks: number; readonly createRequire: number; readonly globBars: number; readonly shadowedWorkspaces: number }`, and `knownGapPatterns(sites: ReadonlyMap<string, SiteScan>, tree: Vfs, members: ReadonlyMap<string, string>, map: TrommelMap): Patterns`.

- [x] **Step 1: Write the failing tests.** Each count is checked on a small input:
  - `unlexedImports` counts import sites whose specifier ends in `.vue`, `.svelte`, `.astro`, `.mdx`, `.css`, `.scss`, `.sass`, `.less` or `.styl`, but not URL or glob sites;
  - `createRequire` counts sites with `viaCreateRequire`;
  - `globBars` counts glob sites with a pattern containing `|`;
  - `fileLinks` counts `file:` values in any `package.json`'s dependency fields whose target is not a member directory;
  - `shadowedWorkspaces` counts members whose name is also a `p:pnpm:`, `p:yarn:` or `p:npm:` entry that is not a `link:`.
- [x] **Step 2: Run them and watch them fail.** Run: `npm test -- tools/golden/test/patterns.test.ts`. Expected: FAIL, `knownGapPatterns` not defined.
- [x] **Step 3: Implement `knownGapPatterns`** as specified, and move `Patterns` out of `summary.ts`.
- [x] **Step 4: Run them and watch them pass;** mutate (count URL sites) and restore.
- [x] **Step 5: Commit.** Message: `feat(tools/golden): count the review's known-gap patterns`.

---

### Task 9: The `fetch`, `update` and `check` commands

**Files:**
- Create: `tools/golden/src/main.ts`
- Test: `tools/golden/test/main.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: `main(argv: readonly string[], io: { cwd: string; stdout(text: string): void; stderr(text: string): void }): Promise<number>`, with the commands:
  - `fetch [--from <dir>] [--cache <dir>] [--only <name>] [--root <dir>]`;
  - `update [--cache <dir>] [--only <name>] [--root <dir>]`;
  - `check [--cache <dir>] [--only <name>] [--root <dir>]`.

  `--root` defaults to the directory above `src/` (`join(import.meta.dirname, '..')`), and `--cache` to `.trommel/golden` under the repository root (`git rev-parse --show-toplevel` from the root). Exit 0 when clean; 1 on drift, an unaccepted disagreement or a stale entry; 2 on a usage or setup error, such as a missing or unverified tree, or a config the CLI rejects. `update` writes `summary.json` and exits 1 if anything is unaccepted or stale. It never writes `accepted.json`.

- [x] **Step 1: Write the failing tests** on a temporary root with one pin, a fixture repository and an empty `accepted.json`:
  - `fetch --from` exits 0;
  - `update` writes a `summary.json` equal to `renderSummary(...)` of a fresh build;
  - `check` then exits 0;
  - editing one count in `summary.json` makes `check` exit 1, and stdout contains that `diffSummaries` line;
  - adding a stale entry gives 1 and `stale`;
  - deleting the cache gives 2 and `run fetch first`;
  - an invalid `trommel.config.json` makes `update` exit 2, naming the file, with no summary written.
- [x] **Step 2: Run them and watch them fail.** Run: `npm test -- tools/golden/test/main.test.ts`. Expected: FAIL, `main` not defined.
- [x] **Step 3: Implement** with `node:util` `parseArgs`, in the style of `tools/corpus/src/main.ts`. For each pin: verify the tree, make the golden commit, `buildGolden`, then take `pickFiles` of the tree, scan each picked file, and lex it with `lexImportsFromBytes`. Run the five checks, `applyAccepted` and `knownGapPatterns`, then `summarize`. Print `open` entries in every run.
- [x] **Step 4: Run them and watch them pass;** mutate (skip the stale test) and restore.
- [x] **Step 5: Commit.** Message: `feat(tools/golden): fetch, update and check`.

---

### Task 10: Six golden configs, first summaries and triage

**Files:**
- Create: `tools/golden/repos/<owner>__<name>/trommel.config.json`, `summary.json` and `accepted.json`, for the six repositories

- [x] **Step 1: Write each golden config** from the runner config at the pinned commit, read with `git -C ~/Projects/trommel-clones/<dir> show <commit>:<file>`. Name the runner, its include and exclude patterns as `projects`, and any setup file `DEFAULT_GLOBAL` misses, under `inputs.global`. For prettier's environment-dependent `jest.config.js`, take the variant a plain local run gets. Keep a reason for every setting, for Task 11. Check each config with the CLI's `parseConfig`.
- [x] **Step 2: Fetch.** Run: `node tools/golden/src/main.ts fetch --from ~/Projects/trommel-clones`. Expected: six verified trees under `.trommel/golden/`.
- [x] **Step 3: Update.** Run: `node tools/golden/src/main.ts update > <scratchpad>/golden-update.txt`. Expected: six `summary.json` files and a disagreement report.
- [x] **Step 4: Triage every disagreement in the report:**
  - **a missed runtime import, a wrong target or a missing config edge:** stop. Write it up, and fix it on its own branch with its own test and DECISIONS entry. Its pull request merges before `m1/golden-graphs`, which rebases onto it (§7.3);
  - **a fix that needs a design of its own:** an `open` entry naming the planned fix, also listed in HANDOFF §8;
  - **a resolution only the type checker makes:** `not-runtime`;
  - **a builtin:** find out why the lexer missed it. If the lexer lost its place, it is a bug and gets fixed; otherwise it is `builtin`, with the reason;
  - **TypeScript is wrong:** `oracle-error`, naming the evidence.
- [x] **Step 5: Check.** Run `update` again, then `node tools/golden/src/main.ts check`. Expected: exit 0, with any `open` entries printed.
- [x] **Step 6: Commit** the configs, summaries and accepted lists. Message: `feat(tools/golden): the six golden configs and their first summaries`.

---

### Task 11: The six reviews (first pass)

**Files:**
- Create: `tools/golden/repos/<owner>__<name>/REVIEW.md`, for the six repositories

- [x] **Step 1: Write each REVIEW.md** under the headings of §10, in this order: Config, Runner aliases, Governing tsconfig, Sampled edges, Uncertain causes, Known-gap patterns, Precision costs for M4, Findings.
  - **Sampled edges:** a table with the edge, a verdict (right or wrong) and the reason, each judged by reading the source with `git -C .trommel/golden/<dir> show <golden commit>:<path>`.
  - **Runner aliases:** every alias and module mapper in the runner config, with the static resolution of each. A mismatch is unsafe, and goes to §8.1's runner-alias fix as an `open` finding.
  - **Uncertain causes:** each class with its count, the tests it forces, and whether it is safe.
  - **Known-gap patterns:** each count, with where it falls.
  - **Findings:** each with its fix and status.
- [x] **Step 2: Commit each repository's review on its own,** so that each can be read and rejected apart. Message: `docs(tools/golden): first review of <name>`.

---

### Task 12: The CI workflow

**Files:**
- Create: `.github/workflows/golden.yml`

- [x] **Step 1: Write the workflow.** Copy `ci.yml`'s `on`, `permissions` and `concurrency` (with group `golden-…`).
  - **Two jobs:** `golden (ubuntu)`, `runs-on: ubuntu-latest` on Node 26, and `golden (windows)`, `runs-on: windows-latest` on Node 22.
  - **Steps:** `actions/checkout@v7`; `actions/setup-node@v7` with `cache: npm`; `npm ci`; then `actions/cache@v6` with `path: .trommel/golden` and `key: golden-trees-${{ runner.os }}-${{ hashFiles('tools/golden/repos.json') }}`; `node tools/golden/src/main.ts fetch`; `node tools/golden/src/main.ts check`.
- [x] **Step 2: Verify the same commands locally** from an empty cache: `fetch --from ~/Projects/trommel-clones`, then `check`. Expected: exit 0. The workflow itself first runs on the pull request, after Ojas approves the push.
- [x] **Step 3: Commit.** Message: `ci: check the golden graphs on Ubuntu and Windows`.

---

### Task 13: T6 on the golden repositories

> **Done on 2026-12-11 (DECISIONS 58)** by its own plan, [2026-12-11-t6-golden-graphs.md](2026-12-11-t6-golden-graphs.md), which refreshed this task against `main` at `35f3633`.

**Files:**
- Create: `bench/golden-graph.ts` and `bench/results/<date>-golden-graph-win32.json`
- Modify: `bench/TARGETS.md` (a dated note), `bench/README.md`

**Interfaces:**
- Consumes: `fetchPin`, `goldenCommit` and the pins.
- Produces: `node bench/golden-graph.ts [--cache <dir>] [--runs 5]`, which prints canonical JSON of the shape `{ <name>: { files, coldMs, incrementalMs, planMs, runs } }`, each a median.

- [x] **Step 1: Write the script.**
  - **The edit:** in the cache repository only, never a clone, make a commit on top of the golden commit that appends `\n// trommel-golden edit\n` to the lexed file with the most dependents, found with `reverseReach` on the golden map.
  - **Cold:** the wall time of a fresh `node packages/cli/src/main.ts graph --rev <golden> --out <tmp>` process.
  - **Incremental:** the same at the edit commit, which is a full rebuild while extraction is not cached.
  - **Plan:** the wall time of `plan --mode shadow --static --map <pin map dir> --head <edit>`.
- [x] **Step 2: Run it.** Run: `node bench/golden-graph.ts > bench/results/<date>-golden-graph-win32.json`. Expected: prettier's `coldMs` and `incrementalMs` are under 30,000 and 3,000.
- [x] **Step 3: Record it.** Add the dated note of §11 to `bench/TARGETS.md` before the numbers, and a row to `bench/README.md`. Commit. Message: `feat(bench): T6 on the golden-graph repositories`.

---

### Task 14: Documents

**Files:**
- Modify: `DECISIONS.md`, `HANDOFF.md`, `docs/roadmap.md`, `docs/architecture.md`, `CONTRIBUTING.md`, and the spec's status line

- [x] **Step 1: Write the DECISIONS entry.** Fetch `origin/main` first and take the next free number.
  - **Context:** M1's exit criterion and the first look.
  - **Decision:** the bar of §2; item 17 answered, with phantom dependencies fixed coarse and sound; the review's known gaps all fixed in M1; approach A; the calls marked "my call" in the spec.
  - **Evidence:** the six summaries' totals, the triage counts, and T6.
- [x] **Step 2: Update HANDOFF.**
  - The header's update line.
  - §1: a bullet for this work.
  - §1.1: M6 and L2 are now M1 work.
  - §4: rows for `tools/golden` and `golden.yml`.
  - §8: the golden-graph status and the remaining fix plans: four known gaps, phantom dependencies, and any `open` entries.
  - §9: the T6 row.
  - §10: item 17 answered.
  - §11: `createRequire` gone.
  - §13: the new entries.
  - §3: the expected test count, after `npm test`.
- [x] **Step 3: Update the rest.**
  - The roadmap's progress line.
  - Architecture §7.3: what is committed and how CI enforces it.
  - CONTRIBUTING.md: a pull request that changes the engine runs `fetch --from`, `update` and `check`, and explains every summary diff in its description.
  - The spec's status line gains "built on `m1/golden-graphs`", with any amendment the build made.
- [x] **Step 4: Verify.** Run `npm test`, `npm run lint`, `npm run typecheck` and `npm run check:deps`. Expected: all clean. No engine change is in this branch, so no golden hash moves.
- [x] **Step 5: Commit, then ask Ojas before pushing and opening the pull request.** Message: `docs: record the golden graphs (DECISIONS <n>)`.
