# Golden graphs: design

- **Written:** 2026-11-21, at `main` = `5729134` (the lockfile corpus check merged; engine `trommel-static-4`).
- **Status:** approved by Ojas on 2026-11-21. The plan is [docs/superpowers/plans/2026-11-21-golden-graphs.md](../plans/2026-11-21-golden-graphs.md). Decided with Ojas on 2026-11-20 and 2026-11-21: the bar of §2, phantom dependencies blocking M1 with the coarse fix of §8.2, approach A of §4, and fixing every known unsafe gap of the foundation review in M1 (§8.1). Built on `m1/golden-graphs` through the plan's Task 10 (DECISIONS 43): `tools/golden`, and the six configs, summaries and accepted lists. The first pass of each REVIEW.md (§10) is a pull request of its own, `m1/golden-reviews`, as §12 allows. Built later: `golden.yml` (§9, plan Task 12, [#38](https://github.com/trommelci/trommel/pull/38)), and in DECISIONS 51–57 items 4 (`g:glob:<digest>`, bumping the engine to `trommel-static-5`) and 6 (`require` as a value) of HANDOFF §8 alongside five triage fixes. The rest of §8 merged together on `fix/handoff8-combined` (2026-12-11, DECISIONS 44–50, the engine `trommel-static-6`); the fix for a shadowed workspace package (§8.1, DECISIONS 46) closed prettier's one `open` entry, so no repository has one. T6 (§11, plan Task 13) was measured on 2026-12-11 (DECISIONS 58), from a short design that refreshes §11: [2026-12-11-t6-golden-graphs-design.md](2026-12-11-t6-golden-graphs-design.md). The final sign-off of §12 is DECISIONS 62 (2026-12-12): each REVIEW.md is a final pass, the plan's deferred notes are triaged, and the plan is closed, so §10's criterion is met: that pull request merged as [#49](https://github.com/trommelci/trommel/pull/49) on 2026-12-12. The build amended this design in six places:
  - **§7.2, landings under `node_modules`.** A repository file that TypeScript lands on is checked even under `node_modules`: only committed files exist in the host, so such a landing is a committed file like any other. Only paths outside the tree are dropped.
  - **§7.2, globs.** An `import.meta.glob` match under `node_modules` below the pattern's literal base is not a landing, as Vite skips it by default. The matcher is the check's own and matches letter case exactly on every OS.
  - **§7.2, workspace members.** The root is also a member when any workspace, the root included, declares the root's name with `workspace:`, as Yarn Berry links it. Task 10 found this on es-toolkit (its class A).
  - **§7.2, check 5.** Every project of a golden config names `include` and `exclude`, or the run is a setup error (exit 2), so that check 5 never relies on a default it did not read.
  - **§6, accepted.json.** An entry may also name the file TypeScript reached (`expected`) and, for an imports finding with no specifier, its `line`. The summary's `accepted` and `open` count findings, not entries, so an entry that absorbs a new finding changes the summary.
  - **§6, known-gap patterns.** `shadowedWorkspaces` also counts the root package's own name, which Trommel's resolver claims as a workspace at the root whether or not an install links it (M6 probe 6). Since DECISIONS 46 a counted name is no gap: every bare import of a workspace or root name also has the edge of the lockfile's lookup, so the count says where a review looks.
- **Scope:** M1's exit criterion "Golden graphs for 6 repos reviewed" ([roadmap](../../roadmap.md) §1, [HANDOFF.md](../../../HANDOFF.md) §8), and T6 measured on the golden-graph repositories, as [bench/TARGETS.md](../../../bench/TARGETS.md) says it is.
- **Decided already, and not reopened here:** [architecture.md](../../architecture.md) §7.3 and §7.5 item 2: pinned commits of six repositories chosen by the corpus criteria, statistics and sampled edges committed, diffs reviewed like snapshots. The six clones, approved on 2026-11-20 (HANDOFF §12). A corpus repository is read through git only: its dependencies are never installed and its code never runs.
- **Evidence:** §5, gathered on 2026-11-20 and 2026-11-21 with `main`'s CLI on the six clones, and a throwaway comparison of Trommel's lexer with TypeScript's import scanner.

## 1. Intent

Trommel's static graph has been checked on fixtures, on generated repositories and on this repository. Golden graphs check it on six real repositories that nobody wrote as test cases. Each is pinned at a commit, given the config a careful user would write, checked import by import against TypeScript, reviewed, and pinned. From then on, an engine change that alters one shows a diff that is reviewed like a snapshot.

**Why now.** It is one of M1's two open exit criteria, and T6, the other, is measured on the same repositories. The first look (§5) shows what the review will be about: on four of the six, most or all tests reach an uncertain file.

**Success.** M1 can say that on six real repositories the graph has no known error that could skip a test that should run, and CI keeps that true. Everything else that is wrong only makes more tests run. It is counted and handed to M4's replay.

## 2. Goals, non-goals, anti-goals

**The bar (Ojas, 2026-11-20).** An error is **unsafe** when it could skip a test that should run. In what the engine claims to model, that is:
- a runtime import that the lexer misses without marking the file uncertain, or reads as type-only when it is not;
- an import resolved to the wrong file: Node, Vite, Jest or TypeScript would load a repository file that the graph does not link to the importer;
- a missing edge to a config, a workspace package or a lockfile entry that an import goes through;
- a phantom dependency: an installed package that loads a name it does not declare (Ojas, 2026-11-20, which answers HANDOFF §10 item 17).

Every unsafe finding is fixed before M1 closes. So is every known unsafe gap that the foundation review recorded (its M6 and L2), whether or not the six exercise it (Ojas, 2026-11-21). Every other error is a **precision cost**: it makes more tests run, so it is counted, explained and recorded for M4.

**Not blocking M1** (Ojas, 2026-11-20):
- what static analysis cannot see by design, such as fixtures read through `fs`. Every would-skip is labelled unproven, and M2's records close this;
- the two hoisting cases that the lockfile soundness property tolerates (HANDOFF §11). Rulings R9 to R11 themselves still await Ojas's confirmation (item 16).

**Goals.**
1. Six pinned repositories, each with a golden config and a committed summary of its map.
2. A check of every import against TypeScript 6.0.3's parser and module resolver, over git objects. Every disagreement is fixed, or accepted with a reason in a committed file, under one of the classes of §7.3, none of which is anything a runtime loads.
3. A review of each repository for what the check cannot judge (§10), with every precision cost recorded.
4. CI on every pull request, push to `main` and merge group, on Ubuntu and Windows: each map matches its committed summary byte for byte, and the check finds nothing that is not accepted.
5. Every unsafe finding fixed, with the review's known gaps and phantom dependencies (§8).
6. T6 measured on the six (§11).

**Non-goals.**
- Installing a repository's dependencies, running its code, or any other dynamic truth. That is M2's records.
- Fixing precision costs, such as `exports` that point at `dist/`, JSX elements with type arguments, or the default global inputs (§5). They are recorded for M4.
- Trommel's own repository as a golden graph (architecture §7.3: once its suite is big enough).
- Judging test discovery against the runner itself, which needs the runner to run. The golden config copies the runner's patterns, and the review checks them by hand. ADR-0004's reconciliation with the runner is M3.

**Anti-goals.**
- A golden graph that pins an unsafe error with no open fix.
- A check that shares the engine's lexing or resolution code, so that one bug passes both. It may share the git layer, which P10 and the differential tests against `git diff-tree` cover.
- An accepted disagreement that hides an unsafe one. Acceptance is only for the classes of §7.3.
- A CI job that runs downloaded code, or trusts fetched content without checking it against the pinned ids.
- An engine change that alters a golden graph and lands without that graph's summary changing in the same pull request.

## 3. Constraints

- Zero runtime dependencies in `packages/{core,cli,vitest,jest}` (ADR-0002). The tool is a new workspace, `tools/golden`, like `tools/corpus`. It uses the pinned devDependency `typescript` 6.0.3 (DECISIONS 2) and nothing new, since a new package is a download. Adding the workspace to `package-lock.json` needs no download (`npm install --package-lock-only --offline`).
- Same input, same bytes out: summaries and check results are canonical JSON, and samples are chosen by hash.
- Corpus repositories are read through git only (HANDOFF §12), and the six clones are never written to.
- Node 22.18 is the floor, and `@types/node` is 22.
- Tests come first for the tool's algorithms, property tests are seeded, and each test file is checked by hand mutation (HANDOFF §2).
- CI downloads the six pinned trees from github.com: about 48 MB on a cache miss, 34 MB of it excalidraw's. Ojas approved this with approach A on 2026-11-21.
- A change that moves a golden hash says whether the engine id changes (HANDOFF §1.1 item 2). The golden graphs add six hashes to that rule.

## 4. Approaches

| | Approach | What it gives | What it costs |
|---|---|---|---|
| **A, picked** | **TypeScript checks every import, and CI enforces it.** Committed summaries and reviews; a check of every import against TypeScript's parser and resolver; a CI job that fetches the six pinned trees and fails on any drift or unaccepted disagreement | The only approach whose evidence covers every import, and the golden graphs stay true after M1 | The most tooling, mostly a TypeScript file host over git objects. CI downloads third-party code, about 48 MB on a cache miss |
| B | **The same check, on the local clones only.** A rule says that a pull request changing the engine reruns it | No CI download | A forgotten rerun lands a stale golden graph, and nothing notices |
| C | **A sampled hand review.** About 100 edges per repository, each checked by reading the code | The least tooling | 100 samples miss an error class that hits 1% of imports about a third of the time, too weak for the bar |

**Why A.** The bar is "nothing unsafe", and only a check of every import can support that. CI keeps it true once M1 is closed.

## 5. The six repositories

**Pins** (my call: each clone's HEAD on 2026-11-20). All six use SHA-1 object ids.

| Repository | Commit | Tree | Files | Lexed | Lockfile and layout | Runner |
|---|---|---|---|---|---|---|
| honojs/hono | `75ff8e3ea18485589816881c6278bc9783e56602` | `8b92624c4bf568f56ebf8b4532458432b40f7e6b` | 585 | 458 | pnpm, isolated with pnpm's default hidden hoisting | Vitest |
| excalidraw/excalidraw | `2c3dcc06ec807e81ab9437eceb1a8f7a3c590743` | `879e10749e4dbfb941b24e862f9ba000564ae803` | 1,342 | 722 | classic yarn, hoisted | Vitest |
| vuejs/core | `7de9e41b61b2d890fd4be408068da75cbeb05709` | `9476c4bea6f1f7ab22e9cb00a24dfbef35035fd3` | 704 | 517 | pnpm, isolated with hidden hoisting | Vitest |
| toss/es-toolkit | `24e7a7b8cb8035fae1ea2e7b507aab96698a38b9` | `3e7a06985c00f96611b57d21542c3c791da62baf` | 4,879 | 2,027 | Berry 8, Plug'n'Play | Vitest |
| prettier/prettier | `ed0887e1b7dc9be28195e792c51a4be3f8bc9cd9` | `e7db59ff4307c41a077dd2f46130d96933470d63` | 9,805 | 6,057 | Berry 10, `node-modules` | Jest |
| typescript-eslint/typescript-eslint | `c4bddb15e6c019470db5ac00eed6a0a5bcff7996` | `95d36bfde42f7697becb15916d44426c7267263f` | 7,399 | 2,814 | pnpm, isolated with hidden hoisting | Vitest |

**The first look** (2026-11-20, `main`'s CLI, no config, so the defaults apply). Each map built in 0.35 to 0.93 s and is 0.5 to 7.9 MB of canonical JSON.

| Repository | Nodes | Edges | Uncertain files | Tests that reach one | Main cause |
|---|---|---|---|---|---|
| hono | 2,160 | 4,989 | 72 | 35 of 161 | The package imports itself through `exports` that point at `dist/`, which is not in git |
| excalidraw | 3,384 | 13,036 | 20 | 108 of 154 | JSX elements with type arguments, such as `<RadioSelection<StrokeWidthKey>`, read as a lexer error (57 times) |
| vuejs/core | 1,910 | 8,491 | 44 | 198 of 198 | 90 of them through `vitest.config.ts` → `scripts/aliases.js` |
| es-toolkit | 7,368 | 21,613 | 17 | 0 of 816 | — |
| typescript-eslint | 12,827 | 28,236 | 549 | 313 of 332 | Workspace packages' `exports` point at `dist/` |
| prettier | 13,867 | 78,901 | 512 | 1,515 of 1,515 | 1,511 through the default global input `**/{vite,vitest}.config.*`, which matches the website's uncertain `vite.config.mjs` |

All of these are precision costs: an uncertain file always runs. prettier's comes from a default that a golden config cannot undo, because `rulesOf` merges the default global inputs with the config's. The review records it. A golden config can fix discovery, though: with no config, prettier's Jest tests are found by Vitest's default include.

**The lexer against TypeScript's scanner** (2026-11-21, throwaway). On every lexed file of the six, about 12,600, `ts.preProcessFile` found 40 specifiers that the lexer did not, in files the lexer had not marked uncertain:

| Class | Count | Unsafe? |
|---|---|---|
| `declare module '…'` blocks, which are type-only | 9 | No |
| AMD `define([...])` calls in prettier's format fixtures | 10 | No: no runtime the engine models loads AMD |
| Fixtures of invalid syntax in typescript-eslint | 2 | No |
| The scanner misreading strings or a comment | 15 | No: the scanner is wrong |
| `fs` and `path` in Yarn's bundled release file | 4 | Not by itself, since builtins get no edge, but why the lexer missed them needs a look |

The check of §7 uses TypeScript's parser instead of its scanner, which removes the misreadings and reads `declare module` as what it is.

**Found already (unsafe),** two of the foundation review's M6 findings (HANDOFF §11):
- **Imports of `.vue` files.** vuejs/core imports `./App.vue` in `packages-private/sfc-playground/src/main.ts` and `packages-private/vite-debug/main.ts`. An imported `.vue` file is a plain target: its own imports are not followed, and nothing is flagged.
- **`createRequire` not bound to `require`,** which yields no record. hono's tests `build/declaration-emit.test.ts` and `build/jsx-types.test.ts` call `createRequire(import.meta.url).resolve('typescript/bin/tsc')`, so a bump of TypeScript does not select them. vuejs/core's `scripts/release.js` and three of es-toolkit's Yarn SDK files have the pattern too (a `git grep` count; the check gives the exact one).

## 6. What is committed

```text
tools/golden/
  package.json            @trommel/tool-golden; depends on @trommel/core and @trommel/cli
  README.md               how to fetch, update and check, locally and in CI
  repos.json              the six pins: name, URL, commit, tree, object format
  src/                    the tool
  test/                   its tests, on small fixture repositories, offline
  repos/<owner>__<name>/
    trommel.config.json   the golden config
    summary.json          written by the tool, never by hand
    accepted.json         written by hand: the accepted disagreements
    REVIEW.md             the review (§10)
```

**The golden config** (my call: written the way a careful user would, from the repository's runner config). It names the runner and its include and exclude patterns, as `projects`, and any setup file the default global inputs miss. REVIEW.md gives the reason for each setting. The tool commits it into the golden tree (§7.1), so the map is exactly what `trommel graph` gives for a user who committed that config.

**summary.json** is canonical JSON, pretty-printed with one entry per line so that diffs are readable. It holds:
- the pin: repository, commit, pinned tree, and the golden tree that adds the config;
- the engine id, the config's blob id, the SHA-256 of the map as canonical JSON, and the length and SHA-256 of its SMAP file;
- counts: files, lexed files, tests (and the SHA-256 of their sorted list), nodes by kind, edges by provenance, uncertain files, and tests that reach an uncertain file;
- the map's uncertain table in full: each uncertain file with its reasons;
- causes: the uncertain reasons grouped into classes, with counts;
- known-gap patterns, with counts: imports of `.vue` or `.svelte` files, `file:` dependencies outside the workspace, `createRequire` bound to a name other than `require`, `import.meta.glob` patterns containing `|`, and workspace names that the lockfile also installs as a package. These are the foundation review's M6 and L2 findings (HANDOFF §11), each of which can skip a test. Each is fixed in M1 (§8.1). The counts show where each fix changes a golden graph, and a regression shows in the diff;
- the sample: about 100 edges, chosen by the SHA-256 of `<from>\0<to>` and spread over the kinds of node an edge joins, so that every kind is seen. An edge that survives a change keeps its place in the sample;
- the check's totals: import sites, resolutions compared, disagreements, and how many are accepted.

**accepted.json** lists each accepted disagreement by check, file, specifier and, for a resolution, the TypeScript mode, with its class (§7.3) and a reason.

## 7. The check

### 7.1 Trees and the golden commit

- **Fetching** (`fetch`): for each pin, a fresh repository under `.trommel/golden/` (ignored by git, as `.trommel/` already is), with an empty work tree, so `repoRoot` works as it does in the clones. Then `git fetch --depth 1 --no-tags <source> <commit>`, where the source is the GitHub URL in CI and `--from <dir>`, a directory of local clones, on a developer's machine, with no network. The tool then checks that the commit's tree is the pinned tree. Git has already checked every object against its id.
- **The golden commit:** the pinned tree plus `trommel.config.json` at its root, made with `git hash-object -w`, `git mktree` and `git commit-tree` in the fetched repository, never in a clone, with a fixed author, committer, date and commit encoding, and with none of the caller's `GIT_` variables, so that its id is the same everywhere. A pinned tree that already has a `trommel.config.json` is refused; none of the six has one.
- **The map:** `trommel graph --rev <golden commit>` through the CLI's `run`, as `bench/lockfile-corpus.ts` does: once to stdout for the canonical JSON, and once with `--out` for the SMAP file.

### 7.2 What it compares

Every comparison is a containment: what TypeScript finds must be in the graph, or the importer must be uncertain. What the graph has beyond it is a precision question for the review, never a failure. Files that Trommel marks uncertain are not compared, since they always run.

**Independence (my call).** The check decides for itself what it compares, so a mistake in the builder's choices cannot hide from it:
- **Which files:** every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` file other than a `.d.ts`, chosen by extension, not with `isLexed`. A file the builder skipped shows up as a disagreement.
- **Which workspace members:** read from the root `package.json`'s `workspaces` and from `pnpm-workspace.yaml`'s `packages` list by the check's own code, with its own glob matcher, not through `Resolver.workspaces()`.

1. **Import sites.** TypeScript's parser (`ts.createSourceFile`, by extension) reads each file the check picks. The check takes the runtime import sites of the twelve kinds the lexer records: static imports and re-exports that are not `import type` or `export type`, side-effect imports, `import x = require()`, `require()`, `require.resolve()`, `import()`, `import.meta.resolve()`, `import.meta.glob()`, `new URL(…, import.meta.url)`, and the mock and actual calls of Vitest and Jest. It also takes a `createRequire` result under any name. It skips `declare module` blocks, type positions and comments. The list of call names comes from the runners' documentation, not from the lexer.
   - Each site with a literal specifier must be a lexer record with that specifier, and not type-only.
   - A site with a non-literal specifier must give the file a record with no specifier, which makes it uncertain.
   - A file that TypeScript cannot parse without errors is not compared, and the summary counts it. Prettier's format fixtures include Flow and deliberately broken code.
2. **Resolution.** For each literal site, TypeScript's `resolveModuleName` runs in three modes: `bundler` for Vite and Vitest, `node16` with the file's own module format for Node, and `node10` for Jest's CommonJS resolution. It runs over a host on the golden tree, with the compiler options that TypeScript itself parses from the file's nearest `tsconfig.json`, `extends` chain included. Each mode runs twice (my call): with the config's `paths` and `baseUrl`, which tsx and Vite's tsconfig plugins honour, and without them, as Node and Jest resolve unless configured otherwise. Each repository file a run lands on, other than a `.d.ts` and anything under `node_modules`, must be reachable from the importer's `f:` node by a direct edge or through `r:` and `c:` hubs only, which is the importer's resolution evidence.
   - **Workspace packages.** The host shows each workspace member at `node_modules/<name>` at the root, linked to its directory, as an install would, so a bare import that lands in a member's sources is checked too. External packages are not installed, so TypeScript finds nothing for them. The lockfile soundness property (2,800 generated installs) and DECISIONS 40's corpus check cover those.
   - **URLs and globs.** A `new URL()` site's file, or every file below its directory (DECISIONS 26), and every file an `import.meta.glob` pattern matches must be reachable the same way. The check matches globs with a matcher other than Trommel's, such as Node's `path.matchesGlob`.
   - **Deprecated options.** TypeScript 6 deprecates `baseUrl` and `node10`, and Trommel's resolver still honours `baseUrl`. The check sets `ignoreDeprecations: "6.0"`, so both still apply.
   - The host's root is a fixed virtual path, so the results are the same on every OS.
3. **Configs.** Each file the check picks must reach its nearest `package.json`, its nearest `tsconfig.json` and every file of the `extends` chain that TypeScript read, through its `c:` hub.
4. **Packages.** Each runtime bare import that is not a Node builtin, and that no mode resolved to a repository file, must have an edge from the importer to a `p:` node, or the importer must be uncertain. This is a consistency check of the builder, not an oracle: nothing unresolvable is dropped.
5. **Tests.** Every file the golden config's patterns match is a test of the map. The review compares those patterns with the runner's own config by hand.

### 7.3 Disagreements

A disagreement names its check, file, line, specifier and, for a resolution, the mode and the file TypeScript reached. It is unsafe until it is fixed, unless accepted.json accepts it under one of these classes, none of which is anything a runtime loads:
- **`not-runtime`:** a resolution that only the type checker performs, such as a `rootDirs` merge or a `moduleSuffixes` candidate;
- **`builtin`:** a Node builtin. Trommel gives builtins no edge, so the map is the same either way. It is accepted only once the review has said why the lexer missed it, because a lexer that loses its place without a diagnostic can miss other imports too;
- **`oracle-error`:** TypeScript is wrong, and the reason names the evidence.

A missed runtime import, a wrong target or a missing config edge cannot be accepted. Adding a class is a change to this design. The check also fails on an accepted entry that no longer occurs, so the list cannot go stale.

**Unsafe findings while M1 is open (my call).** `main` never carries a failing golden job. An unsafe disagreement is fixed in its own pull request, merged before the one that would make the check fail. The exception is a fix that needs a design of its own first, such as a runner-alias feature (§8.1). Such a finding gets an accepted.json entry of class **`open`**, naming the planned fix. `open` is not an acceptance: it records an unsafe finding until its fix lands. The check prints every `open` entry and does not fail on it, and M1 cannot close while any remains.

## 8. Fixes M1 waits for

### 8.1 From the check and the review

Each unsafe finding is its own pull request, which regenerates the affected summaries in the same change and says in its description why each one moved.

**The foundation review's known gaps** (Ojas, 2026-11-21: all fixed in M1, whether or not the six exercise them). The review's own recommended change is the starting point for each fix. The fix's pull request settles the details, within the rule that nothing is silently dropped:
- **File kinds that can import but are not lexed** (M6, probe 3): `.vue`, `.svelte`, `.astro`, `.mdx` and stylesheets. The review recommends making the importer uncertain. vuejs/core does import `.vue` files (§5). For stylesheets that would make most of excalidraw's components uncertain, so that fix may instead follow `@import`.
- **`file:` link dependencies outside the workspace** (M6, probe 5): follow the link entry to its directory, as a workspace package is followed. None of the six has one. Done (DECISIONS 50), from the package.json declarations and the lockfile's links, `link:` and `portal:` too; a tarball is a target, and a path outside the repository is uncertain.
- **A workspace package shadowed by a nearer installed copy** (M6, probe 6): add the copy's `p:` edge when `locate` finds it nearer than the workspace link. The check counts any on the six. Done (DECISIONS 46), more coarsely: every bare import of a workspace or root name gets the edge of `locate`'s answer, nearer or not, and the root claim stays a superset.
- **`createRequire` under another name** (M6, probe 7). hono's tests have it (§5). Each call through the created function, including `createRequire(…)(…)` and `createRequire(…).resolve(…)`, gives a record, or at least a non-literal `require` record, as the review recommends.
- **Glob keys that collide** (L2): key a `g:` node by a digest of the canonical JSON of its pattern list. None of the six has a pattern containing `|`.

**Also:**
- Whatever the check finds once it runs. The first look suggests few lexer misses (§5).
- **A runner alias that the graph gets wrong** (§10), if the review finds one. Trommel cannot read runner configs until M2, so such a fix is an engine feature, and it gets a short design of its own before it is built.

Each fix that changes what a map holds says whether the engine id changes, and several can share one new id if they land close together.

### 8.2 Phantom dependencies (Ojas, 2026-11-21: coarse and sound)

A phantom dependency is an installed package that loads a name it does not declare, found by hoisting or through pnpm's `.pnpm/node_modules`. The lockfile does not record it, and the package's code is not in git, so no review of the six can find one. The fix is therefore an engine change, decided now:
- **The shape.** Each lockfile gets one node that every entry and every npm install location depends on. It has an edge to every name node, or for npm to every install location, and its hash follows the hubs' rule: it covers its outgoing edges. So any change to the resolved lockfile reaches every test that reaches any package.
- **Why not by layout.** Plug'n'Play and pnpm with hoisting turned off would allow a narrower set, but that means reading `.yarnrc.yml` and `.npmrc`, which reverses a non-goal of the lockfile design, and of the six only es-toolkit would gain.
- **What it costs.** On all six, every test reaches an installed package, so after the fix any lockfile change reruns every test until M2's records exist. Today 546 of 548 real dependency commits already run everything (DECISIONS 40), so nothing measurable is lost now. It also changes why they run: a bumped package is now reached through the new node from any test that reaches a package, so HANDOFF §10 item 18's root escalation no longer fires there. *(Corrected on 2026-12-07, DECISIONS 45: it still fires. The planner judges an unmapped input without following the lockfile node, so every escalation is unchanged and item 18 stays open.)*
- **The engine id changes,** to `trommel-static-5` if no fix of §8.1 has taken that id first, and every golden hash moves.
- It gets its own short design and pull request, after the golden-graph tooling, so that the golden graphs show its effect.

## 9. CI

- **A workflow of its own** (my call), `.github/workflows/golden.yml`, so that `ci.yml` stays offline. It has the same triggers as `ci.yml` (pull requests, pushes to `main`, merge groups) and `contents: read`.
- **Two jobs:** Ubuntu on Node 26 and Windows on Node 22, the floor, matching `ci.yml`'s OS coverage. Together they also give the cross-OS byte check on real repositories.
- **Steps:** checkout; setup-node; `npm ci`, which installs TypeScript; restore `.trommel/golden/` from `actions/cache`, keyed by the hash of `repos.json` and the OS; `fetch`, which skips a tree already present and verified; then `check`.
- **The check never runs downloaded code.** It reads git objects, and TypeScript parses them as text.
- **It is not a required check.** Required checks are Ojas's decision (HANDOFF §10 item 2).
- **On failure** it prints, per repository, which fields of the summary differ (counts, uncertain files added or removed, sampled edges, hashes) and every unaccepted disagreement.

**Locally,** a pull request that changes the engine runs `fetch --from ~/Projects/trommel-clones`, then `update`, which rewrites the summaries and never accepted.json, then `check`. CONTRIBUTING.md gains that rule.

**Pins move only in a reviewed pull request.** If a pinned commit stops being fetchable from GitHub, for instance after a force-push upstream, the CI job fails, and the fix is a re-pin with its review.

## 10. The review

**One REVIEW.md per repository** covers what the check cannot judge:
- **The golden config:** each setting, against the runner's own config. Where the runner's config depends on the environment, as prettier's `jest.config.js` does when it builds `testPathIgnorePatterns`, the golden config copies the variant a plain local run gets, and says so.
- **Runner aliases.** For each alias or module mapper in the runner's config, Trommel must resolve the aliased specifier to the alias target, as excalidraw's tsconfig `paths` mirror its Vitest aliases, or mark it uncertain. A specifier that resolves statically to a different file than the alias names is unsafe, and no oracle sees it.
- **The governing tsconfig.** Trommel reads only the nearest `tsconfig.json` (HANDOFF §11). Where that file is a solution config with `references`, or its `include` leaves the file out, the review looks for `paths` in the referenced configs that would change a resolution.
- **The sampled edges,** each with a verdict and a reason.
- **The uncertain causes,** each judged safe or unsafe, with the tests they force.
- **The known-gap patterns** of §6.
- **The precision costs** recorded for M4, largest first.
- **The findings,** each linked to its fix.

**Who reviews (my call).** The builder does the first pass and writes REVIEW.md. Ojas's approval to merge the pull request is the sign-off: the pull requests are opened from his account, so GitHub's own review approval is not available to him.

**M1's criterion is met** when all six REVIEW.md files are signed off, CI shows no unaccepted disagreement and no `open` entry, and every unsafe finding is fixed, the phantom-dependency fix included.

## 11. T6

**What T6 asks:** a 10,000-file repository's graph in under 30 s cold and under 3 s incremental, measured on the golden-graph repositories. prettier, at 9,805 files, is the largest of the six; the synthetic 10,000-file repository of `bench/static-graph.ts` stays as it is.

**"Incremental" (my call).** It is the map of a commit one edit after the pin, built when the pin's map exists. Extraction is not cached, so that is a full rebuild, and incremental equals cold. `bench/TARGETS.md` gets a dated note saying so before incremental's first measurement, as it allows.

**The measurement.** `bench/golden-graph.ts` builds each golden tree's map cold and after one edit, and plans from the pin's map to the edit. The edit (my call) appends a comment line to the lexed file with the most dependents, so the plan has the most why-paths to find. It reports medians of five runs, records them under `bench/results/`, and adds them to `bench/README.md`. Timing is a separate invocation from the check (architecture §7.3). On 2026-11-20 prettier's cold build took 0.93 s.

## 12. How it lands

1. **`m1/golden-graphs`:** this design, `tools/golden`, the six configs, summaries and accepted lists, `golden.yml`, the first pass of each REVIEW.md with its findings listed, and the T6 numbers. A finding that is not yet fixed is listed in REVIEW.md and HANDOFF §8 with its planned fix, and as an `open` entry if the check reports it (§7.3). It also carries a DECISIONS entry for the golden graphs, the bar of §2, the answer to item 17 and the decision to fix the review's known gaps in M1 (check `origin/main` for the next number first). It updates HANDOFF §1, §1.1 (the review's M6 and L2 are no longer only recommendations), §4, §8, §9, §10 and §11, the roadmap's progress line, architecture §7.3, and CONTRIBUTING.md. The builder may split the tooling and the reviews into two pull requests.
2. **One pull request per unsafe finding,** each regenerating the summaries it moves.
3. **The phantom-dependency fix** (§8.2), after its own short design.
4. **The sign-off:** the final REVIEW.md files, and HANDOFF and the roadmap marking the criterion met.

## 13. Left to the builder

The tool's commands and flags; the summary's field names; the classes of uncertain causes; the exact strata of the sample; how the TypeScript host is built; the cache layout in CI; how the check prints; and whether the first pull request splits.
