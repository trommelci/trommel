# Decisions log

Implementation decisions too small or too local for an ADR, plus session hand-overs. Entries are numbered and never renumbered. Each one gives the context, the decision and the evidence. Architecture-level decisions live in [docs/adr/](docs/adr/README.md).

## 1. Kickoff (2026-11-11)

- **Context.** The architecture, roadmap, 21 ADRs and pre-registered targets were approved on 2026-11-11 (commits `2f098a7`, `d1a573e`). Implementation was planned to start on Mon 2026-11-16.
- **Decision.**
  - Start M1 on Wed 2026-11-11, five days early, keeping the day order of [roadmap.md](docs/roadmap.md) §4. Days 1–10 are: skeleton, corpus collector, `core/git`, `core/lex/ts`, `core/graph`, `core/resolve/ts`, `core/lockfile/npm`, CLI v0 and the walking skeleton.
  - Work on one short-lived branch and pull request per roadmap day. If a merge is pending, the next day's branch builds on the unmerged one.
  - ADRs can still be corrected in place until 2026-11-16. After that, a changed decision is a new ADR.
- **Gaps found while reading the docs.** Each one is resolved on the day it affects, with its own entry:
  1. M1 has no records, so no skip can be safe under ADR-0005. The walking skeleton's would-skips are unproven static reachability and must be labelled that way. The CLI flags also differ: architecture §5.1 has `--mode shadow`, while the roadmap's day 9 has `--shadow --static`.
  2. Architecture §3.2 says `import type` "is always erased". That holds only for the statement form. `import { type X } from 'm'` becomes `import {} from 'm'` under `verbatimModuleSyntax` and still evaluates `m`. Missing import forms: `import x = require()`, `export * as ns`, `vi.mock`/`jest.mock` (with `__mocks__`), `importActual`/`requireActual`, `require.resolve` and `new URL('…', import.meta.url)`.
  3. The docs don't say where the resolver probes for files: the working tree or git's listing.
  4. The runners probe extensions in different orders. Vite's default tries `.js` before `.ts`, TypeScript prefers `.ts`, and Jest has its own list.
  5. The zero-dependency check named only core and the CLI, but ADR-0002 also covers the runner plugins.
  6. The replay candidates in architecture §9 item 8 were chosen because they upload JUnit, not for re-execution. GitHub's license field shows `mariadb-connector-nodejs` as LGPL-2.1, and PostHog, baserow, luma.gl and AutoGPT as NOASSERTION.
  7. The planning hand-over note says the repo was "not pushed", but `origin/main` was already `d1a573e` and the repository is public.
- **Evidence.** [roadmap.md](docs/roadmap.md) §4; [docs/adr/README.md](docs/adr/README.md); the GitHub API, read on 2026-11-11.

## 2. TypeScript 6.0, not 7.0

- **Context.** `typescript@latest` is 7.0.2, the native port. typescript-eslint 8.72.2, also the latest, peer-requires `typescript >=4.8.4 <6.1.0`, and type-aware linting needs it.
- **Decision.** Pin TypeScript 6.0.3. Revisit when typescript-eslint supports 7.x.
- **Evidence.** `npm view typescript dist-tags` and `npm view typescript-eslint peerDependencies`, run on 2026-11-11.

## 3. Source-first workspace packages

- **Context.** Core, the CLI and the runner plugins ship with zero runtime dependencies ([ADR-0002](docs/adr/0002-zero-dependency-cli.md)) and support Node 22 and later. A build step in every CI job and in the plan job would add latency and moving parts.
- **Decision.**
  - Workspace packages export `./src/*.ts` directly.
  - Sources use only erasable TypeScript (`erasableSyntaxOnly`) with explicit `.ts` relative imports, so Node's type stripping runs them unchanged. `tsc` only typechecks (`noEmit`).
  - Development needs Node 22.18 or later. The CI test job runs a repository script on every Node version in the matrix to prove type stripping works there.
  - When the CLI is published, it is bundled into one JavaScript file that runs on Node 22. Internal packages are inlined, so they never appear in `dependencies`.
- **Evidence.** `erasableSyntaxOnly` exists since TypeScript 5.8. Node's type stripping has been on by default since 22.18; the CI matrix verifies this.

## 4. Placeholder package names

- **Context.** The npm name `sieve` is taken, and the final name was to be chosen by M9 (architecture §8.1, risk 10). Architecture §5.3 used a placeholder scope.
- **Decision.** Packages are named under a placeholder scope and marked `"private": true` until the name is final.
- **Superseded by entry 30 (2026-11-14).** The name is Trommel, and the packages are `@trommel/*`. They stay `"private": true` until the first publish.

## 5. Exact pins; Node types follow the CLI's floor

- **Context.** Same input, same bytes out, and that includes the toolchain. The CLI supports Node 22 and later.
- **Decision.**
  - devDependencies are pinned exactly (`save-exact` in `.npmrc`).
  - `@types/node` tracks 22.x, so code that uses an API newer than Node 22 fails the typecheck.
  - The TypeScript target and lib are ES2024, which Node 22's V8 (12.4) fully supports.

## 6. Scope of the zero-dependency check

- **Context.** The brief named core and the CLI. [ADR-0002](docs/adr/0002-zero-dependency-cli.md) also covers the runner plugins, and runtime dependencies can also arrive through `optionalDependencies` or `bundleDependencies`.
- **Decision.**
  - `npm run check:deps` covers `packages/{core,cli,vitest,jest}`.
  - It rejects non-empty `dependencies`, `optionalDependencies` and `bundle(d)Dependencies`.
  - It allows `peerDependencies` only in the two runner plugins.
  - A missing manifest counts as a violation, so renaming a package can't skip the check.

## 7. The DCO check covers pull-request commits only

- **Context.** The two documentation commits on `main` (`2f098a7`, `d1a573e`) predate the sign-off rule, and history on `main` is never rewritten.
- **Decision.** CI checks every non-merge commit in `base..head` of a pull request. The sign-off's e-mail must match the commit author's, compared case-insensitively.

## 8. Seeded property tests

- **Context.** Property tests must be deterministic in CI and still able to explore.
- **Decision.** fast-check uses the global seed `20261116`, set in `vitest.setup.ts`. `TROMMEL_FC_SEED` overrides it, and failures print the seed and path needed to replay them.

## 9. The corpus collector uses `GITHUB_TOKEN`, not a personal token

- **Context.** The collector reads Actions data and downloads artifacts from other public repositories. It was not known whether a workflow's `GITHUB_TOKEN` is allowed to do that, or whether it is limited to 1,000 requests per hour as the docs say.
- **Evidence.** A one-off probe workflow (run 43022083834 on a temporary `probe/artifact-access` branch, since deleted) called the API with `GITHUB_TOKEN`:
  - against electron/forge and baserow/baserow, listing runs, listing a run attempt's jobs, listing a commit's check runs and listing artifacts all returned 200;
  - downloading electron/forge's newest artifact returned **302**, then 200 with a 436,043-byte zip archive;
  - `/rate_limit` reported a core **limit of 5,000** for the token;
  - baserow's repository-wide `GET /actions/artifacts` returned **500**. It also failed for meshery and AutoGPT in a survey with a user token, so listings of large repositories fail on GitHub's side.
- **Decision.**
  - The collector authenticates with its own workflow `GITHUB_TOKEN`, so no secret is needed.
  - It lists artifacts per run, never per repository.
  - It retries 5xx responses with backoff, honours `retry-after` and the reset time, and reads the rate limit from response headers instead of assuming one.

## 10. Collector design

- **Context.** History older than 90 days is gone. A daily job gets at most 6 hours, and on 2026-11-11 the candidates created anywhere from 1 to more than 2,500 runs a day. A live metadata-only test against vuejs/core took about 3.2 requests and about 38 KB of raw JSON per run.
- **Decision.**
  - **Work order.** The last 7 days are re-collected on every run, to catch new attempts and short-lived artifacts. The backfill then goes oldest day first, back to 89 days ago, tier 1 repositories before tier 2.
  - **Run listing.** Runs are listed per workflow, by `created` day. A range whose `total_count` exceeds GitHub's 1,000-result cap is split in halves.
  - **Per run.** The collector fetches each new attempt and its jobs, the check runs of the check suite, and the artifact listing, and mirrors matching test reports.
  - **Resumable state.** State records, per run, the attempt seen and the artifacts mirrored. It is updated run by run, so an interrupted day resumes where it stopped.
  - **Budgets.** The request and time budgets end a run cleanly. The manifest records what is pending and the coverage of the retention window.
  - **Raw objects.** Records are raw API objects written as canonical NDJSON. Consumers deduplicate.
- **Evidence.** Tests in `tools/corpus/test`, mutation-checked by hand against the fake API. Metadata-only live runs on 2026-11-11 against colinhacks/zod and vuejs/core.

## 11. Corpus storage (proposed; awaiting approval)

- **Context.** The data has to outlive GitHub's 90 days, be publicly reproducible (TARGETS.md, "Publication"), and cost nothing to run.
- **Decision (proposed).**
  - A separate public repository, `trommelci/trommel-corpus`, built from the template in `tools/corpus/corpus-repo/`.
  - Manifests and collector state are committed to git.
  - Raw NDJSON (`.tar.gz`) and mirrored artifacts (`.tar`, per repository) are uploaded as daily release assets, which have no retention limit.
  - The collector is pinned by commit in `collector.ref`.
  - Mirroring is limited to permissively licensed repositories; the rest contribute metadata only (bench/CORPUS.md).
- **Status.** Approved on 2026-11-11 and created as [trommelci/trommel-corpus](https://github.com/trommelci/trommel-corpus), with the collector pinned to `5867b8f`. The first run started the same day (workflow run 43026895799).

## 12. Snapshot diff semantics (`core/git`)

- **Context.** Architecture §3.1 defines `f:` hashes as blob ids and `d:` hashes as a digest of a directory's entry names. It leaves several cases open: mode changes, symlinks, submodules, paths that are not valid UTF-8, and the order of output.
- **Decision.**
  - **Change kinds.** A blob, symlink or gitlink whose oid *or mode* changes is `modified`, so an executable-bit flip counts as a change, which is conservative. A path that turns from file into directory, or the reverse, is a `deleted` plus `added`s.
  - **Listings.** A directory's listing is the set of its entry names *and kinds*: file, symlink, submodule or directory. A file that becomes a symlink therefore changes its directory's listing, as `readdir` with file types would show. A directory that appears or vanishes counts as a listing change too, because its `d:` node goes to or from absent.
  - **Path order.** Every path list is sorted by UTF-16 code units, the order canonical JSON uses for keys, and never by git's tree order. Both diffs therefore yield byte-identical results on every OS.
  - **Undecodable paths.** A path whose bytes are not valid UTF-8 is kept, with a lossy rendering and an `undecodable` flag. `TreeIndex` counts these paths, so callers can escalate (L3). Duplicate paths throw.
  - **Reading from git.** `lsTree` reads `git ls-tree -r -t -z --full-tree <root tree>` as a stream. It never hashes working-tree bytes, because those differ across OSes when line endings are converted.
- **Evidence.**
  - P10 (`packages/core/test/git/diff.test.ts`): the descent equals the naive diff on 10,000 seeded random tree pairs. It also visits exactly the directories that exist on both sides with different ids.
  - A differential test against `git diff-tree -r --no-renames` on SHA-1 and SHA-256 repositories built with plumbing.
  - Five hand mutants of the descent, all caught.

## 13. `git ls-tree` cost at 10,000 files

- **Context.** Open item: measure `git ls-tree` on a 10,000-file repository. Architecture §3.1 expected about 100 ms.
- **Evidence.** On the synthetic 10,000-file repository (`node bench/ls-tree.ts`), medians of 15 runs on Windows 11 with Node 26.4 and git 2.55:
  - `git ls-tree` alone: 31.5 ms;
  - the full snapshot read (`lsTree`): 57.6 ms;
  - `TreeIndex.build`: 3 ms;
  - the descent: under 0.5 ms for 1 or 100 changed files.

  The details are in [bench/README.md](bench/README.md).
- **Decision.** The CLI lists the whole head tree locally. The two-round-trip protocol in §3.1 matters for the server's bandwidth, not for the CLI's latency.

## 14. The TypeScript/JavaScript import lexer (`core/lex/ts`)

- **Context.** Architecture §3.2 and ADR-0002 call for a hand-written, zero-dependency state machine. The kickoff found gap 2: `import type` semantics, plus import forms the docs don't list.
- **Decision.**
  - **Origin.** The lexer was written fresh. TokenDamper's `ts-validator.ts` was read for reference only, and no code was ported, so it needs no provenance line.
  - **Two stages.** A scanner produces tokens. A recognizer then reads import forms off the token stream.
  - **Twelve record kinds:**
    - `static`, `side-effect`, `reexport`, `dynamic`;
    - `require` (including `module.require`), `require-resolve`;
    - `import-equals` (`import x = require()`);
    - `glob`: `import.meta.glob`/`globEager`, with patterns and the `query` and `base` options;
    - `meta-resolve`;
    - `url` (`new URL('…', import.meta.url)`);
    - `mock`: `vi` or `jest` mock, `doMock`, `unmock` and similar; `vi.mock(import('./x'))` is recognised;
    - `actual`: `importActual` and `requireActual`.

    Specifier queries such as `?raw` are kept verbatim for the resolver.
  - **Type-only imports.** Statement-level `import type` and `export type` are marked `typeOnly`. When every named specifier carries an inline `type`, the record is marked `inlineTypeOnly`, but it stays an edge, because `verbatimModuleSyntax` keeps it as `import {}`. That resolves kickoff gap 2.
  - **Uncertainty is never silent.**
    - A non-literal specifier yields `specifier: null`, or `patterns: null` for a glob.
    - Diagnostics mark the whole file uncertain: unterminated strings, templates, comments or JSX; unbalanced brackets; an `import` or `export … from` that can't be parsed; template or JSX nesting deeper than 256; invalid UTF-8.
  - **Regex versus division** is decided by the previous significant token:
    - a keyword after `.` or `?.` is a property name;
    - the `)` closing `if`, `while`, `for` or `with` lets a regex follow;
    - `++` and `--` are operands;
    - a would-be regex that reaches the end of its line is reinterpreted as division.
  - **JSX.** It is on for `.tsx`, `.js` and `.jsx`, and off for `.ts`, where `<T>x` is a type assertion. `<` opens JSX only where an expression can start. In `.tsx`, `<T,>` and `<T extends …>` are type parameters. JSX text and attribute strings are not code.
  - **Definitions are not calls.** These are treated as definitions or signatures:
    - `import(` or `require(` with no arguments, or with `{` after the matching `)`;
    - a first argument written `name:` or `name?:`;
    - `import<` in any form.

    `typeof import('x')` in a type position is recorded as a dynamic import, which is conservative.
- **Evidence.**
  - 19 golden fixtures with hand-derived expectations.
  - A generative test: 2,000 seeded programs bury real imports among adversarial strings, comments, templates, regexes and divisions, under LF and CRLF, and every one must come out in order with no diagnostics.
  - 3,000 arbitrary inputs: no throw, and identical output on repeat.
  - 10 hand mutants of key decisions, all caught.
  - On the 2,699 files under `node_modules` (43.7 MB), **0 files are marked uncertain**. Before the signature fix, two files were wrongly flagged, both Vite and Vitest `.d.ts` output with `import<T>(…)` method signatures.

## 15. Lexer throughput

- **Evidence.** `node bench/lex.ts` runs at 32–34 MB/s (median of 5 passes over 43.7 MB) on Windows 11 with Node 26.4.
- **Implication.** A cold lex of a 10,000-file repository that averages 10 KB per file (100 MB) takes about 3 s. That is a tenth of T6's 30-second budget for the whole static graph. Extraction is cached by (blob oid, extractor version), so incremental runs only re-lex changed blobs.

## 16. Graph representation (`core/graph`)

- **Context.** Architecture §3.2 and §3.3 specify the graph:
  - CSR adjacency in both directions;
  - a provenance per edge (static, dynamic or declared);
  - a multi-source reverse BFS with parent pointers for why-paths;
  - output that is deterministic across runs and OSes (P6).
- **Decision.**
  - **Edge direction.** An edge points from the dependent to what it depends on. The BFS walks the reverse arrays from the changed nodes.
  - **Canonical ids.** `GraphBuilder.build()` numbers nodes in sorted name order, in UTF-16 code-unit order. The same graph built in any order therefore gives identical CSR arrays, BFS order and why-paths.
  - **Ties.** Seeds and neighbours are visited in ascending id order, and the first discovery wins. A why-path is therefore a shortest path to the lowest-numbered nearest seed.
  - **Provenance is a 3-bit mask:** `STATIC=1`, `DYNAMIC=2`, `DECLARED=4`. Duplicate edges are merged by OR-ing the bits, because one edge is often both static and dynamic.
    - This differs from ADR-0009 and §4.2, which give SMAP a "2-bit provenance per edge". Two bits can't represent combinations of three sources.
    - To settle when SMAP is built (week 3): a 3-bit mask, or 2 bits plus a rule that drops a source.
  - Seeds that aren't nodes throw. Callers map changed paths to nodes, or to escalations (§3.5), first.
- **Evidence.**
  - P1: a node is reached exactly when its forward closure meets the change set. Checked against a DFS oracle over the raw edge list on 2,000 random graphs, with cycles allowed.
  - P3: monotonicity, on 2,000 graphs.
  - Why-paths follow real edges and are shortest, checked by an independent BFS on 1,000 graphs.
  - Building with permuted insertion order gives identical arrays and why-paths, on 1,000 graphs.
  - 5 hand mutants, all caught.
  - At 100,000 nodes and 1M edges, the reverse BFS takes 7.6–8.5 ms in the worst case, when every node is reached; §3.3 expected tens of milliseconds. The build takes 1.6 s ([bench/README.md](bench/README.md)).

## 17. Module resolution (`core/resolve`)

- **Context.**
  - Architecture §3.2 asks the resolver to cover relative paths, extensions, index files, tsconfig `paths`/`baseUrl`/`extends`, package `exports`/`imports` and workspaces, with "probe recording".
  - Kickoff gaps 3 and 4 asked where to probe, and how to handle runners that order candidates differently.
- **Decision.**
  - **Where it probes.** The resolver works on a virtual file system: git's case-sensitive listing of one snapshot, through the `Vfs` interface, never the working tree. Untracked and ignored files are invisible to it; `generated` rules and the M2 fs hooks cover them.
  - **Union of runners.** For a missing exact path, every candidate any runner might pick is probed:
    - the path itself;
    - `.js`→`.ts`/`.tsx`, `.jsx`→`.tsx`, `.mjs`→`.mts`, `.cjs`→`.cts`;
    - the extensions `.ts .tsx .mts .cts .js .jsx .mjs .cjs .json`;
    - for a directory, its package.json entry and `index` with every extension.

    Every existing candidate is a target and every missing one an absent (⊥) node. When the exact path exists, it alone is the target, because Vite, Jest and Node all try it first.
  - **Directories.** Any path probed as a directory is a `d:` node, including one that doesn't exist. A missing directory is one `d:` node instead of eleven `index` probes, and it is still sound: if the directory appears, its listing changes.
  - **Exports and imports.** Targets are the union over every condition except `types`/`typings`, through nested conditions and fallback arrays. The key is chosen by Node's `PATTERN_KEY_COMPARE`, the most specific match. `null` means not exported. Without `exports`, the entry is the union of `main`, `module`, `browser` and `jsnext:main`, plus `index`.
  - **tsconfig.**
    - The nearest `tsconfig.json` governs. Each missing `tsconfig.json` on the way up is a ⊥ node.
    - `extends` may omit `.json`, and chains are followed.
    - Package bases are not readable from git. Those under `@tsconfig/` are assumed to set no paths; any other package base marks the result uncertain.
    - The best `paths` match (longest prefix) and `baseUrl` add candidates on top of normal resolution, never instead of it.
  - **Workspaces.**
    - Packages come from pnpm-workspace.yaml, or else the root package.json `workspaces`, with `!` excludes.
    - A bare import depends on one synthetic node, `workspaces`, that lists every `name=dir`. Its edges therefore don't grow with the number of packages, and a rename or a new package still affects every bare import.
    - Duplicate package names make the result uncertain.
  - **Mocks.**
    - An external package also depends on the `__mocks__` listing at the repo root and at the importer's package root, because Jest uses `<root>/__mocks__/<pkg>` automatically. Existing mock files there are targets.
    - `vi.mock` and `jest.mock` records add `__mocks__/<name>` next to each resolved module.
  - **Everything else is explicit:**
    - `node:` and builtins → `builtin`;
    - `data:` → `ignored`;
    - `http(s):` → `unresolved: remote module`;
    - other schemes such as `virtual:` → `unresolved: virtual module`;
    - a path below a symlinked directory → `unresolved: symlinked directory`;
    - an unparseable package.json or tsconfig → `uncertain`.
- **Evidence.**
  - 5 fixture repositories with 43 hand-derived cases.
  - An exact probe list for one import.
  - Unit tests for JSONC, the pnpm YAML subset, globs and `exportsTargets`.
  - **The soundness property:** on 400 random repositories × 13 specifiers, adding any file that isn't recorded evidence, or removing any file that isn't a target, config or under a recorded directory, never changes the result.
  - 10 hand mutants of the safety-critical choices, all caught.
- **Cost, still to measure.** Probe edges will dominate the edge count, at about 10 per extensionless import. If SMAP size or graph build time demands it, shared per-directory "probe group" nodes can cut that.
- **Settled by entry 32 (2026-11-14).** Probes that depend only on the resolved path or the importer's directory live in `r:` and `c:` resolution hubs, whose hash covers which candidates exist. An absent candidate inside a hub is no longer a node.

## 18. npm lockfiles (`core/lockfile/npm`)

- **Decision.**
  - Every `node_modules/…` entry in a v2 or v3 `packages` map becomes `p:npm:<install location>`. Its hash is the `integrity`; without one, `version|resolved`; for a workspace link, `link:<dir>`. The root entry and workspace declarations are skipped, because they are package.json files that are already `f:` nodes.
  - `locate(name, dir)` follows Node's walk up the `node_modules` directories, never through `node_modules/node_modules`.
  - A package depends on what its dependencies, optional dependencies and peers resolve to from its own location; unresolvable names are reported as missing.
  - v1 lockfiles, invalid JSON, pnpm, yarn, bun, or more than one lockfile kind are reported as `unparseable`, which escalates to L3 (§3.5).
- **Evidence.** 16 tests, including a parse of this repository's own lockfile. pnpm and yarn parsing is due in M1's week 3; bench/CORPUS.md shows it is a prerequisite for the replay corpus.

## 19. Session hand-over (2026-11-11): days 1–8 done, 9–10 next

- **Done.** All changes are on stacked branches, one pull request per roadmap day:

  | Day | Pull request | State |
  |---|---|---|
  | 1, skeleton and CI | #1 | merged |
  | 1–2, corpus collector | #2 | open |
  | 2–3, `core/git` and P10 | #3 | open |
  | 3–4, import lexer | #4 | open |
  | 5, graph with P1 and P3 | #5 | open |
  | 6–7, resolver | #6 | open |
  | 8, npm lockfile | #7 | open |

  At the time of writing, 239 tests pass locally. #2–#5 were green in CI; #6 and #7 were pending.
- **Corpus.** [trommelci/trommel-corpus](https://github.com/trommelci/trommel-corpus) was created with approval. Its first collection run, 43026895799, was still running.
- **Open item: day 1–2's "done when".** It is met once that run publishes `manifests/2026/2026-11-11-1.json`. If the run failed, read its log, fix the collector on #2, update `collector.ref` and re-run the workflow.
- **Next: day 9, CLI v0.**
  - `core/git`: read blob contents with `git cat-file --batch`, and add a `GitVfs` over `TreeIndex` plus blobs.
  - A static graph builder:
    - lex every source file;
    - resolve every record;
    - add edges to targets, absent paths, `d:`, configs and `g:` nodes;
    - add each importer's tsconfig chain and nearest package.json;
    - add `p:` nodes through `locate` and lockfile package edges;
    - mark `u:` nodes and uncertain files.
  - The CLI: an argument parser, a `trommel.config.json` loader, and `trommel graph`, `diff` and `plan --static --shadow --map <dir>`, all emitting canonical JSON. Would-skips must be labelled unproven (kickoff gap 1).
- **Next: day 10.** The walking skeleton workflow (plan → matrix → shards → `trommel-gate`), with the map in `actions/cache` (roadmap §5).
- **How to verify.** Run `npm ci`, then `npm test`, `npm run lint` and `npm run typecheck`. `node bench/ls-tree.ts`, `node bench/lex.ts` and `node bench/graph.ts` reproduce the recorded numbers.

## 20. Hand-off document (2026-11-11)

- **Context.** After entry 19 was written, Ojas approved merging #2–#7. They were merged into `main` in order, with merge commits, and `main` is green at `32306c3`. Ojas then asked for a hand-off detailed enough for someone else to continue.
- **Decision.**
  - [HANDOFF.md](HANDOFF.md) at the repository root is the single place to start. It covers:
    - status;
    - ground rules;
    - setup and verification;
    - a module map with entry points;
    - how to operate the corpus collector;
    - detailed plans for days 9 and 10;
    - the rest of M1;
    - recorded numbers;
    - decisions waiting on Ojas;
    - known limits;
    - environment notes.
  - Entry 19's PR states are superseded: every one of #1–#7 is merged.
  - Architecture §3.1 now defines `d:` hashes as names *and kinds*, matching entry 12 and the code. Whoever builds the graph on day 9 should implement against that.
- **Evidence.** `gh pr view` shows #1–#7 merged; CI on `main` passes.

## 21. Collector budget: oldest days first, per-repository shares, PostHog dropped

- **Context.** The first collection run (43026895799, 2026-11-11) succeeded but could not keep up:
  - 24,581 requests over 320 minutes collected 6,208 runs, 6,258 attempts and 83,523 jobs, with no errors.
  - That covered only 1.7 of the 7 recent days it re-collected first (Nov 4, and Nov 5 for 19 of 26 repositories), and none of the backfill.
  - PostHog's `ci-frontend.yml` was 4,183 of those runs, all from one day.
  - Only 68 artifacts (0.2 MB, meshery) matched the test-report pattern.
- **Decision.**
  - **Oldest days first.** Days are collected oldest first: the backfill, then a recent window that shrinks from 7 to 2 days. GitHub deletes the oldest days first, and a recent day not reached in time is collected later as a backfill day.
  - **Per-repository shares.** In phase 1, each repository may spend `repoShare` requests (default 1,000; 25 repositories × 1,000 is about one run's capacity). A repository that hits its share stops for the phase; the client throws `ShareExhausted`, distinct from `BudgetExhausted`. In phase 2, the remaining time goes to the open work in plan order. State is saved run by run, so an interrupted day resumes without refetching.
  - **The manifest** now records `requestsByRepo`, `options.repoShare`, and a `capped` item status.
  - **PostHog/posthog is removed** from `repos.json`. It is tier 2 and metadata-only (NOASSERTION), and most of its runs are bots.
- **Evidence.** Tests in `tools/corpus/test` cover the share limit in the client, the new plan order, and the two phases: a capped repository yields to the others, then finishes from the leftover time. Two hand mutants are caught: dropping phase 2, and ignoring the share. The first run's numbers are in its manifest, `manifests/2026/2026-11-11-1.json` in trommel-corpus.

## 22. Race-proof corpus publishing: a reusable workflow, and re-apply before pushing

- **Context.** A collection run holds the data repository for hours, and its last act is a push to `main` there. Three things could go wrong:
  - **A push during a run lost the run.** Anything landing on trommel-corpus `main` while a run collected — a `collector.ref` bump, a workflow edit — made the run's final push non-fast-forward. The release, with the data, was already published; the manifest and `state/collector-state.json` were not. The next run redid the work and the release sat orphaned with nothing pointing at it. The `collect` concurrency group keeps two runs apart and does nothing about a person. DECISIONS 21's PR added a `git pull --rebase` loop to the template, but it was untestable bash that left a half-finished rebase behind on a conflict, so attempts 2 and 3 failed for a new reason; the copy live in trommel-corpus never got even that.
  - **A partial release was visible.** One `gh release create` created the release and uploaded every asset, so a failure part-way left a published release missing assets.
  - **The cause was structural.** `collector.ref` lived in the data repository, so every collector change needed a hand push into it — exactly the event that lost runs. The workflow also existed twice, as the template here and the copy there, free to drift.
- **Decision.**
  - **The data repository no longer holds the collector version.** trommel-corpus's `collect.yml` becomes a thin caller of `.github/workflows/corpus-collect.yml` in this repository, and `collector.ref` is deleted. The reusable workflow checks out the collector from `job.workflow_repository` at `job.workflow_sha`, the commit of the workflow file that is running, so a run is pinned to itself and the manifest still records that commit through `--ref`. Normal operation needs no push to trommel-corpus at all: merging here changes the next run.
  - **Pinned to `@main`, not to a tag.** CI gates `main`, and a tag would move the manual step rather than remove it. The cost is that a bad merge can break the next night's collection; that is recoverable, a lost day of a 90-day window is not.
  - **One source of truth, checked daily.** The steps a run performs exist once, here. The caller stub and the data repository's README are still copies, so a `templates` job in the reusable workflow diffs them against `tools/corpus/corpus-repo/` and fails when they differ. It is a job of its own, not a step in `collect`: drift turns the run red without stopping collection, because a stale README must never cost a day of history that GitHub is about to delete.
  - **Publishing is a tested script**, `tools/corpus/src/publish.ts` with a thin `publish-main.ts` CLI, rather than inline YAML. Commands are injected, so ordering and failure handling are testable.
  - **Data first, then the index that claims it.** The release is created as a draft, its assets uploaded, and only then un-drafted; the manifest and state are committed after that. A consumer never sees a partial release, and committed state can never promise data that was not stored. The manifest and the state file are also release assets, so a run whose commit never lands stays recoverable. Re-running a job, which keeps its run number, uploads over the existing release instead of failing on the tag.
  - **Re-apply rather than rebase.** Each attempt fetches `origin/main`, resets the branch to it, writes the run's staged manifest and state over whatever is there, commits and pushes. Three attempts by default, then it throws with every attempt's git output. Against `git pull --rebase`: there is no conflict state to abort when someone touched the same file, the run's own files always win while every other file comes from the remote, and it is idempotent — a re-run that would commit the same bytes reports nothing to do instead of failing. Only tracked files move, so the collector's untracked output in the checkout survives.
- **Evidence.** `tools/corpus/test/publish.test.ts` builds a real bare "remote" with two clones and has a competitor push to `main` immediately before chosen push attempts:
  - a commit that lands mid-run is kept and the run's manifest and state still arrive, on the second attempt;
  - a competitor that touched `state/collector-state.json` itself does not conflict, and the run's version wins;
  - a competitor on every attempt exhausts them and throws with git's rejection, leaving no `rebase-merge`, `rebase-apply` or `MERGE_HEAD` behind and HEAD still on the branch;
  - an unreachable remote fails with git's own message;
  - the files already being on the branch reports nothing to commit;
  - `gh release edit --draft=false` runs before the first `git commit`, and a failing `gh release create` commits nothing at all.

## 23. The static graph and the M1 map (`core/graph/static`)

- **Context.** Day 9 builds the static impact graph (architecture §3.1, §3.2) and stores it for plans ([HANDOFF.md](HANDOFF.md) §6.1). Several choices were left open: declaration files, the rule for uncertain files, lockfiles that cannot be parsed, mode changes, and the map's format.
- **Decision.**
  - **Inputs come from git objects only.** `readBlobs` reads every blob through one `git cat-file --batch` process. `GitVfs` serves the resolver from a `TreeIndex`: modes `100644`/`100755` are files, `120000` symlinks, `160000` submodules, trees directories.
  - **Module files** (`.ts .tsx .mts .cts .js .jsx .mjs .cjs`) are all nodes, imported or not. **Declaration files** (`.d.ts`, `.d.mts`, `.d.cts`, `.d.<ext>.ts`) are nodes but are never lexed: no runtime evaluates them. Type tests (Vitest typecheck) would need them; they are out of scope until records exist. Statement-level `import type` is skipped; inline `type` specifiers stay edges (entry 14).
  - **Node keys and hashes.**
    - `f:<path>`: the blob id, prefixed by the mode unless it is `100644` (`100755:<oid>`, `120000:<oid>`), so a mode change is a change, as in entry 12. A path that does not exist hashes to `null` (⊥).
    - `d:<dir>`: SHA-256 of the canonical JSON of its sorted `[name, kind]` pairs, with entry 12's kinds; `null` if missing.
    - `g:workspaces` (the resolver's name map), `g:glob:<patterns>` (`import.meta.glob`), `g:inputs.global` and `g:declared:<match>`: SHA-256 of the canonical JSON of the sorted matches. The map keeps each pattern-based node's patterns, so a plan can recompute it.
    - `p:npm:<location>`: the lockfile hash (entry 18). Every package in the lockfile is a node.
    - `e:runtime` (Node major.minor), `e:platform` (OS and architecture) and `e:env/<NAME>` for each tracked variable: SHA-256 of the value, so the map never holds environment values.
    - `u:<path>`: an uncertain file.
  - **Edges.**
    - STATIC, from each lexed file: to everything each resolution recorded (targets, absent paths, directories, configs, globs); to its own config chain (`Resolver.fileConfigs`: the tsconfig chain and the nearest `package.json`); and, for a bare specifier, to `p:npm:` via `locate`, or to the ⊥ node `p:npm:node_modules/<name>` when the package is not installed.
    - STATIC, from each package: to what its dependencies resolve to, or to that ⊥ node.
    - DECLARED, from each test: to `g:inputs.global`, every `e:` node and the declared rules that match it.
  - **The `u:` rule: an uncertain file's `u:` node is always changed, a seed of every plan.**
    - A file is uncertain when the lexer raised a diagnostic, an import is unresolved (non-literal ones included), a resolution read a config it could not parse, or a bare import names a package missing from the lockfile (or there is no lockfile).
    - Any test that reaches the file always runs.
    - Architecture §3.5's narrower rule, L1 only when the uncertain file changed, relies on dynamic coverage that does not exist until M2/M3.
  - **Lockfiles that cannot be parsed** (pnpm, yarn, bun, npm v1) **or more than one.**
    - Bare imports depend on each lockfile's `f:` node, and a plan escalates to L3 when any of them changed or the set of lockfiles changed.
    - This is §3.5's row "lockfile changed but unparseable". HANDOFF §6.1's "unparseable is L3" is read the same way, so an unchanged pnpm lockfile costs no precision.
    - Both corpus candidates, hono and zod, use pnpm.
  - **Default global inputs:** the root `package.json`, `.env*`, Vite and Vitest configs, `vitest.workspace.*`, `vitest.setup.*`, and Jest's config and setup, by their conventional names. `inputs.global` adds to them. Runner configs are module files, so their imports are followed too.
  - **The map** is canonical JSON at `.trommel/map/map.json` until SMAP (week 3). It holds `version` 1, `engine` `trommel-static-1` (another engine's map is invalid), `objectFormat`, `rootTree`, `undecodable`, the config's blob id, the lockfile setup, `snapshot`, `nodes`, `edges`, `globs`, `tests` and `uncertain` (the causes per `u:` node).
    - `snapshot` lists every `ls-tree` entry as `[mode, oid, path]`, so a plan diffs against it without the base commit, which a depth-1 checkout does not have.
    - `edges` is an adjacency object, `{ from: { to: provenance } }`: the same content as `[from, to, provenance]` triples, in less space.
    - `parseMap` checks every field and both ends of every edge. Anything wrong is a `MapError`, and the plan runs everything.
- **Evidence.**
  - Example tests for every node and edge kind (`static.test.ts`, `map.test.ts`), and determinism: identical bytes whatever order the sources arrive in, and byte-identical maps of one revision from the CLI.
  - `Resolver.fileConfigs` passes the evidence-completeness property of entry 17 (400 runs). `GitVfs` and `MemoryVfs` give identical resolutions (500 runs).
  - **T6:** `trommel graph` on a synthetic 10,000-file TypeScript monorepo (42.1 MB) takes **2.5 s cold**, against 30 s. On this repository it takes 0.36 s. See [bench/README.md](bench/README.md).
  - **Probe-edge volume** (entry 17's open item): in the synthetic repository, 60,000 imports, mostly extensionless, give 684,501 edges, about 10 per import as estimated, and a 26.7 MB map. SMAP and per-directory probe groups are the levers if size matters.
  - On this repository 18 files are uncertain, all lexer fixtures that nothing imports, so no test runs because of them.

## 24. Static selection and CLI v0; kickoff gap 1 resolved

- **Context.** Day 9's CLI: `trommel graph`, `trommel diff` and `trommel plan --static --shadow --map` ([HANDOFF.md](HANDOFF.md) §6.2). Kickoff gap 1 (entry 1) was still open: no skip can be safe without records, and the docs spelled the flags two ways.
- **Decision.**
  - **Δ(S,H).** Files and listings come from the Merkle descent against the map's snapshot; `g:`, `p:` and `e:` nodes are recomputed at H. Every `u:` node is a seed. A new install location of a package named `N` seeds every `p:` node named `N`, because it can shadow another copy for some importers.
  - **Escalations** (§3.5), each listed with its cause:
    - **L1**, every test under the owning package (the nearest `package.json` at H): a changed file that is not a graph node. Exempt are files matching `inputs.ignore` (default `**/*.md`, `docs/**`, `LICENSE*`), lockfiles and `trommel.config.json` (handled below), and newly added module files, whose effect already shows through the probes and listings they would satisfy.
    - **L3**, every test: `trommel.config.json` changed; another object format; a path that is not UTF-8; the lockfile setup changed; a lockfile that cannot be parsed changed.
    - **Run-all fallback, exit 0:** no map, an invalid map (version, engine or any malformed field), an invalid config, or an internal error. CI is never blocked.
  - New test files and `alwaysRun` tests always run. Why-paths go from the test to the changed or uncertain node.
  - **Kickoff gap 1.**
    - `plan` needs `--static` until records exist (M2/M3).
    - `--static` refuses `--mode safe`, whether from the flag or from `selection.mode` in the config, and `budget`, with exit code 2. Shadow mode runs every test.
    - `--shadow` is an alias of `--mode shadow`.
    - Every would-skip is labelled **unproven static reachability**: per test in the plan JSON, and in the summary.
    - Architecture §5.1 is updated to match.
  - **GitHub outputs.**
    - `matrix` is `{"include":[{"shard":k,"files":[…]}]}`: the sorted run set split round-robin into `--shards` exact file lists (default `sharding.max`, else 1).
    - `count` is the number of test files to run.
    - The step summary has the would-run and would-skip counts, escalations, up to 20 why-paths and the would-skip list.
  - **Config.** `trommel.config.json` is read from git at the planned revision and validated by hand against the §5.1 schema; without one, the defaults apply. Projects may add `include` and `exclude` globs; otherwise each runner's default applies, without `node_modules` and `fixtures`.
  - **Exit codes:** 0 for success, fallbacks included; 1 for an error; 2 for a usage error.
- **Evidence.**
  - **Soundness property:** 2,000 seeded pairs of small repositories with shadowing probes, tsconfig paths, workspaces, nested package copies and global inputs.
    - If what a test loads differs between S and H, or any of it is uncertain, the plan must select the test.
    - The oracle follows resolutions, configs, lockfile packages and global inputs directly, and shares no graph code.
    - 20 hand mutants of the builder and the selection were all caught. A first version that used the builder as its own oracle caught only 7.
  - End-to-end CLI tests on a throwaway repository: graph, plan with `GITHUB_OUTPUT` and `GITHUB_STEP_SUMMARY`, each fallback, `--mode safe` refused, diff, byte-identical maps and absolute paths.
  - On this repository, a map built at `a23e71d` and planned at the CLI commit selects 11 of 27 test files: 7 affected, with why-paths, and 4 new test files. The other 16 are unproven would-skips.
  - **On honojs/hono** (corpus, pnpm, no `trommel.config.json`), at `f6fbaf02`: `trommel graph` takes 0.44 s cold for 585 files, with 161 test files found by Vitest's default include and 45 uncertain files.
    - Planning `HEAD~6` → `HEAD~1` (13 changed nodes, `src/hono-base.ts` among them) selects 114 of 161: 87 through changed files, 26 through uncertain files and 1 new test file. The other 47 are unproven would-skips.
    - The 26 come mostly from adapters that import `hono` itself: its `exports` point at `dist/`, which is build output and not in git. The rest are `bun:test` (an unknown scheme) and one non-literal `import()`.
    - Planning `HEAD~10` → `HEAD` selects all 161: the release commit bumps the version in the root `package.json`, which every file depends on (its nearest `package.json`, and a global input).
    - hono's own Vitest config uses projects with extglob includes, so discovery without a `trommel.config.json` also counts adapter and runtime tests that hono runs elsewhere.

## 25. The walking skeleton in CI (day 10)

- **Context.** Day 10 puts the plan → matrix → shards → gate slice into CI on this repository, in shadow mode, with the map kept in `actions/cache` (roadmap §4 and §5, architecture §5.3 and §5.4, [HANDOFF.md](HANDOFF.md) §7). Until the runner plugin and `trommel run` arrive (M3), a shard needs some other way to run an exact file list. ADR-0004 rules out Vitest's positional filters, which match substrings.
- **Decision.**
  - **`.github/workflows/trommel.yml`** runs on pull requests, pushes to `main` and merge groups, alongside `ci.yml`, which still runs the whole suite on every OS and Node version. Its jobs:
    - **`plan`** restores the map, runs `trommel plan --mode shadow --static --map .trommel/map` from source, and writes `matrix`, `count` and the job summary.
    - **`test`** is a matrix of shards from the plan, skipped when `count` is 0. Each shard runs `npx vitest run` with its file list.
    - **`trommel-gate`** always runs (`if: always()`). It passes only if `plan` succeeded and every shard succeeded, or the shards were skipped because `count` was 0.
    - **`map`** runs only on pushes: `trommel graph --out .trommel/map/map.json`, then `actions/cache/save` under `trommel-map-<sha>`.
  - **Finding the map.** `plan` restores with key `trommel-map-<sha>` and `restore-keys: trommel-map-`, so a pull request gets the newest map saved on `main`. If no cache matches, the CLI's run-all fallback applies.
  - **Plan and map share one Node version** (`NODE_VERSION`, 26) and one runner image. The map records the runtime and platform as `e:` nodes that every test depends on, so a mismatch would mark every test affected.
  - **Exact file lists, until M3.**
    - The shard passes `TROMMEL_TEST_FILES`, a JSON array of repository-relative POSIX paths, and `vitest.config.ts` makes it the `include` (`scripts/lib/test-files.ts`).
    - Each path is glob-escaped: what tinyglobby, Vitest's globber, escapes, plus `!`, `+` and `@` everywhere.
    - `exclude` is emptied, so nothing can drop a listed file.
    - A list that is invalid, or that names something that is not a file, fails the shard loudly. Uncertainty means run: a shard must never run fewer files than its plan.
  - **`trommel.config.json`.**
    - `sharding.max` is 3: the 29 test files split round-robin into 3 shards.
    - One `inputs.declared` rule: `packages/cli/src/**` affects `packages/cli/test/cli.test.ts`. That test runs the CLI as a child process, by path, which the static graph cannot see. Core changes reach the CLI sources through their imports, so one rule covers both packages.
  - **Global inputs avoid `new URL(…, import.meta.url)`.** The resolver reads it as an import it cannot resolve (§11 of the hand-off). In `vitest.config.ts`, which every test depends on, that would mark every test affected on every change. Both new files use `import.meta.dirname` instead.
  - **Not yet:**
    - `trommel-gate` is not a required check. That is a branch-protection setting for Ojas to decide ([HANDOFF.md](HANDOFF.md) §10).
    - The gate is a shell step until `trommel gate` exists.
    - Shards are round-robin, not duration-balanced; LPT planning (§3.8) needs recorded durations.
- **Evidence.**
  - **Discovery matches Vitest.** With no `projects` in the config, `trommel plan` finds the same 29 files as `vitest list` under `vitest.config.ts`.
  - **Run-all fallback.** With no map, `trommel plan` exits 0, writes `count=29` and 3 shards, and the summary says it could not use a map.
  - **A past fix, re-planned.** A map built at the parent of `a4a1f3d` (a fix in `packages/core/src/git/git.ts`), planned at `a4a1f3d`, selects 9 of 27 test files, with why-paths. One of the 18 would-skips was `cli.test.ts`, which drives `git.ts` through the CLI, hence the declared rule.
  - **A probe on this branch.** A throwaway commit adds one line to `git.ts` on top of this branch, made with `git commit-tree` so no branch moves. Planned against this branch's map, it selects 10 of 29, `cli.test.ts` among them, through `g:declared:packages/cli/src/**`.
    - Before the switch to `import.meta.dirname`, the same probe selected all 29, through the uncertain `vitest.config.ts`.
    - After it, the map has 18 uncertain files, all of them lexer fixtures that are data.
  - **The file-list mechanism.** `scripts/test/test-files.test.ts` covers parsing, escaping, and two end-to-end `vitest list` runs:
    - one through this repository's `vitest.config.ts`;
    - one over names such as `a[1]`, `b(x)`, `!f`, `g+(h)` and `i@(j)`, plus `l*`, `m?` and `n|o` off Windows, each with an unlisted twin that the unescaped name would match as a glob.

    Mutants that skip escaping, or escape only brackets, fail both end-to-end runs. A config that ignores the list fails the first.
  - **In CI (done when, met 2026-11-13).**
    - **No map yet.** #13's run 43435242836 missed the cache, ran all 29 files in shards of 10, 10 and 9, and the gate passed. The Windows job then caught a test-only path bug: `os.tmpdir()` is an 8.3 short path there.
    - **Map cached.** The merge's push run 43435914996 built the map in 153 ms (1,464 nodes, 2,804 edges) and cached it as `trommel-map-f065f80…`, 39 KiB.
    - **Shadow summary.** #14's run 43479358998 restored that map. Static reachability would run 11 of 29 test files, each with a why-path, and skip 18 (unproven), as the local dry run predicted.

## 26. A directory named by `new URL(…, import.meta.url)` is a dependency

- **Context.** The lexer records `new URL(spec, import.meta.url)` as a `url` record, so assets next to a module are dependencies. When `spec` named a directory (`'.'`, `'..'`, `'./fixtures/'`), the resolver found no file and reported it as unresolved ("not found"), which made the file uncertain: every test reaching it always ran.
  - Day 10 hit this in `vitest.config.ts`, a global input, where it would have selected every test on every change (entry 25).
  - On honojs/hono it made test files uncertain whose only problem was a fixtures directory.
  - The same pattern written as `import.meta.dirname` was invisible altogether, so the stricter treatment fell only on one spelling.
- **Decision.**
  - **A directory URL** depends on every file below it, since the code may read any of them. The resolution's targets are those files, recorded as a glob over `<dir>/**` (`g:glob:<dir>/**`), so a file appearing there changes the glob's hash. `'..'` up to the repository root gives `**`, every file.
  - **Directory names are glob-escaped.** The dialect has no escape character, so `escapeGlob` writes `*`, `?` and `[` as one-character classes, `{` as a one-option brace, and a leading `!` as a class.
  - **A missing target** is recorded as a directory that may yet appear (a `d:` node), as for imports.
  - **Symlinks and submodules below the directory.** A symlink to a file is followed, and both count. A symlink to a directory or out of the repository, or a submodule, leaves the URL unresolved: what the code could read below it cannot be listed.
  - **Selection (L1).** An added file that a glob of the map matches no longer escalates its package. It shows in Δ as that glob's changed hash, which selects exactly its dependents, like a new module's probes. This covers directory URLs, `import.meta.glob`, `inputs.global` and declared inputs. A new file no glob matches still escalates.
  - **The engine stays `trommel-static-1`.** The planner never re-resolves at H: it trusts the map's edges and only recomputes node hashes, whose definitions did not change.
    - An old map read by the new planner selects what the old engine would have.
    - A new map read by an old planner uses the same glob dialect, and escalates more, not less.
    - So `ENGINE` changes when hash definitions or the reading of a map change, not when the builder becomes more precise.
  - **Code that walks out of the directory** (`new URL('.', import.meta.url)` and then `../src`) reads files this does not record. Like any `fs` read, that is why every would-skip stays unproven until records exist (M2/M3).
- **Evidence.**
  - **Resolver examples:** a file, a directory with or without a trailing slash, `'.'`, the root, `app/[slug]`, a symlink to a file, symlinks to a directory and out of the repository, a missing path and a path outside the repository.
  - **Evidence-completeness property.** It now also runs over `url` records, with directory specifiers added. It caught a mutant that dropped the "may yet become a directory" record: an absent target that became a directory changed the result unseen.
  - **`escapeGlob` properties:** 2,000 pairs of paths built from glob characters. The escaped glob matches exactly its path, and with `/**` exactly the path and what is below it, never as an exclude.
  - **Selection examples:** the importer is not uncertain; a file changing below the directory selects it with a why-path; a file appearing selects it with no escalation; a new file outside any glob still escalates; the directory appearing selects it through `d:`.
  - **7 hand mutants were all caught:** no escaping; no "may yet become a directory"; no glob; symlinks not checked; files not targets; the L1 exemption dropped; every added file exempt.
  - **On hono** at `f6fbaf02`, uncertain files fall from 45 to 44. Nodes rise from 3,288 to 3,377 and edges from 13,543 to 14,453.
    - `adapters/deno/test/serve-static.test.ts` now depends on `adapters/deno/test/**`.
    - `build/declaration-emit.test.ts` depends on its fixtures directory, and on `**` through `new URL('..', import.meta.url)`, which names the repository root.
  - **On this repository**, `vitest.config.ts` keeps `import.meta.dirname`. A root-directory URL in a global input would now be a dependency on every file, which still selects every test on any change.

## 27. The foundation review, and seven ADRs corrected in place (2026-11-13)

- **Context.** Before M2 starts writing records, Ojas asked for a read-only review of the architecture, the ADRs, the roadmap, the threat model and the merged code. ADRs can be corrected in place only until 2026-11-16 (entry 1).
  - The review is [docs/research/2026-11-foundation-review.md](docs/research/2026-11-foundation-review.md). It read `main` at `b5d5a54`, before day 10 (entry 25) and the directory-URL fix (entry 26) merged.
  - Its verdict: the foundation is sound enough to build M2 on, if seven contracts are corrected before records exist. It has 3 critical, 4 high, 8 medium and 7 low findings (C1–C3, H1–H4, M1–M8, L1–L7).
- **Decision.** Ojas approved the seven ADR corrections on 2026-11-13. Each ADR's status line names the findings behind it.

  | ADR | What changed | Findings |
  |---|---|---|
  | 0003, graph nodes | Environment components are record attributes, not nodes. Resolution hubs (`r:` for one resolved path, `c:` for one directory's config chain) are node kinds. Provenance is a bitmask. `u:` is an uncertain file | C3, M1, M3 |
  | 0004, selection unit | The runner, not Trommel, decides what a test file is. `trommel run` also runs every discovered file the plan does not mention. A plan that knows no tests runs the command unfiltered | C2 |
  | 0005, safety criterion | A record is self-contained: closure as (node, hash) pairs, digest, environment, engine and recorder versions, completeness flags, time. Validity is base-free. The environment is compared in the job that runs the test. Capture has three scopes (test file, worker, run), and the runner reports its effective configuration. Uncertain nodes and unmapped inputs override a record | C1, C3, H1, H4 |
  | 0009, SMAP | A container with a section table and a trailer; three layers (snapshot, static graph, records); one provenance byte per edge; forward adjacency only; UTF-16 key order; chunking defined in M5 | C3, M2, M4 |
  | 0012, trust lanes | Three lanes: evidence, pull request, untrusted. Only runs of reviewed code change shared state. A pull-request run is evidence for its own pull request only, whoever its author is | H2 |
  | 0014, flake decisions | An observation counts toward shared state only on inputs the default branch has had, or together with a flaky failure from the default branch or a second pull request. A burst of flips in one job is an environment incident | H3 |
  | 0021, Lite mode | The cache trust model, from GitHub's documented scoping rules. Keys carry the format version and the environment cell. Only the map job has `cache-mode: write`. The map names its origin. Proofs are unsigned | M5 |

- **What this settles.**
  - **Entry 16, provenance width:** one byte per edge with three bits defined, as the code already has it. ADR-0009 no longer says 2 bits.
  - **Entry 17, probe-edge volume:** exact hub nodes. Measured at 10,000 files, probes are 84% of the 684,501 edges and 91% of the 106,390 nodes. A hub's evidence depends only on its path or directory, never on the importer, so nothing is lost. Not built yet.
  - **The day-9 `u:` rule** (entry 23): every uncertain file counts as changed in every plan. It is now in ADR-0005, and it stays past M3 unless a record carries resolution evidence for that importer. The exemptions of new modules and of glob-matched new files from L1 (entries 24 and 26) are sound only under this rule.
  - **The day-9 lockfile rule** (entry 23): the review recommends confirming that an unparseable lockfile escalates to L3 only when it changes. The code is unchanged, and the confirmation is still Ojas's ([HANDOFF.md](HANDOFF.md) §10).
- **How it meets entry 26.** Entry 26 keeps `trommel-static-1` when the builder only becomes more precise. The review asked for a guard that fails when the map of a fixture changes and the engine id does not. ADR-0009 now takes both: a changed golden hash comes with a new engine id, or with a recorded reason why older maps stay safe. Once records exist, ADR-0005 makes a record invalid when the engine or recorder version differs from the planner's.
- **Where the code lags the corrected ADRs.** Nothing below is a live fault: every plan is still shadow-only and every would-skip unproven.

  | The ADR now says | The code today | When |
  |---|---|---|
  | The static map holds nothing about the builder's machine | `e:runtime` and `e:platform` are nodes, so one tree gives different bytes on Linux and Windows | M1, with SMAP v0 |
  | An unmapped input makes every node of its owning package changed; a changed node no test reaches is an unmapped input | L1 forces only tests under the owning package's path; a changed module nothing reaches does not escalate | M1 |
  | Resolution hubs | One edge per probe | M1, with SMAP v0 |
  | SMAP container, snapshot and static layers | Canonical JSON map (entry 23) | M1, week 3 |
  | Self-contained records, three capture scopes, reported configuration, resolution evidence | No recorder yet | M2 |
  | `trommel run` reconciles with the runner's discovery, and checks the shard's environment and tree | Shards run exactly `TROMMEL_TEST_FILES` (entry 25); the plan measures the environment in its own job | M3 |
  | Record layer in SMAP; base-free proofs; the Lite key layout, `cache-mode` and origin check | `trommel.yml` saves `trommel-map-<sha>` and restores by prefix | M3 |
  | Lanes from verified claims | No server | M5 |
  | Observation scoping and the burst guard | No ledger | M7 |

- **Not decided.** These findings are recommendations until Ojas takes them up; the review's §2 has the evidence for each.
  - **M6:** four dependencies the static extractor drops without a `u:` node: a file kind it cannot lex (`.vue`, `.svelte`), a `file:` link dependency, a workspace package shadowed by a nested installed copy, and `createRequire` under another name.
  - **M7:** K1 is ambiguous as written and needs about 300 faulty changes to bound a 1% miss rate; the corpus collector keeps no logs, so it cannot name the test that flaked.
  - **M8:** `generated` rules cannot hash outputs in a plan job that builds nothing; they have to map outputs to inputs.
  - **L1–L7:** map consistency checks, glob node keys, resolver evidence for `ownerDir`, file lists out of the job outputs, `package.json` field hashing, default tracked environment variables.
  - The review's recommendations for [HANDOFF.md](HANDOFF.md) §10 and its nine questions for the owner.
- **Evidence.** All in the review, with the inputs to rebuild each probe.
  - `npm test` at `b5d5a54`: 395 tests in 28 files pass.
  - A synthetic 10,000-file monorepo reproduces the recorded benchmark exactly. A plain binary layout of that map is 2.2 MB against 26.7 MB of JSON, and the reverse index derives from the forward arrays in 2.7 ms.
  - 12 probes of the real `buildStaticMap` and `selectStatic`, built with the `fakeRepo` test helper.
  - GitHub's dependency caching reference, read on 2026-11-13: a pull request's cache is scoped to its merge ref, and only trusted triggers can write the default branch's scope.

## 28. The environment leaves the static map; the engine is `trommel-static-2` (2026-11-14)

- **Context.** ADR-0003 and ADR-0009, as corrected on 2026-11-13 (entry 27), make the static map a function of the tree, the config and the engine only. The code still did what entries 23 and 24 describe.
  - `buildStaticMap` added `e:runtime`, `e:platform` and one `e:env/<NAME>` node per tracked variable, with a DECLARED edge from every test. `selectStatic` recomputed them at the head.
  - The review's probe built one tree with a `linux-x64` and a `win32-x64` environment. The two maps differed, in `e:platform` only. M1's exit criterion is a byte-identical map across OSes.
  - The nodes described the machine that ran `trommel plan`, not the shard that runs the test.
  - This is item 2 of [HANDOFF.md](HANDOFF.md) §1.1.
- **Decision.**
  - **Neither the map nor a static plan knows the environment.** `StaticInput.env` and `HeadState.env` are gone, and so is the `e:` branch of Δ(S,H). A plan is a function of the map, the head tree and the config.
  - **Nothing compares environments until M3.** A change of Node version or OS between the map and the plan no longer selects every test.
    - That loses no safety. Every would-skip is unproven and shadow-only, and the old comparison was made on the wrong machine.
    - ADR-0005 puts the comparison in the job that runs the test. `trommel run` does that in M3.
  - **`environment()` and `envHash()` stay, for the M2 recorder.** They moved to `packages/core/src/environment.ts` and have tests of their own. Nothing calls them yet.
  - **`env.track` is validated and not used.**
    - It joins `generated`, `quarantine` and the other keys that the M1 CLI checks without using (architecture §5.1). Tracked variables belong to a record, so the M2 recorder is their next reader.
    - `Rules.track` is removed, since nothing read it.
    - Changing `env.track` still runs everything once, like any change to `trommel.config.json` (L3).
  - **The engine id becomes `trommel-static-2`.** Entry 26's rule is that the id changes when hash definitions or the reading of a map change. Here the reading changes.
    - **An older map read by this planner:** its `e:` nodes would never change. The plan would ignore a dependency the map declares, and select fewer tests than the engine that built the map.
    - **A new map read by an older planner:** it finds no `e:` node and compares nothing, without saying so.
    - **Cost:** one run-all plan per cached map. The plan gives the cause: the map was built by engine "trommel-static-1", expected trommel-static-2.
    - `MAP_VERSION` stays 1: the fields and their layout did not change.
  - **The golden map** (`packages/core/test/graph/golden.test.ts`) is ADR-0009's cross-OS check, ahead of SMAP v0.
    - It builds the map of an in-memory repository with `fakeRepo` and pins the SHA-256 of its canonical JSON. `ci.yml` runs it on Ubuntu with Node 22, 24 and 26, and on Windows with Node 22.
    - **The engine id is pinned next to the hash.** A change to the hash is reviewed like a snapshot: it comes with a new engine id, or with an entry here saying why older maps stay safe to plan from.
    - **The fixture has every node kind the builder gives today:** files with modes `100644`, `100755` and `120000`, absent paths, directory listings, the workspaces set, an `import.meta.glob`, a directory URL, global and declared inputs, npm packages with a missing dependency, and two uncertain files. Two file names sort differently by UTF-16 code unit and by code point, and one is above U+FFFF.
    - Two more assertions say what a failure means before anyone compares hashes: the node count per kind, and the uncertain files and provenance values present.
    - Resolution hubs and SMAP v0 will each change the hash. Each then has to answer the engine question.
  - **A lint rule keeps the machine out.** Under `packages/core/src/{graph,lex,lockfile,resolve,select}`, ESLint rejects the `process` global and imports of `node:os`, `node:process` and `environment.ts`.
    - The golden map catches a dependency on the OS or the Node version, because CI varies both. It cannot catch an environment variable.
    - `core/src/git` is left out: it runs git.
  - **Superseded in earlier entries:** the `e:` node kind and its DECLARED edges (entry 23); recomputing `e:` nodes in Δ(S,H) (entry 24); "plan and map share one Node version" (entry 25); the first row of entry 27's table of where the code lags.
- **Evidence.**
  - **Same bytes on two systems, before any CI run.** The fixture's map hashes to `7ec52403…5c7fb7` on Windows 11 (x64, Node 26.4) and on Ubuntu under WSL (x64, Node 22.22). That Ubuntu's Node is built without TypeScript support, so it ran a type-stripped copy of the same sources. Entry 30 renamed the engine id, which moved the pinned hash to `6ef757a6…d14aa1` and changed no other byte.
  - **10 hand mutants, all caught.**
    - By the golden map and `static.test.ts`: an `e:platform` node with an edge from every test; an `e:runtime` node with no edge.
    - By the golden map: the engine id set back to `trommel-static-1`.
    - By lint: `static.ts` reading `process.platform`; `static.ts` importing `environment.ts`; `plan.ts` importing `node:os`.
    - By `environment.test.ts`: the patch version kept in `runtime`; an unset variable read as empty; `envHash` returning the value; `environment()` ignoring the process it is given.
    - By `config.test.ts`: `env.track` passed through to the rules.
  - **`trommel graph` on this repository** at `16c58fa` emits no `e:` node. The map goes from 1,465 nodes and 2,807 edges to 1,463 and 2,749: two nodes, and two edges for each of 29 tests.
  - **The synthetic 10,000-file repository** goes from 106,390 nodes and 684,501 edges to 106,388 and 683,501. `bench/static-graph.ts` runs without an environment; its recorded timings were not measured again.
  - **An older map.** A map of this repository relabelled `trommel-static-1` gives a run-all plan with exit 0 and the cause above.
  - **The soundness property** of entry 24 still passes its 2,000 runs. Its oracle never looked at the environment.
  - 449 tests in 31 files pass. Lint, typecheck and the zero-dependency check are clean.

## 29. Unmapped inputs follow the graph, and a changed node that no test reaches escalates (2026-11-14)

- **Context.** ADR-0005, as corrected on 2026-11-13 (entry 27), calls two things unmapped inputs: a changed file that is not a node, and a changed node that no test reaches. Every node of the owning package then counts as changed. The code still did what entry 24 describes.
  - L1 forced only the tests whose path lay under the owning package. In the review's probe 1, a changed `packages/db/migrations/001.sql` forced `packages/db`'s tests and left the api test that imports `db` a would-skip.
  - A changed module that no test reached selected nothing. On this repository that was how `packages/cli/src/cli.ts` went unseen until entry 25 declared it by hand.
  - `parseMap` accepted a `u:` node with no entry in `uncertain`, and plans seeded only the entries (review finding L1).
  - This is item 1 of [HANDOFF.md](HANDOFF.md) §1.1. Ojas chose on 2026-11-14 to escalate by default rather than only report (§10, question 9).
- **Decision.**
  - **A changed node that no test of the map reaches is an unmapped input.**
    - Reach is judged in the map's graph from the map's tests, not H's, so a deleted test reaches its own node and does not escalate.
    - Every node kind counts: files, directory listings, globs and packages. A lockfile bump of a package that no test imports (eslint, for one) escalates the root and runs everything. That is the review's probe 4: a runner preset named only in config.
    - A `u:` node is never a change. It is a seed of every plan regardless (entry 23), and counting it here would escalate every uncertain fixture on every plan.
  - **The owning package is the deepest workspace member that holds the path, or the root.** `Resolver.packageOf` reads the members from `workspaces` or `pnpm-workspace.yaml`, named or not.
    - Entry 24 used the nearest `package.json`. That is right for module resolution, which keeps using `ownerDir`, and wrong here: a fixture repository with its own `package.json` became a package with no tests. On this repository's history, `5da6cc9` modified `packages/core/test/fixtures/resolve/misc/_expected.json`, which `resolver.test.ts` reads through `fs`. The old planner escalated `packages/core/test/fixtures/resolve/misc` and forced no test. The new one escalates `packages/core`.
    - A `package.json` that is no workspace member (a fixture, a `type` marker, a tool folder) does not start a package. A workspace list that cannot be read gives no members, so everything belongs to the root.
    - A glob has no path of its own, and its matches can lie anywhere, so an unreached glob belongs to the root.
  - **L1 seeds the graph.** Every node whose path is the package directory or below it counts as changed: files, listings, `u:` nodes and install locations. A test reached only through them is forced, with the L1 cause and a why-path that ends inside the package. This is a superset of the old rule, since each test's own node lies under its package.
  - **`inputs.ignore` covers both kinds of unmapped input, by path**: a file's path, a listing's directory, a package's install location (`node_modules/eslint`). A glob cannot be ignored. The plan JSON and the summary list every path it exempted (`ignored`), so nothing escalates or disappears without a line in the summary.
  - **Every `u:` node seeds the plan**, and `parseMap` rejects a `u:` node without causes and causes for a node that is not `u:`.
  - **This repository's `inputs.ignore`** is the default list plus `bench/**`, `scripts/check-*.ts` and `eslint.config.js`. Benchmarks, the CI guards' entry points and the lint config are read by no test; the guards' logic in `scripts/lib/` is tested and stays mapped. The declared rule of entry 25 stays: a core change reaches `cli.test.ts` only through it, because core's own tests reach core's nodes.
  - **The engine stays `trommel-static-2`** (entry 26's rule). The map's bytes and the meaning of every field are unchanged; the planner only escalates more. An older map read by this planner selects at least what the old planner did. The golden hash of entry 28 does not move.
  - **Not done here:** the review's DECLARED edge from every test to its runner's package node. Vitest is reached through the tests' own imports on this repository, and an unreached runner package now escalates instead of being missed.
  - **Superseded in earlier entries:** L1 as "every test under the owning package (the nearest `package.json` at H)" (entry 24); the second row of entry 27's table of where the code lags.
- **Evidence.**
  - **Examples** in `plan.test.ts`: probe 1 across workspace packages, with why-paths; a fixture `package.json`; an unreached module in a package and at the root; an unreached package and an unreached glob; `inputs.ignore` over all three kinds, with `ignored`; a deleted test; an uncertain file that nothing reaches; a map whose `uncertain` was emptied. `packageOf` has examples of its own, nested members and an unreadable workspace list included. `forwardReach` has a 2,000-run property against the closure oracle of `graph.test.ts`.
  - **16 hand mutants, all caught:** reach judged from H's tests; `u:` nodes counted as changes; the nearest `package.json` as owner; L1 forcing only tests under the scope; ignore not applied to unreached nodes; unreached globs skipped; packages without a path; the unreached rule removed; seeds only from causes; both `parseMap` checks dropped; the shallowest member winning; unnamed members dropped; `forwardReach` following dependents; the report without the through-path or the ignored list.
  - **The soundness property** of entry 24 still passes its 2,000 runs. The new rules only add selections.
  - **This repository's last 70 non-merge commits**, each planned from a map of its parent, with the old planner and the new one on the same map. Of 1,597 possible test-file runs:

    | Planner | Unreached rule fires | Selects more than the old one | Runs everything | Test files selected |
    |---|---|---|---|---|
    | Old | — | — | 15 commits | 483 (30%) |
    | New, default `inputs.ignore` | 5 commits | 6 | 17 | 551 (35%) |
    | New, this repository's `inputs.ignore` | 3 commits | 4 | 11 | 416 (26%) |

    - With the repository's list, the rule fires on `packages/cli/src/cli.ts` and `main.ts` (two commits from before entry 25's declared rule) and on `tools/corpus/src/main.ts`. Each escalates its own package and adds 2 or 3 tests. The fourth commit that selects more is `5da6cc9`, the fixture above.
    - `bench/**` also takes four commits out of the run-all set. Each added a `bench/results/*.json` file, which is not a node, so the old L1 escalated the root.
    - The review estimated 14 of 70 at `b5d5a54`, counting commits that touched one of 16 unreached modules. This window ends 23 commits later, and three things keep the rule quieter than that. Entry 25's declared rule now reaches the CLI sources. An added module is not in the map, so it never fires the rule (it is exempt from L1 as in entry 24). And a commit that escalates to L3 stops before L1.
    - No commit in the window changed `package-lock.json`, so the package rule has no history here.
  - 473 tests in 31 files pass. Lint, typecheck and the zero-dependency check are clean.

## 30. The name is Trommel (2026-11-14)

- **Context.** The project was built under the codename SIEVE, and entry 4 left the final name to M9. "Sieve" was never available: the npm name `sieve` is taken, Sieve Labs is an existing company, SIEVE is an NSDI'24 cache-eviction algorithm, and Sieve is the RFC 5228 mail-filtering language. Ojas asked to settle the name now, before M2 writes the first record and before anything is published.
- **Decision.**
  - **The name is Trommel.** A trommel is a rotating drum sieve, so the project keeps its metaphor. The GitHub organisation is `trommelci`, holding `trommelci/trommel` and `trommelci/trommel-corpus`. The npm organisation is `trommel`, and the packages are `@trommel/*`, still `"private": true` until the first publish. Ojas registered both organisations on 2026-11-14.
  - **Every identifier is renamed, not only the prose:**

    | Was | Is |
    |---|---|
    | SIEVE, Sieve (prose, `SieveMap`, `SieveConfig`, `Sieve-Protocol`) | Trommel (`TrommelMap`, `TrommelConfig`, `Trommel-Protocol`) |
    | the `sieve` command | `trommel` |
    | `@sieve-ci/*`, `sieve-monorepo` | `@trommel/*`, `trommel-monorepo` |
    | `sieve.config.json`, `.sieve/map` | `trommel.config.json`, `.trommel/map` |
    | `SIEVE_*` environment variables | `TROMMEL_*` |
    | `.github/workflows/sieve.yml`, job `sieve-gate`, cache key `sieve-map-<sha>` | `trommel.yml`, `trommel-gate`, `trommel-map-<sha>` |
    | engine id `sieve-static-2` | `trommel-static-2` |
    | `ojassug/sieve`, `ojassug/sieve-corpus` | `trommelci/trommel`, `trommelci/trommel-corpus` |

  - **The old name stays only where it names something else**: the npm package `sieve`, the NSDI'24 algorithm and RFC 5228 (architecture §8.1 risk 10 and §9 item 9), plus this entry and the README's naming note. Earlier entries and the other documents now use the new names, also for things that existed under the old ones (cache keys, engine ids, run summaries). This table maps them back.
  - **The engine id changes, and the map format does not.** The golden map's pinned hash moves from `7ec52403…5c7fb7` to `6ef757a6…d14aa1` (entry 26's rule: a moved hash comes with a new engine id). Putting `sieve-static-2` back into the new bytes gives the old hash exactly, so the engine id is the only byte that changed. Entry 28's cross-OS evidence therefore carries over.
- **Consequences.**
  - **One run-all plan per branch after the merge.** A map cached as `sieve-map-*` is not restored under the new key prefix, and an old map would fail the engine check anyway. The first push to `main` after the merge caches a `trommel-map-*` map.
  - **Moving the repositories, in order.** The corpus repository's `collect.yml` calls `trommelci/trommel/.github/workflows/corpus-collect.yml@main`, and that only resolves once the main repository is `trommelci/trommel`. Ojas renames and transfers both repositories first, and then the two rename PRs merge: this repository's, and the one in the data repository that changes `README.md`, `collect.yml` and `docs/verification.md` to match `tools/corpus/corpus-repo` (the templates check compares them byte for byte). GitHub redirects the old URLs, so links and PR numbers stay valid.
  - **Answered here:** architecture §8.3 question 2 (the name and npm scope) and question 3 (the org: `trommelci`, before M6); HANDOFF §10 question 4.
- **Evidence.** A trademark screen on 2026-11-14, not legal clearance. A formal check stays on M10.
  - **USPTO** (tmsearch.uspto.gov): no live TROMMEL mark in Nice classes 9 or 42.
  - **TMview** (EUIPO, UKIPO, WIPO and the national offices; 165 results): no live plain TROMMEL mark for software. The live marks in classes 9 and 42 are compound words (softTrommel washing machines, Trommelflex cable drums) or mining equipment (The Trommel Shop, in Australia and India).
  - **Products and packages:**
    - No software product uses the name. CERT/CC's TROMMEL firmware-triage script has been dormant since 2020.
    - npm `trommel` and the `@trommel` scope, crates.io and Homebrew were free.
    - PyPI `trommel` is an unrelated data-cleaning library.
  - **Ruled out:**
    - Tamis: tamis.app is a live French application-security product.
    - Alibi: USPTO registration 6689301, Seldon, classes 9, 35 and 42.
    - Weir, Idem, Sequent, Lacuna, Riffle and Searce: live marks in classes 9 or 42.
    - Probity: two active 2026 developer tools.
  - 473 tests in 31 files pass, with the re-pinned golden hash. Lint, typecheck and the zero-dependency check are clean.

## 31. The roadmap has no dates or commit budgets (2026-11-14)

- **Context.** The roadmap gave every milestone its weeks, its dates and a commit count: 640 commits over 26 weeks at about 25 a week, from Mon 2026-11-16. Other documents repeated the figures: "week 1" for the collector, "week 3" for SMAP, K1 on 2027-01-24, the pace row and risk 6 in architecture.md, and ADRs 0001, 0019 and 0020. Implementation started five days early (entry 1), so the calendar already disagreed with the work. Ojas asked to drop the dates and commit counts and keep only the milestones and what is left in them: being ahead or behind, or how many commits a milestone takes, doesn't matter; what each milestone has to deliver does.
- **Decision.**
  - **A milestone has a scope and exit criteria, and no dates or commit budget.** It is done when its exit criteria are met. The milestones keep their order, and the cut list, the K1 gate at the end of M4 and the pivot plan are unchanged.
  - **Removed:**
    - from [roadmap.md](docs/roadmap.md): the weeks, dates and commits columns, the total, the start date, the first steps' dates and commit count, K1's date and "if behind" on the cut list. Its header now says what is left in M1;
    - from [architecture.md](docs/architecture.md): the pace row (now this rule), risk 6 (now the scope), K1's date, "launch slips" in K3, "week 1" and "week 3";
    - "month 1", "week 8" and "week 17" from [threat-model.md](docs/threat-model.md) §2.4, which now names M1, M3 and M7;
    - the weeks from [README.md](README.md), [HANDOFF.md](HANDOFF.md), [bench/TARGETS.md](bench/TARGETS.md), [bench/README.md](bench/README.md) and [bench/CORPUS.md](bench/CORPUS.md);
    - the pace and commit figures from ADRs 0001, 0019 and 0020, corrected in place, which is still allowed before 2026-11-16. No decision changed.
  - **Kept, because none of them is a schedule:**
    - the roadmap's day numbers, which name M1's first ten steps and their branches (`m1/d09-cli`);
    - K1's threshold. TARGETS.md is pre-registered, and only the gate's date went;
    - the 4 clean shadow weeks before enforcement (M7, architecture §3.10, the threat model). That is an evidence window, and when to enforce is still open (HANDOFF §10 item 5);
    - K2's 7 days to root-cause an escape, the collector's daily cron and its backlog estimates;
    - the date until which ADRs may be corrected in place (2026-11-16), a rule about decisions, not about the plan;
    - dates that record when something happened.
  - **Records keep their wording.** Earlier entries in this log, and the dated reports in `docs/research/`, still say "week 1" or "week 3". Read "week 1" as the start of M1, and "week 3" (SMAP, the pnpm and yarn parsers) as later in M1.
- **Evidence.** A search of every Markdown file outside `docs/research/` for weeks, months, month-and-day dates, commits per week and commit counts. Every match left is in the "kept" list above, is part of a past entry here, or is not about the plan: CORPUS.md's R3 and M4's "≥200 commits" count commits of the repositories Trommel replays, Node's end-of-life dates are Node's, and "fell behind" or "behind an interface" are ordinary words.

## 32. Resolution hubs: `r:` and `c:` (2026-11-14)

- **Context.** ADR-0003, as corrected on 2026-11-13 (entry 27), makes resolution hubs node kinds. The code still recorded every probe as its own edge from the importer, as entries 17 and 23 describe.
  - The review measured probe evidence at 84% of the edges and 91% of the nodes of a 10,000-file map (its finding M3). Entry 17 had left the cost open, with per-directory "probe groups" as the lever.
  - On this repository, each file's own config chain was most of it: imports carry their extensions, but every file had an edge to each absent `tsconfig.json` and `package.json` above it.
  - This is item 3 of [HANDOFF.md](HANDOFF.md) §1.1. The review's finding L3 belongs with it: a leading-slash path, a bare import's root mocks and a leading-slash glob resolve against the importer's package root, and `resolve()` recorded nothing about how that root was found. Only the file's own config edges covered it, and a hub refactor would have dropped that cover.
- **Decision.**
  - **Two hub kinds**, each worked out once per resolver and shared by every importer:
    - `r:<path>`: what resolving that path probed. That is the exact path, the TypeScript source for a `.js` name, every extension, the directory with its package.json entry, and `index` with every extension. It depends on the path alone (`Resolver.probePath`).
    - `c:<dir>`: the tsconfig chain that governs files in that directory, and the nearest package.json at or above it, with every miss on the way up. It is the evidence `fileConfigs` returned for any file in that directory.
  - **A package directory's entries are sub-hubs.** `r:lib/pkg` links to `r:lib/pkg/main.js` and `r:lib/pkg/index`, because each is resolved as a path of its own. A cycle of `main` fields used to overflow the stack. It now ends at the hub still being worked out, and makes the result uncertain ("resolution cycle").
  - **A hub's hash covers which candidates exist; its edges carry what they hold.** The hash is SHA-256 of the canonical JSON of what the hub recorded itself: targets, absent candidates, configs, each probed directory with its listing hash, sub-hubs, reason and uncertainty. The hub has edges to the targets and configs that exist, so an edit to one changes that file's `f:` node and not the hub. **An absent candidate is no node at all.**
  - **The listing of a probed directory stays in the hash.** For an existing directory its own probes already cover every candidate, so this is wider than it has to be. It keeps exactly what the `d:` node gave: a file added to `src/d/` still selects the importers of `./d`. Narrowing it is a precision change, for later and with evidence.
  - **A hub that found only its own path, as an existing file, is linked as that file.** For `import './b.ts'` the importer's edge goes to `f:src/b.ts`. That file's hash changes whenever the path stops being exactly that file: when it is edited, deleted, turned into a symlink or directory, or hidden below a new symlink. A symlink whose target is missing keeps its hub, since the target may appear.
  - **An importer has one edge per hub**, plus edges for the evidence outside every hub: the workspace lookup (`g:workspaces`, `package.json`, `pnpm-workspace.yaml`), root mock listings, a workspace package's own package.json and its `exports` targets, URLs, globs and `__mocks__`. Every lexed file also has one edge to its own `c:` hub.
  - **`Resolution` still lists everything it recorded**, so its meaning is unchanged. It adds `hubs` and `direct`, the part outside the hubs. A property checks that `direct` plus every hub's evidence, followed through sub-hubs, gives back exactly the full lists.
  - **L3 is fixed.** Wherever the resolver uses the importer's package root (a leading slash, root mocks, a `#` import, a leading-slash glob), it now includes the importer's `c:` hub, whose package.json lookup is the same walk. The hub's tsconfig plays no part in that lookup, so an unreadable tsconfig does not make those imports uncertain. A bare import still is, as before: its `paths` are unknown.
  - **The plan recomputes hubs at H, and only when a listing changed.**
    - With `Resolver.hub(key)` over the head, it compares each hub's hash with the map's.
    - Nothing a hub's hash covers can change without a listing changing. A file that appears, vanishes or changes kind changes its directory's listing (entry 12), and the hash otherwise holds only names and listing hashes.
    - A config's contents can still change what a hub probes, but that config is one of the hub's edges, and its own node has changed.
    - So a plan for a change that only edits files recomputes no hub.
  - **An added file that a changed hub now finds is seen, not unmapped.** Before, it was a ⊥ node of the map. Now it is a target or config of the recomputed hub. L1 does not fire for it, and the hub's change selects the importers. This matters for files that are not modules: a new `src/b.json` beside `./b`, or a new `src/tsconfig.json`.
  - **Hubs have paths for L1.** An unreached changed hub escalates the package its path or directory lies in, and an escalated package seeds its hubs as well as its files.
  - **The summary hides the hubs between two files.** They only say that one file imports the other; the plan JSON keeps them. A hub at the end of a why-path is named for what it stands for: "resolution of `src/b`" or "configs of `src`".
  - **The engine becomes `trommel-static-3`** (entry 26's rule: the reading of a map changes). An older planner would never recompute a hub, and would miss a probe that appears. The new planner rejects an older map, which costs one run-all plan per cached map, with the cause given. `MAP_VERSION` stays 1: the fields and their layout are unchanged.
  - **The golden map** gains a package directory (`src/vendor/`, entry `main.js`), so its bytes pin a hub with a sub-hub and an inlined exact entry. Its hash moves from `6ef757a6…d14aa1` to `d648c838…806811`, with the new engine id. It has 68 nodes (7 `c:`, 3 `d:`, 28 `f:`, 5 `g:`, 6 `p:`, 17 `r:` and 2 `u:`), where the fixture without its two new files had 214.
  - **Superseded in earlier entries:**
    - entry 17's "every missing one an absent (⊥) node" and "any path probed as a directory is a `d:` node", for the probes now inside a hub, and its "cost, still to measure";
    - entry 23's edges from the importer to every absent path, `d:` directory and config, and to the file's own configs;
    - the third row of entry 27's table of where the code lags.
- **Evidence.**
  - **Tests.** Hubs in `resolver.test.ts`: the shared hub, a package directory with sub-hubs, the `c:` hub, uncertainty, the four L3 cases, the cycle, and the split property over 400 random repositories for static, URL and mock imports.
    - The evidence-completeness property now draws package.json files, so the package root moves, and has two more leading-slash specifiers. Before the fix it failed: adding `a/package.json` changed what `/x` resolved to.
    - `static.test.ts` pins hub edges and hashes, the inlined exact file and the dangling symlink. `plan.test.ts` covers probes that appear, non-module files and configs that appear, an unreached hub, and a symlink whose target appears.
    - The soundness property of entry 24 still passes its 2,000 runs. Its oracle shares no graph code and never knew how the builder factors edges.
  - **22 hand mutants, all caught.** Two survived the first pass and gained a test each: an unreadable tsconfig not making a bare import uncertain, and inlining a hub that has absent probes, which matters for a dangling symlink.
    - In the resolver: hub evidence not merged, or not marked as coming from a hub; a hub's reason or uncertainty dropped; the package-root lookup not recorded; no cycle guard, or a cycle that is not uncertain; the direct evidence keeping hub probes; the `c:` hub dropping package.json misses.
    - In the builder: never inlining; the hash without listings or without absent candidates; no edge to the file's `c:` hub, to sub-hubs or to configs.
    - In the planner: hubs never recomputed; files or configs that a changed hub finds not counted as seen; hubs without a path for L1.
    - In the report: hubs kept between files.
  - **This repository's last 70 non-merge commits**, each planned from a map of its parent, by `main`'s CLI and by this one. The selections are identical on all 70: 592 of 1,753 possible test-file runs, with the same L1 causes. Each map has about a third of the nodes and edges: at `f75e6ac`, 1,466 nodes and 2,790 edges become 514 and 1,044, and 263 KB becomes 142 KB.
  - **The synthetic 10,000-file repository**, measured the same day with `main`'s benchmark and with this one ([bench/README.md](bench/README.md)):

    | | Nodes | Edges | Map | CLI cold | Plan, an edit | Plan, a file added |
    |---|---|---|---|---|---|---|
    | `main` at `f75e6ac` | 106,388 | 683,501 | 26.7 MB | 2.5 s | 0.84 s | — |
    | With hubs | 20,107 | 145,041 | 7.1 MB | 1.8 s | 0.18 s | 0.36 s |

    - 9,520 `r:` and 520 `c:` hubs replace 86,802 absent files and 9,541 absent directories.
    - The review inferred about 100,000 edges. The rest are each importer's edge to its hub and each hub's edge to its target.
    - A plan where a file was added recomputes all 10,040 hubs, which costs 0.19 s more than one where a file was only edited.
  - **The golden map's bytes match on two systems before CI:** `d648c838…806811` on Windows 11 (x64, Node 26.4), and on Ubuntu under WSL (x64, Node 22.22), run there from a type-stripped copy as in entry 28.
  - 500 tests in 31 files pass. Lint, typecheck and the zero-dependency check are clean.

## 33. SMAP v0: the container, the snapshot layer and the static layer (2026-11-15)

- **Context.** [ADR-0009](docs/adr/0009-smap-binary-map-format.md), as corrected on 2026-11-13 (entry 27), makes the map a binary container with a snapshot layer, a static layer and, from M3, a record layer. The code still wrote the canonical JSON of entry 23.
  - This is item 4 of [HANDOFF.md](HANDOFF.md) §1.1, the last of the four M1 items that change what a map contains. M1's exit criteria name it: "byte-identical SMAP across OSes".
  - The ADR fixes the model and leaves the bytes to the builder. The design, with the approaches that were weighed, is [docs/superpowers/specs/2026-11-14-smap-v0-design.md](docs/superpowers/specs/2026-11-14-smap-v0-design.md); Ojas approved it on 2026-11-14.
  - It lands in two pull requests. **This entry is the first: the codec. Nothing calls it yet.** `trommel graph` still writes the JSON map and `trommel plan` still reads it. The cut-over is the next pull request.
- **Decision.**
  - **SMAP v0 is a serialization of `TrommelMap`, and nothing more.** `encodeSmap(map)` gives the bytes. `decodeSmap(bytes)` gives back the same map, a `Graph` built straight from the adjacency section, and the content address of each layer. The builder, the node model and the planner's rules are untouched, so the JSON map is the oracle for every test.
    - The other way considered was a new in-memory model read lazily from the bytes, with the planner rewritten against it. A plan takes 0.18 s at 10,000 files against a 1 s target, and M3 reshapes the planner around records anyway.
  - **The bytes are specified in [docs/smap-format.md](docs/smap-format.md),** with a test vector walked through byte by byte. In short: a header (magic, format, hash algorithm, engine id), a table of 16-byte entries, the section bodies and a SHA-256 trailer. `SNAP` is the snapshot layer. `META`, `KEYS`, `EDGE`, `HASH`, `GLOB`, `TEST` and `UNCT` are the static layer.
  - **One map has one encoding, and the decoder accepts no other.** Varints are in their shortest form, keys and paths strictly ascending, shared prefixes the longest possible, edge targets ascending and gap-coded, sections in a fixed order with no gap. So a file that decodes re-encodes to the same bytes, and a content address means "the same map". The one exception is an optional section the decoder does not know, which it skips.
  - **A hash is stored only where a plan cannot derive it.**
    - Not stored: `f:` (the blob id and mode are in the snapshot), `d:` (the listing is in the snapshot) and `u:` (the SHA-256 of its causes, which are stored).
    - Stored: every other kind, which today means `g:`, `p:`, `r:` and `c:`. **ADR-0009 listed "packages, globs and uncertain causes"; it is corrected in place to name the hubs.** A hub's hash depends on what its configs held at the base, and a plan in a depth-1 checkout cannot read those blobs.
    - A stored hash is absent, a SHA-256 as 32 raw bytes, or any other text. The third form is for package hashes: npm integrity strings, `link:` targets, or a version and a URL (entry 18).
  - **The encoder refuses a map whose derived hashes do not follow from its snapshot.** "The static graph is a function of the tree" (ADR-0003) is now a check at the point where a map is written, and it is what makes the round trip exact.
  - **Text is UTF-8, with an unpaired surrogate written as the three bytes of its code point.** ADR-0009 said "UTF-8"; it is corrected in place.
    - The lexer decodes escapes (entry 14), so `import './\uD800x'` gives the hub key `r:src/\uD800x`. The JSON map holds it as an escape. Plain UTF-8 would turn it into U+FFFD, and two different keys could become one.
    - A surrogate pair is always the four-byte form, so the encoding stays unique. Git paths cannot hold an unpaired surrogate; keys, glob patterns and uncertain causes can.
    - A leading U+FEFF is kept. `TextDecoder` drops it unless told otherwise, and a test pins that.
  - **Each layer has a content address:** the SHA-256 of the format, the hash algorithm, the layer number and the layer's sections with their table fields. The static layer's also covers the engine id. The snapshot layer's does not, so one tree has one snapshot layer under every engine. Addresses are derived from the file, never stored in it. Nothing uses them before M3.
  - **The engine id stays `trommel-static-3`,** which is entry 26's question answered. The builder gives the same graph: the pinned SHA-256 of the fixture's canonical JSON, `d648c838…806811`, did not move. The reading of a graph did not change either. The container has its own format number, and after the cut-over no plan crosses the change: an older planner cannot read a SMAP file, and the new one will not read a JSON map.
  - **The format number is 0.** The record layer will be new sections, not a new format. [smap-format.md](docs/smap-format.md) §7 says which number moves for which change.
  - **Smaller calls,** none of them in the ADR:
    - Each table entry has a `layer` byte, so a layer's address can be computed without knowing any tag.
    - `META` repeats the root tree, so a static layer names the snapshot it was derived from, and a mismatched pair is refused.
    - `config` is stored although the tree holds the file. `buildStaticMap` takes it as an input, and the round trip gives back what went in.
    - A mode is the varint of its octal number, which holds any mode a tree object can, where a five-value code would need an escape.
    - Provenance is one run of bytes at the end of `EDGE`. It is long runs of one value, and the decoder copies it into the graph in one step.
    - The magic follows PNG's (`\x89SMAP\r\n\x1a`), so a tool that treats the file as text damages it at once.
    - A map with an empty edge list (`{'f:x': {}}`) is refused. A decoded map never has one, so accepting it would break the round trip. The builder never makes one.
    - Every failure of the decoder is a `MapError`, worded as the reason after "the map is invalid:". The encoder throws `SmapEncodeError`.
  - **Around the codec.**
    - `Graph.fromForward` builds a graph from its names and forward arrays and derives the reverse index by counting. `GraphBuilder.build` is left as it is, so it stays an independent oracle for it.
    - `mapIndex` (the base snapshot of a map as a `TreeIndex`) and `objectTypeOf` (the object type a mode stands for) were private to the planner.
    - `packages/core/src/smap/` joins the lint rule of entry 28 that keeps `process`, `node:os` and `environment.ts` out.
    - `.gitattributes` marks `*.smap` binary.
    - The test helpers `fake-tree.ts` and `fake-repo.ts` can make SHA-256 ids.
  - **The golden files.** [smap-format.md](docs/smap-format.md) §6 has the values.
    - Vector 1 is a map written by hand that uses every section. `smap.test.ts` assembles its 460 bytes from hex, field by field, so the encoder is checked against the specification and not against itself.
    - Vector 2 is the golden repository of entry 28. Its file is committed as `packages/core/test/fixtures/smap/golden.smap` (3,779 bytes), and `smap/golden.test.ts` pins its length, its SHA-256 and both layer addresses, next to the engine id and the format number. It has a path above U+FFFF, sorted by UTF-16 code unit.
    - Vector 3 is a small SHA-256 repository.
    - **The JSON pin stays** in `graph/golden.test.ts`. It pins the builder; the new pins cover the encoding. When one file fails and the other does not, that says which side moved.
- **Evidence.**
  - **Tests.** 717 pass in 36 files, where there were 500 in 31. Lint, typecheck and the zero-dependency check are clean.
    - `smap/bytes.test.ts` (60), `smap/container.test.ts` (45), `smap/smap.test.ts` (91), `smap/golden.test.ts` (7) and `smap/fuzz.test.ts` (10); plus `Graph.fromForward` against the builder on 1,000 random graphs, and `mapIndex`.
    - **Round trip,** on 300 random maps that the builder makes from random repositories: the decoded map has the same canonical JSON, re-encoding gives the same bytes, and the decoded graph equals `mapGraph(map)` in all six CSR arrays.
    - **The generator is checked too.** A test asserts that those 300 maps include both object formats, a key with an unpaired surrogate, every lockfile state, an absent package, a symlink, a gitlink, an uncertain file and a config. It failed at first: the surrogate line had been written with the character itself, which UTF-8 encoding had already turned into U+FFFD.
    - **Refusals:** 47 ways a file is refused, 40 by changing one section of vector 1 and 7 by changing its section table; and 25 ways a map is refused by the encoder.
  - **Fuzzing.** Each input is refused with a `MapError`, or decodes to a map that re-encodes to exactly those bytes. No other error escaped.
    - Every prefix of vectors 1 and 2, with and without a recomputed trailer: 8,414 inputs, all refused.
    - Every single-byte change to vector 1 with the trailer recomputed: 109,140 inputs.
    - 3,000 random edits to vector 2; 6,000 inside one section with the table rebuilt, since an insert in the file never reaches a section reader; and 3,000 random section bodies.
    - A count of 2³² − 1 is refused at each of the seven places a count is read, before anything is sized by it.
  - **80 hand mutants, all caught.** 14 in the primitives, 16 in the container, 5 in the graph helpers, 39 in the codec, 3 in the allocation checks and 3 against the golden pins.
    - One survived its first pass and gained tests: bytes left over at the end of `SNAP`. Every section now has that test.
    - The fuzz tests alone, with every other test file left out, catch 30 of 40 dropped decoder checks. The other ten need several coordinated bytes (a SHA-256 in the string form, a surrogate pair as two surrogates) or are masked by a later check, and each has a targeted test.
  - **Found by the tests while they were being made to pass:** `ByteWriter` evaluated `this.buffer` before the call that could replace it, so a write that grew the buffer went to the old one.
  - **Size.** The golden fixture is 3,779 bytes as SMAP and 10,559 as canonical JSON. The 10,000-file numbers come with the cut-over, when the benchmark writes SMAP.
  - **The same bytes on two systems before CI:** all three vectors give identical lengths, hashes and layer addresses on Windows 11 (x64, Node 26.4) and on Ubuntu under WSL (x64, Node 22.22), run there from a type-stripped copy as in entry 28.

## 34. The map on disk is SMAP: the cut-over (2026-11-15)

- **Context.** Entry 33 built the SMAP v0 codec with no caller. This is the second pull request of the design ([docs/superpowers/specs/2026-11-14-smap-v0-design.md](docs/superpowers/specs/2026-11-14-smap-v0-design.md) §8): the CLI, the workflow and the benchmark move to SMAP, and the JSON reader goes. It finishes item 4 of [HANDOFF.md](HANDOFF.md) §1.1.
- **Decision.**
  - **`trommel graph --out <file>` writes a SMAP file. Without `--out` it prints the same map as canonical JSON.** The JSON is the view a person reads, and `>` writes it to a file. There is no `--format` flag: nobody needs SMAP on a terminal. The summary line on stderr says which was written and how many bytes.
  - **`trommel plan --map <dir>` reads `<dir>/map.smap`** and hands the decoded graph to `selectStatic`, which takes it as an optional fourth argument and builds the graph itself without one. A plan no longer parses JSON or rebuilds the CSR arrays.
  - **The file is `.trommel/map/map.smap`.** It is in the same directory as before, so the cache path in `trommel.yml` does not change. Nor does the cache key: its layout is M3's work under ADR-0021.
  - **`parseMap` and its 14 tests are removed.** After the cut-over nothing reads a JSON map, and a second reader of untrusted input with no caller is a liability.
    - Each refusal it made has a counterpart in the decoder: not JSON is "not a SMAP file"; the map version is the format number; the engine, the object format, a missing field, an edge to a missing node, a bad provenance, a test that is not a node and a malformed snapshot entry each have their check.
    - Two have none because SMAP cannot write them: a `u:` node without causes, and causes for a node that is not `u:`. `UNCT` holds one entry per `u:` node, in id order.
    - `MapError`, `mapGraph` and `mapIndex` stay. `mapGraph` is the oracle for the graph the decoder gives. `MAP_VERSION` stays as the version of the in-memory model and of its JSON.
  - **What a plan does with a map it cannot use is unchanged:** it runs every test, exits 0 and gives the cause. The causes now read "no map at .trommel/map/map.smap", "it is not a SMAP file", "its trailer is not the SHA-256 of its contents", or the engine mismatch of entry 28.
  - **The cost is one run-all plan per branch,** until a push to `main` caches a SMAP map. This change's own pull request is one of them. A cache saved before holds only `map.json`, which is "no map" to the new planner. An older planner on a branch that restores a new cache finds no `map.json` and also runs everything.
  - **`@trommel/core` exports the container functions** (`decodeContainer`, `encodeContainer`, `layerAddress` and the layer numbers), for the CLI's tests and for the tools that will read layers.
  - **Superseded in earlier entries:** entry 23's map file ("canonical JSON at `.trommel/map/map.json`") and its reader; entry 25's `trommel graph --out .trommel/map/map.json` in the workflow.
- **Evidence.**
  - **Tests.** 712 pass in 36 files: 726 before the reader's 14 went. Lint, typecheck and the zero-dependency check are clean.
    - `cli.test.ts`, end to end against a throwaway repository: the file starts with the SMAP magic and decodes to the map of HEAD; two builds of one revision are byte-identical; the JSON on stdout is the canonical JSON of the decoded file.
    - Eight fallbacks, each exiting 0 with every test planned and the cause in the plan, the summary and stderr: no map, a file that is not SMAP, a JSON map under the new name, an empty file, a file cut short, a file cut inside its header, a directory with only a stale `map.json`, and a map built by another engine.
    - A directory with both files reads `map.smap` and ignores the stale `map.json`.
    - `plan.test.ts`: a plan from the decoded map and graph equals a plan from the built map, and a graph with one edge removed selects otherwise, so the graph handed in is used and not rebuilt.
  - **4 hand mutants, all caught:** the plan ignoring the decoded graph, the plan still reading `map.json`, `--out` writing JSON, and stdout left empty.
  - **This repository's last 70 non-merge commits,** each planned from a map of its parent, by the CLI on `main` at `b2453f3` with a JSON map and by this one with a SMAP map. On all 70 the tests that would run, the why-path of each affected test and the escalations are identical: 640 of 1,973 possible test-file runs, 13 commits with an L1 escalation and no fallback. The 70 maps come to 9.81 MB as JSON and 3.26 MB as SMAP.
  - **The synthetic 10,000-file repository** ([bench/README.md](bench/README.md)), against the numbers of entry 32 on the same machine:

    | | Map | CLI cold | Writing the map | Plan, an edit | Plan, a file added |
    |---|---|---|---|---|---|
    | JSON map (entry 32) | 7.07 MB | 1.8 s | 0.08 s | 0.18 s: parse 0.06, select 0.12 | 0.36 s |
    | SMAP | 1.11 MB | 1.8 s | 0.09 s | 0.09 s: decode 0.05, select 0.04 | 0.24 s |

    - The map is 6.4 times smaller: 1,110,846 bytes against 7,069,025.
    - Decoding checks the trailer and every section, and gives the CSR graph. The select step no longer rebuilds it, which was half of its time.
    - On this repository the map is 48,609 bytes against 149,855.
  - **Not yet seen in CI:** `trommel.yml` with the SMAP map. Its first run on this change should show the run-all fallback with "no map at .trommel/map/map.smap", and the first push to `main` after the merge should cache a `map.smap`. Check both, as §7 of the hand-off did for day 10.

## 35. An external review of SMAP v0 (2026-11-15)

- **Context.** After entries 33 and 34, Ojas had SMAP v0 reviewed by Gemini in Antigravity, read-only, on `main` at `1b7abba`. It confirmed that the tests pass, that the golden hashes hold, and test vector 1 ([docs/smap-format.md](docs/smap-format.md) §6.1) byte by byte by hand. It reported four findings. All four are fixed here, and none changes a byte of the format or anything a user would notice.
- **Decision.**
  - **1. The section count was not checked before use.** `decodeContainer` read the count and built the table from it at once, while §5 of the specification says every count is checked against the bytes left before anything is sized by it. The reviewer rated this Important. It is graded Minor here: the count is a u16, so at most 65,535 entries are ever made, and a file too short for them already failed with "ends early". It is a matter of conformance, not of safety. The decoder now refuses a count whose 16-byte entries the bytes left cannot hold: "it lists 65535 sections, more than the file can hold".
  - **2. The specification did not say that an edge list is never empty.** `encodeSmap` refuses a map that gives a node an empty edge list, because a decoded map never has one. §4.3 now says so: a node with no outgoing edge has degree 0 and no entry in the map's edge table.
  - **3. The specification did not say why `format` is 0 and the map's `version` is 1.** §2 now says that `format` numbers the file format, and that `version` (`MAP_VERSION`) numbers the in-memory model and its canonical JSON and is not stored in the file. This is as intended (entry 34).
  - **4. `npm run lint` scanned `.claude/` and `.superpowers/`.** ESLint does not read git's excludes, so in the main checkout it linted other sessions' worktrees under `.claude/worktrees/`, with over a thousand errors, and scratch files under `.superpowers/`. Both are now in `ignores` in `eslint.config.js`, in a commit of its own since it is outside SMAP.
- **Evidence.**
  - **Tests.** Still 712 in 36 files: the row "a section count the file cannot hold" in `container.test.ts` now expects the new message. It failed before the check was added, and again with the check removed by hand. Lint, typecheck and the zero-dependency check are clean.
  - **The format did not move.** No golden hash in `test/smap/golden.test.ts` or `test/graph/golden.test.ts` changed, and vector 1 is still 460 bytes.

## 36. pnpm and yarn lockfile readers (2026-11-15)

- **Context.** Until now a pnpm or yarn lockfile was `unparseable`, so any change to one escalated to L3 and ran every test. The design ([docs/superpowers/specs/2026-11-15-pnpm-yarn-lockfiles-design.md](docs/superpowers/specs/2026-11-15-pnpm-yarn-lockfiles-design.md)) reads all three formats into one resolved model, so that a bump of one package selects only the tests that reach it. This is the first of its two pull requests: the readers, with no caller. The cut-over to the builder and the planner is the second, and the engine stays `trommel-static-3` until then.
- **Decision.**
  - **One model, three readers.** `parsePnpmLockfile`, `parseYarnBerryLockfile` and `parseYarnClassicLockfile` each give a `ResolvedModel` (importers, entries, pnpm's own document) or an `Unparseable`. `lockfileFromModel` turns a model into the `Lockfile` interface: `p:pnpm:` and `p:yarn:` nodes, lookups, and name nodes `p:<kind>:<name>@*`. Each node's hash covers its outgoing edges. All of this is exported from `@trommel/core`.
  - **A strict YAML subset, written for these two formats** (`lockfile/yaml.ts`, 7.1 of the spec). Block mappings, scalar sequences, plain, single- and double-quoted scalars, and one-line flow collections nested to 8 levels. Anchors, aliases, tags, block scalars, tabs in indentation, duplicate keys and odd indentation are refused, each naming its line. One pass, an explicit stack for block depth, and recursion only in flow collections, which the limit bounds. Block mappings may nest 64 levels (`BLOCK_DEPTH`, where pnpm needs about 6), and deeper is refused with its line, because hashing the model recurses through what a reader copies: a pnpm `resolution` nested 2,000 levels deep overflowed the stack in `lockfileFromModel` (found by the whole-branch review). Every scalar is a string. A hostile file cannot reach a prototype: keys live in `Map`s, and the pnpm reader copies data with `defineProperty`.
  - **Fields the graph does not need are read past,** not validated: `cacheKey`, `languageName`, `linkType`, `bin`, `engines`, `os`, `cpu`, the importers' `specifier` and the rest. A reader that refused what it never uses would break on every new field a package manager adds.
  - **What is refused,** by `Unparseable` with the line or the reason: an unknown format (pnpm `lockfileVersion` other than `'9.0'`, Berry `__metadata.version` other than 8 and 10, classic without `# yarn lockfile v1`); YAML outside the subset; a duplicate key; a pnpm snapshot with no `packages` entry; a dependency with no version; a Berry entry with no `resolution`; a resolution or a descriptor that appears twice; more than two pnpm documents, or a first one that is not pnpm's own; a name listed twice in one classic block, or in two fields with references that resolve differently; merge-conflict markers, which no subset accepts, and which are named by line. `modelProblem` refuses an id that contains `@*` or is `#env`, an importer directory that is `.` or starts or ends with `/`, and a reference to an entry that does not exist (ruling R5): such an id would collide with a name node, and every reader calls it before returning.
  - **A reference the lockfile does not resolve points at the name node,** and does not refuse. A lockfile that breaks its own format's invariants is refused. One whose references legitimately leave it is read: zod's peers on its own workspace package, prettier's `resolutions` redirect.
  - **A root lookup that is not a node follows its name once the lockfile knows the name.** For `p:npm:node_modules/<N>` outside `nodes`, `hash()` and `dependencies()` answer with N's name node when an importer declares N or an entry has that name, and with nothing otherwise.
    - **Why:** the builder makes that key, with hash ⊥, for a bare import of a name the lockfile does not know (spec §6.4, case 3). When the importing file also resolves N to a file of the repository, through a root `__mocks__/N` or tsconfig `paths`, it is not uncertain, so the key is how a plan sees N arrive.
    - **Found by the whole-branch review:** before this, a test reaching such a file could be skipped when N first appeared through another workspace package, where npm's shadow rule runs it.
  - **Berry workspace entries are importers,** not entries, and their descriptors are links. Classic yarn has no workspace data of its own, so its reader takes a `ClassicWorkspace` (importers from the members' `package.json`, and the workspace package names). A declared name with no entry that is a member is a link.
  - **Totality is a tested property.** For each reader, 2,000 seeded mutations of every fixture (a cut, a deleted, duplicated or swapped line, a replaced character, or a block emptied under its key) give a model or `unparseable`, and nothing is thrown. 10,000 nested `[` are refused by the depth limit, and a 1 MB single-line value reads in one pass.
- **Evidence.**
  - **Tests.** 896 pass in 42 files, where there were 712 in 36 before. Lint, typecheck and the zero-dependency check are clean, and both golden hashes are unchanged.
    - `yaml.test.ts` (43), `model.test.ts`, `pnpm.test.ts` (26), `yarn-berry.test.ts` (23), `yarn-classic.test.ts` (36) and `fuzz.test.ts` (13).
    - Fixtures are small hand-built files: two pnpm shapes, Berry 8 and 10, and classic.
  - **Five real lockfiles, read with no refusal** (benchmark in [bench/README.md](bench/README.md), recorded in [bench/results/2026-11-15-lockfile-win32.json](bench/results/2026-11-15-lockfile-win32.json)):

    | Sample | Format | Bytes | Entries | Importers | References | Unresolved | Median of 5 |
    |---|---|---|---|---|---|---|---|
    | hono | pnpm | 332,558 | 1,075 | 9 | 1,522 | 0 | 10.7 ms |
    | zod | pnpm | 433,789 | 1,276 | 9 | 2,700 | 5 | 10.5 ms |
    | prettier | Berry | 364,006 | 1,027 | 1 | 1,795 | 1 | 7.8 ms |
    | es-toolkit | Berry | 583,970 | 1,647 | 5 | 2,659 | 0 | 15.9 ms |
    | excalidraw | classic | 481,747 | 1,331 | 0 | 2,667 | 0 | 9.9 ms |

    - The five unresolved in zod are its peers on its own workspace package. The one in prettier is `remark-parse` redirected to `trim` by `resolutions`. Excalidraw is read with an empty `ClassicWorkspace`, so its importer count is 0.
    - zod has 1,276 snapshots, where its `packages` section has 1,275 keys: peer variants share a base.
  - **78 hand mutants, all caught.** 10 in the YAML subset, 20 in the model, 23 in the pnpm reader, 9 in the Berry reader, 15 in the classic reader and 1 in the fuzz test.
    - **Three survived their first pass and gained tests:** the tab check in the YAML subset (the first test used two tabs, so the odd-indentation check masked it); the peer suffix cut at the first `(` anywhere, not the first after the version's `@`; and a four-space line outside a block in classic yarn.
    - **A fourth survived the fuzz test itself.** With the Berry check that a top-level value is a map replaced by a cast, so that a scalar value made `value.get` throw a `TypeError`, 2,000 runs passed. `fc.double` was drawing almost only values near 0, so every "random" line was the first one. Fractions now come from `fc.integer`, and the same mutant fails on its first counterexample, a cut at 0.67.
    - The soundness mutants of the model are the three that matter: an entry hash that drops its dependencies, a name-node hash that drops its dependents, and a `locate` that walks up to an ancestor importer.
    - **The whole-branch review's two fixes add 10 more, all caught by this branch's tests.** Five are for the block limit: removed, off by one either way, the wrong line, a limit of 2,000. Five are for the root-lookup rule: removed from `hash()`, removed from `dependencies()`, applied to unknown names, known only through a declaration, and applied to non-root lookups.
  - **Not done here:** nothing calls the readers, so no plan changes. Corpus lockfiles (spec 9.4) and the replay of this repository's commits are the cut-over's evidence.

## 37. pnpm and yarn lockfiles are parsed: the cut-over (2026-11-16)

- **Context.** Entry 36 built the three readers with no caller. This is the second pull request of the design ([docs/superpowers/specs/2026-11-15-pnpm-yarn-lockfiles-design.md](docs/superpowers/specs/2026-11-15-pnpm-yarn-lockfiles-design.md) §10): one lockfile interface for the builder, the planner and `trommel diff`, SMAP's new lockfile kinds, and the engine `trommel-static-4`. Until now any change to a pnpm or yarn lockfile ran every test (L3). It finishes the first item of [HANDOFF.md](HANDOFF.md) §8, except the corpus check, which waits on Ojas (below).
- **Decision.**
  - **One interface for every lockfile** (spec §8.1). The builder, the planner and `trommel diff` ask a `Lockfile` for its `nodes`, a node's `hash` and `dependencies`, and where a bare import goes (`locate`). They no longer ask which format they have. A lockfile state is `parsed`, `unparseable` or `none`.
    - npm is adapted with no change to its nodes or edges (`npmLockfile`). That includes the ⊥ nodes of names a package declares and npm did not install.
  - **Detection.** `detectLockfile` now reports `pnpm-lock.yaml` and `yarn.lock` as lockfiles to read. A `yarn.lock` whose text holds `# yarn lockfile v1` is classic; any other is Berry.
    - What a reader refuses (entry 36) is `unparseable` as before, so a change to it is still L3. That covers pnpm before 9.0 and Berry before 8. bun stays unparseable, now with the reason "bun lockfiles are not parsed", and so does more than one lockfile.
  - **Classic yarn's workspace** is read from the snapshot:
    - The importers are the root and the members `Resolver.workspaces()` finds. Each declares the names in the `dependencies`, `devDependencies` and `optionalDependencies` of its own `package.json`. When two fields name one package, the later field wins.
    - A member whose `package.json` cannot be read, or has a dependency field that is not an object, makes the lockfile unparseable: "<dir>/package.json cannot be read".
  - **The builder** adds every node and edge of the lockfile, whatever its kind (spec §8.2). A bare import goes where `locate` says (spec §6.4):
    - the lookup of the file's own workspace package, when that package declares the name;
    - else the name's name node, added with its hash and edges the first time a file uses it;
    - else today's ⊥ node, and the file is uncertain.

    `map.lockfile` is `{kind, path}`, and `trommel graph` prints it so.
  - **SMAP** (spec §8.4, [docs/smap-format.md](docs/smap-format.md) §4.1 and §4.4).
    - `META` gains lockfile kinds 3 (pnpm), 4 (yarn Berry) and 5 (classic yarn), each followed by the lockfile's path. Kinds 0 to 2 keep their bytes, and the format number stays 0.
    - Entry, name-node and `#env` hashes are SHA-256, form 1. A lookup's hash is text, form 2: the entry id, `link:<dir>`, or `<name>@*` when its reference is unresolved.
  - **The engine is `trommel-static-4`** (spec §8.6). Maps of pnpm and yarn repositories have new nodes, and the engine id, not the format number, keeps old planners and new maps apart. Both golden hashes moved with the engine id and with nothing else:
    - the fixture's canonical JSON, from `d648c838…806811` to `e66292fe…03739d`. A diff of the two texts differs only in `engine`;
    - `golden.smap` is still 3,779 bytes. It changed at byte 28, the last character of the engine id, and in its 32-byte trailer.
  - **The planner compares hashes, with no new rule per format** (spec §8.3):
    - **Recomputed nodes.** Every `p:` key of the map is recomputed from the head lockfile's `hash(key)`, else ⊥. That covers lookups, entries, name nodes and `#env` alike (ruling R6). Recomputing only `p:npm:` keys would miss a bump that moves only an entry or a name node.
    - **npm's shadow rule stays npm's** (spec §6.3). It runs only when the head lockfile is npm's. pnpm and yarn lookups are `p:npm:` keys too, and without the guard a member's new lookup of typescript would mark the root's lookup changed and escalate the root.
    - **A lockfile that changes kind or path is L3.** The cause names both sides as `<kind> <path>` (ruling R7), so a move from Berry to classic, or from yarn to pnpm, runs everything once. A pnpm or yarn lockfile that was deleted is L3 too.
    - **Ruling R8:** a map whose lockfile was unparseable, against a head where the same path now parses, is L3, for npm too. Before, the two sides had the same path and the plan went on. It follows spec §8.3, since the kind changed, and it costs one run-all plan when a lockfile first becomes readable.
    - **One npm cause string changed.** "the lockfile changed from package-lock.json to npm-shrinkwrap.json" now reads "the lockfile changed from npm package-lock.json to npm npm-shrinkwrap.json". Levels, selections and why-paths are unchanged.
    - **`inputs.ignore`** matches an entry or a name node as `node_modules/<name>`, the pattern that already matches its lookup at the root, and `p:pnpm:#env` as `pnpm-lock.yaml`. So ignoring an eslint bump stays one pattern.
    - **pnpm's own document** is a changed node that no test reaches, so a change to it escalates the root (L1, entry 29), as spec §6.8 says.
  - **`trommel diff`** gives the `p:` keys added, changed and removed between two parsed lockfiles of one kind (`diffLockfiles`, spec §8.5). A ⊥ hash is a hash like any other, and each list is sorted.
    - Between kinds, or when either side is not parsed, it gives each side as `<kind> <path>`, `<path> (unparseable: <reason>)` or `none`, and "package changes are only computed between two lockfiles of one kind".
    - **For npm the output changes.** Keys carry their `p:npm:` prefix, and the ⊥ nodes of missing names are listed. Before, the lists held install locations without the prefix, and only installed ones.
  - **The soundness property of spec §9.2** is `test/select/lockfile-soundness.test.ts`, with its generator and oracle in `test/select/install-tree.ts`.
    - **The generator.** A universe of five names, each at two versions with up to two dependencies; in Berry, a third of the versions have one peer. Three importers declare random versions, and three tests import one to three names. H is S after one or two edits: a declaration bumped, added or removed, a dependency re-pointed, a second version brought in, or a package re-published with new content.
    - **Four layouts,** 700 runs each: pnpm's isolated layout, Berry's `node-modules`, Berry's Plug'n'Play, and classic yarn hoisted. A small hoister in the test places the hoisted installs, and writers write each install's lockfile and `package.json` files. In the generated pnpm and Berry repositories a declaration lives in the lockfile alone, so every edit is lockfile-only.
    - **The oracle** walks the placed install as Node does, or as Plug'n'Play does, and gives the (entry, content) pairs each test loads. It never reads a lockfile and never calls `locate`, so a wrong lookup shows as a miss.
    - **The assertion:** every test whose loads differ is selected, except the two residual cases of spec §6.4 (below), which are counted. Two checks keep a run from passing vacuously: S's map records the expected lockfile kind, and the plan has no L3.
  - **The known gaps,** each in [HANDOFF.md](HANDOFF.md) §11:
    - **Second-order hoisting moves** (spec §6.4). Hoisting can move a copy for a reason two or more steps away. Then a file can load another copy of a name its own workspace package does not declare, or an unmet Berry peer found by position can reach another copy, while no input of that name's node changes (ruling R9). M2's records, which see the file a test loaded, close both.
    - **Classic yarn's peers** (spec §6.7). The lockfile does not record them, so they are not edges.
    - **Phantom dependencies,** found by the whole-branch review and not yet decided (HANDOFF §10 item 17). A package that requires a name it does not declare, and finds it by hoisting or through pnpm's `.pnpm/node_modules`, has no edge to it. npm has the same gap, and M2's records close it.
    - **The name node's precision cost** (spec §6.4, "What case 2 costs"). On a pnpm monorepo whose tests import a root-declared vitest, a bump of a `@vitest/*` package reruns those tests. Reading pnpm's `node-linker` would win it back (spec §11).
  - **Rulings R9, R10 and R11, awaiting Ojas's confirmation.** They change which misses the property tolerates. They were made during the build, within his decision that second-order hoisting moves are a known gap (spec §12). *(2026-12-11, entry 60: Ojas confirmed R10. R9 and R11 are superseded by entry 45, after which the property tolerates no miss.)*
    - **R9:** the property first failed on Berry's `node-modules` layout, 0 to 3 times in 700 runs. A workspace edit re-hoisted a package whose peer its parent does not provide, so Node found another copy of the peer by position, and the peer's name node did not change. That is the same mechanism as the residual, so the exemption gained a second case: an unmet Berry peer found by position, with its name node unchanged. Spec §6.4, §6.7 and §9.2 were corrected in `49dc20e`. An exact fix would make the peer depend on the whole hoisting layout, which is approach C of the spec.
    - **R10:** the test's hoister keeps a peer that the parent provides visible from the package, as Yarn guarantees and spec §6.7 relies on. Without that, seed 2 failed on an install Yarn never writes. Installs with a cycle of provided peers, of any length, cannot be placed and are skipped. That was about 3% of the Berry `node-modules` draws, measured before the review's fix round changed how peers are provided. The review's fix round then modelled all three ways Yarn provides a peer: from a dependency of the parent, from the parent itself, and forwarded from the parent's own peer.
    - **R11:** one exemption for both cases. A differing item is exempt when every path from the test to it crosses an exempt edge: an import of a name the test's own workspace package declares at neither S nor H, or, in Berry's `node-modules` layout, an unmet peer found by position, each with its name node unchanged. A test exempt only by a mix of the two is counted as "mixed". Seed 8 failed on such a mix before it.
  - **Two fixes from the whole-branch review** of both branches (`7685dc6..8dee3d9`), made on the readers' branch and merged in:
    - **YAML block nesting is limited to 64 levels** (`BLOCK_DEPTH`, entry 36). A pnpm `resolution` nested 2,000 levels deep, a 4.0 MB file, was read, and `lockfileFromModel` then overflowed the stack hashing it. `trommel plan` caught the error and ran everything, but `trommel graph`, which is the map job on `main`, and `trommel diff` exited 1. Deeper nesting is now a refusal that names its line, so such a lockfile is `unparseable`.
    - **Case 3's ⊥ node follows the name node once the name is known** (spec §6.4), found by the whole-branch review. A bare import that the resolver also maps to a file, through a root `__mocks__/N` or tsconfig `paths`, is not uncertain, and its edge goes to `p:npm:node_modules/N` with hash ⊥. When N became known at H only through a non-root importer or an entry, that key was none of the head lockfile's nodes, so `hash` gave undefined, the plan read ⊥ again and saw no change. In classic yarn, `bar` (declared by `packages/b`) gaining a dependency on `foo`, while `packages/a` imports `foo` under a root mock, selected only `b.test` and skipped `a.test`, though a hoisted install now puts `foo` at the root. npm's shadow rule selects both. Now `hash` and `dependencies` answer for a root lookup that is not a node with N's name node when the lockfile knows N, as `locate` defines knowing, and as before when it does not.
  - **Superseded in earlier entries:**
    - entry 18's "pnpm, yarn … are reported as `unparseable`", and its diff of install locations;
    - entry 24's "lockfiles that cannot be parsed (pnpm, yarn, bun, npm v1)", which now means bun, npm v1, and pnpm and yarn formats the readers do not know;
    - entry 36's "no caller".
- **Evidence.**
  - **Tests.** 945 pass in 44 files, where entry 36 had 896 in 42. Lint, typecheck and the zero-dependency check are clean.
    - `plan.test.ts` plans a lockfile-only bump in one workspace package for pnpm, Berry and classic yarn, and it selects that package's tests and not the other's. It also covers a transitive bump, a new copy of a root-declared name, `#env`, a change of yarn flavour, a deleted pnpm or yarn lockfile and an ignored eslint bump. For classic yarn and pnpm, it plans the review's case: a name that case 3 left at ⊥ becomes known at H, and the test that imports it is selected.
    - `static.test.ts` maps each format, the classic workspace and its refusals; `smap.test.ts` pins each kind's `META` bytes and round-trips each kind; `lockfile.test.ts` and `cli.test.ts` cover the diff.
  - **The soundness property** passes its 2,800 runs at the default seed, in 6.7 s on the day of the benchmark below. The review, before its fix round, counted 1,905 of the 2,800 runs with no L1 escalation; a run with one proves nothing.
    - The residual counts, in the form undeclared imports only / unmet peers only / only both:

      | Layout | Default seed, 700 runs | Seeds 1 to 50, 35,000 runs |
      |---|---|---|
      | pnpm | 0 / 0 / 0 | 0 / 0 / 0 |
      | Berry `node-modules` | 3 / 1 / 0 | 134 / 31 / 4 |
      | Berry Plug'n'Play | 0 / 0 / 0 | 0 / 0 / 0 |
      | classic yarn | 1 / 0 / 0 | 108 / 0 / 0 |

    - All 51 seeds pass, with no miss of any other kind. In pnpm's isolated layout and Plug'n'Play, which do not hoist, none was counted.
  - **The four mutants of spec §9.2,** in `model.ts`:
    - **M1, an entry hash without its dependencies:** the property fails in every layout, at run 6 in pnpm and classic yarn and at run 16 in both Berry layouts.
    - **M4, a walk up to an ancestor's lookup instead of the name node:** it fails at run 89 in pnpm and at run 22 in both Berry layouts. It passes in classic yarn, because there a declaration lives in the member's `package.json`. Adding or removing a declaration also changes that file, which the test depends on, so the test is selected anyway.
    - **M2 and M3 cannot fail the property,** as spec §9.2 says. Pointing a file straight at an entry (M2) leaves every lookup with no edge in, so any change to a lookup is a changed node that no test reaches and escalates its package (entry 29). That is sound, so the property sees no miss. A name-node hash without its dependents (M3) is read by the exemption itself, so each miss it causes counts as a residual. 11 example tests catch M2 (three in `plan.test.ts`, three in `static.test.ts`, five in `model.test.ts`), and 8 in `model.test.ts` catch M3.
  - **27 more hand mutants,** all caught but one whose code is gone:
    - **2 in npm's adapter.** One survived its first pass and gained a test: the shadow rule counting the ⊥ node of a missing name as a new install location.
    - **18 in the map, SMAP and detection,** among them the case-2 name node not added, `map.lockfile` always npm, swapped kind bytes, every `yarn.lock` read as Berry, classic importers without the members, and an unreadable `package.json` read as declaring nothing. The eighteenth, `trommel diff` without its npm-only guard, survived; that guard was replaced in the same pull request by the one-kind check, whose removal is caught.
    - **4 in the planner:** only `p:npm:` keys recomputed, the shadow rule for every format, `describe` without the kind, and an entry's ignore path taken as its full id.
    - **1 in the test's install:** without the rule that a peer naming the parent is the parent, the two example tests fail, while the property alone exempts the miss as an unmet peer.
    - **2 in `trommel diff`:** the one-kind check dropped, and a ⊥ hash treated as absent.
  - **10 mutants of the review's fixes,** all caught.
    - **5 in the block limit.** Without the limit, the 2,000-level test fails with the `RangeError`. Off by one either way, the opening key's line named instead of the first deeper one, and a limit of 2,000 each fail `yaml.test.ts` or `fuzz.test.ts`.
    - **5 in the root lookup.** Without the new branch of `hash`, both new plan tests fail, and `model.test.ts` too. Without it in `dependencies`, a root lookup followed whether or not the name is known, a name known only through a declaration, and every lookup followed rather than the root's, each fail `model.test.ts`. The plan tests pass with the `dependencies` mutant, since the plan reads only hashes, and the soundness property passes with the `hash` mutant: its imports of a name the lockfile does not know are uncertain, so they always run.
  - **This repository's last 70 non-merge commits,** `307a9b3` to `bacf205`, each planned from a map of its parent by the CLI on `main` at `1b7abba` and by this one (spec §9.3). On all 70 the tests that would run, the would-skips, the why-path of each affected test and the escalations are identical. Escalations were compared by level, scope and cause, with the kind that R7 adds removed, and no cause needed it. In all: 728 of 2,337 possible test-file runs, 11 commits with an L1 escalation, 1 with an L3 (`trommel.config.json` changed, at `7670b43`) and no fallback.
    - Each of the 70 maps differs from `main`'s only in the last character of the engine id and in the trailer: 3,350,720 bytes for the 70, on both sides.
  - **The synthetic 10,000-file repository and this one,** measured the same day and on the same machine with `main`'s benchmark and with this one, twice each ([bench/README.md](bench/README.md)). The numbers match within noise. `main`'s own two runs differ by 0.04 s in decoding and 0.21 s in `buildStaticMap`, more than the two builds differ there. For the cold CLI and the select steps, two runs of one build differ by about as much as the two builds do.

    | | Map | CLI cold | `buildStaticMap` | Decode | Select, an edit | Select, a file added |
    |---|---|---|---|---|---|---|
    | Synthetic, `main` at `1b7abba` | 1,110,846 bytes | 2.52 s, 2.54 s | 2.91 s, 3.12 s | 0.14 s, 0.10 s | 0.08 s, 0.07 s | 0.42 s, 0.35 s |
    | Synthetic, this change | 1,110,846 bytes | 2.55 s, 2.53 s | 2.87 s, 2.92 s | 0.14 s, 0.13 s | 0.06 s, 0.07 s | 0.45 s, 0.37 s |
    | This repository at `bacf205`, `main` | 50,592 bytes | 0.53 s, 0.54 s | 0.11 s, 0.12 s | — | — | — |
    | This repository at `bacf205`, this change | 50,592 bytes | 0.55 s, 0.54 s | 0.10 s, 0.11 s | — | — | — |

    - Both builds give 20,107 nodes and 145,041 edges at 10,000 files, and 552 nodes and 1,286 edges here.
    - The machine was slower than for entry 34, on both sides: the cold CLI took 2.5 s where it took 1.8 s on 2026-11-15. So these rows compare only with each other.
- **Not done.**
  - **The corpus check of spec §9.4. Not done yet: it needs Ojas's approval to clone `honojs/hono` and `excalidraw/excalidraw`.** On each:
    - read every version of the lockfile from the last 12 months, and count and explain each refusal;
    - plan every lockfile-only commit, and count the plans by outcome: a subset selected, L1 at the root with the package that caused it, or anything else.

    Done means no lockfile-only commit escalates to L3 because its lockfile cannot be read, the why-paths of selected tests name the changed packages, and the commits that end in L1 at the root are counted with their causes (spec §9.6). Under entry 29 many will still be L1, for bumps of tools that no test imports; the counts set up the replay's `inputs.ignore`.
  - **Not yet seen in CI.** Expect one run-all plan on each branch until a push to `main` caches a `trommel-static-4` map. The cause is "the map at .trommel/map/map.smap is invalid: the map was built by engine "trommel-static-3", expected trommel-static-4".
  - **No byte check on a second system before CI.** Only the engine id moved in the golden files, and CI runs both golden pins on Ubuntu and Windows.

## 38. `trommel explain`: one test's decision in the static plan (2026-11-19)

- **Context.** `trommel plan` gives each affected test one why-path, a forced test its reason, and a would-skip only its label. Nothing answered a question about one test: which changed nodes it reaches and through what, why it is forced, or whether it depends on a given file at all. The last is what a person asks when a shadow summary lists a would-skip that looks wrong ([HANDOFF.md](HANDOFF.md) §1). [architecture.md](docs/architecture.md) §5.1 lists `trommel explain <test>` as the why-path command, and it is an M1 scope item of HANDOFF §8, not an exit criterion. The design is [docs/superpowers/specs/2026-11-19-trommel-explain-design.md](docs/superpowers/specs/2026-11-19-trommel-explain-design.md).
- **Decision.**
  - **`trommel explain <test> [--to <file|node>] [--map <dir>] [--head <rev>] [--json]`.** `--map` defaults to `.trommel/map` under the repository root, wherever `explain` runs, and `--head` to `HEAD`. A `--map` given is read relative to the current directory, like every other path argument.
    - **Why:** the build read the default from the current directory, as `plan` does, so `explain` run from `packages/cli` said "no map at .trommel/map/map.smap" for a map that was there. The whole-branch review found it.
    - `plan` still reads its default from the current directory: its behaviour and output did not change. Messages and `--json` name the default map `.trommel/map/map.smap`, as before.
  - **It explains the plan's decision and never makes one** (the spec's approach 1). `explain` loads the head and the map with the same two functions as `plan`, `headAt` and `planAt` in `cli.ts`, which moved out of `plan`. `planAt` takes the directory the map is resolved against: `plan` passes the current directory, and `explain` the root for its default map. It calls `selectStatic` and hands the `Selection` to `explainTest` in `core/select/explain.ts`. The verdict (`affected`, `forced` or `would-skip`), a forced test's reason and the plan's own path come from the `Selection` alone, so `explain` cannot disagree with `plan` for the same map, head and config.
    - **Rejected: a selector of its own for one test** (approach 2). It could stop early, but it would repeat the planner's rules for escalations, hubs and lockfiles, and could drift from them.
    - **Rejected: explain output from inside `selectStatic`** (approach 3). It changes the planner, which would then need the 70-commit replay, for no change in selection.
  - **Paths come from one forward search from the test.** `forwardTree(graph, root)` in `core/graph/graph.ts` is a breadth-first search over dependencies with parent pointers, with the tie-break of `reverseReach`: neighbours in ascending id order, first discovery wins. It returns a `Reach`, so `whyPath` gives a shortest chain from the test to any node it reaches.
    - An affected test lists every seed it reaches (a changed node or a `u:` node), sorted by key, each with a shortest path. A `u:` seed carries its causes from the map.
    - The seed where the plan's why-path ends keeps the plan's own path, so the summary and `explain` never show two routes to one node. When two shortest paths tie, the plan's reverse search and the forward tree can pick different ones.
    - `dependsOn` counts the nodes the test reaches besides itself, when the test is one of the map's tests. A would-skip reads "none of the N nodes it depends on changed".
    - `explainTest(selection, test, context, to?)` takes the map and the graph as one `context`, which is null when there is no usable map. The spec had `explainTest(map, graph, selection, test, to?)`.
  - **`--to`** gives the test's path to one node, from the same tree. The answers are checked in this order: no usable map; the target is not in the map; the test is not in the map; reached, with the path, or not reached.
    - "Not reached" and "not in the map" both add that static reachability cannot see what a test reads through `fs`, so neither reads as proof of independence, the spec's anti-goal. The build said it after "not reached" only; the whole-branch review found it.
    - Any L3 fallback whose map decodes can answer. An invalid configuration plans every test without reading the map, so for `explain` alone `readMap` in `cli.ts` decodes it then, for the paths only: the selection stays the run-all fallback, and `--json`'s `base` names the map. The build read no map under an invalid configuration and said "Without a usable map", against the spec's §4; the whole-branch review found it. `plan` still reads no map then.
  - **What `--to` names.** An exact key of the map, or any value matching `/^[cdfgpru]:(?![\\/])/`, a node prefix not followed by a slash or a backslash, is a node key, with or without a map. Anything else is a file, `f:<path>`, so `C:\x` and `C:/x` stay paths. A directory is named as a node, `d:<dir>`, as `--help` says; no path falls back to a `d:` node.
    - **Why:** the spec said an exact key, else a file. On Windows `path.resolve` reads `p:` as a drive, so a key that was missing from the map, or given with no map, exited 1 as "outside the repository", where the spec says 0 for any explanation. The review of the CLI found it.
    - **Cost:** a Windows drive-relative path such as `c:foo` is read as a key.
  - **Paths are relative to the current directory,** as git takes them, and `<test>` and a `--to` path become repository-relative POSIX paths. `repoPath` in `explain.ts` resolves the argument lexically against the current directory, then walks up its ancestors, nearest first, to the first one that exists and whose `realpathSync.native` is that of git's toplevel. The rest of the path below it, as typed, is the repository path.
    - Ancestors that do not exist are skipped, so a file absent from the work tree resolves, and a link inside the repository stays as typed.
    - When no ancestor matches, or the path is the root itself, it is outside the repository, and `explain` exits 1.
    - So a Windows short name (`RUNNER~1`), a symlinked temporary directory (macOS `/var` → `/private/var`) or a link to the repository cannot make a file inside it look outside it, whether it is in the current directory or in an absolute argument.
    - **Why:** the build took the real path of the root and of the current directory, but not of an absolute argument, so `explain` of a test's absolute path through a short name exited 1 as outside the repository. The whole-branch review found it.
  - **Text by default, canonical JSON with `--json`.**
    - The text is for a person. It hides the resolution hubs between two files, as the job summary does (`readable` and `shown` in `report.ts`, now exported), and keeps a hub at the end of a path, since that is what changed. It ends with "Shadow mode runs every test; this is what static selection would do."
    - `--json` prints canonical JSON with `version`, `mode`, `static`, `base`, `head`, `fallback` when there is one, and `explanation`, hubs included.
    - Either way the same input gives the same bytes. The header of `cli.ts`, which said that everything printed is canonical JSON, now names `explain`'s text as the exception.
  - **On success `explain` writes only stdout:** nothing on stderr, and no `GITHUB_OUTPUT` or `GITHUB_STEP_SUMMARY` file. An internal error in planning still prints its stack to stderr and plans every test, as `plan` does, because the two share `planAt`.
  - **The configured `selection.mode` is ignored.** `explain` explains the static, shadow-mode plan, the only plan M1 has. `plan` reads the mode to refuse `safe` with `--static`; `explain` has nothing to refuse.
  - **Exit codes.** 0 for any explanation, a run-all fallback included. 1 for a name that is not a test Trommel plans at the head, whose message says how many it plans, or for a path outside the repository. 2 for a usage error.
  - **The planner's random-repository generator** moved verbatim from `plan.test.ts` to `test/select/repos.ts`, so that the planner's soundness property and `explainTest`'s share it. `plan.test.ts` keeps its 52 tests and its 2,000 runs.
- **Evidence.**
  - **Tests.** 1,001 pass in 46 files on Windows 11, where entry 37 had 945 in 44. One of them runs on Windows only, so elsewhere 1,000 pass and 1 is skipped. Lint, typecheck and the zero-dependency check are clean.
    - `graph.test.ts`, 4 more: `forwardTree` on a chain, a diamond whose tie goes to the lower id, a root that is not a node, and a 300-run property. Every reached node's chain is a run of real edges from the root, as long as the BFS distance, and an unreached node has none.
    - `select/explain.test.ts`, 12: each verdict, the plan's path for the seed it names, a tie where it differs from the tree's, a `u:` seed's causes, a run-all plan with no map, `--to`'s answers, a test the plan does not have, and a 500-run property against `selectStatic` on the planner's random repository pairs. For every test the verdict and the reason match the selection, an affected test's seeds are exactly the seeds it reaches, each seed's path is as long as its distance from the test in `forwardTree`, and the plan's path appears unchanged.
    - `cli/test/explain.test.ts`, 22: the text renderer, `targetNode` and `repoPath`. `cli.test.ts`, 16 more, end to end: affected, would-skip, `--to` reached, not reached and not in the map, the no-map fallback, `--to` under an invalid configuration, key-shaped `--to` values, `--json` twice byte for byte, the fallback in the JSON, no GitHub outputs, a test and `--map` given from a subdirectory, the default map from a subdirectory, an absolute path (through a link to the repository too), backslashes (Windows only), exit 1 for a path outside the repository and for a file Trommel does not plan, and exit 2 with no test. `args.test.ts`, 2 more.
    - New tests and L1 are tested in `explainTest` and in the renderer, not end to end; the no-map case covers the forced path through the CLI.
  - **The whole-branch review's fix wave** added 8 of those tests to the build's 993. Each failed before its fix:
    - `repoPath`, 4: an absolute path through a link to the repository (a junction on Windows), files and directories absent from the work tree, a link inside the repository kept as typed, and paths outside refused through the link or not.
    - End to end, 3: the default map read at the root from `test/` (it said "L3: no map at .trommel/map/map.smap"), an absolute path, and `--to` under an invalid configuration (it said "Without a usable map"). The absolute path failed through a junction to the repository, and through the plain temporary path when `TEMP` named the temporary directory by a short (8.3) name, as `RUNNER~1` does in CI.
    - `args.test.ts`, 1: the help gives `explain`'s defaults and `d:<dir>`. Its `explain` test now expects `map: null` without `--map`.
    - The renderer's and the end-to-end expectations for "not in the map" gained the `fs` caveat.
    - The `explainTest` property's new check of path lengths catches a mutant whose tree is depth-first: real edges, not always shortest. The old property passed it in all 500 runs.
    - The same `repoPath` cases, run on Linux (WSL, Node 22.22.1, `/tmp`) from a copy with its types stripped by hand, pass.
  - **10 hand mutants, all caught; 2 survived their first pass and gained tests.**
    - **`forwardTree`:** a parent pointer always set to the root is caught. Neighbours visited in descending order survived the planned tests, so the diamond test was added, and it fails.
    - **`explainTest`:** always the tree's path, never the plan's, survived the planned tests, because the two paths coincided in every fixture and in all 500 property runs. The tie test was added, and it fails. Dropping the `u:` seeds, taking the verdict from the tree, and counting the test itself in `dependsOn` are each caught.
    - **The CLI:** resolving against the root instead of the current directory, `--to` always read as a path, the ` (changed)` mark dropped, and the not-a-planned-test check dropped are each caught.
  - **Nothing the plan reads changed.** `git diff --stat origin/main -- packages/core/src/select/plan.ts packages/core/src/graph/static.ts packages/core/src/graph/map.ts packages/core/src/smap` prints nothing. So the engine stays `trommel-static-4`, no golden hash moved, every selection is as it was, and no history replay was needed.
  - **On this repository.** The map was built at `0803599` (557 nodes, 1,327 edges, 46 tests, 51,206 bytes) and the head was `3d14621`, which changed `packages/cli/src/explain.ts` and two test files. `plan` would run 5 of the 46 test files and skip 41. With `trommel` standing for `node packages/cli/src/main.ts`:

    ```text
    $ trommel explain packages/cli/test/explain.test.ts
    packages/cli/test/explain.test.ts would run: it reaches 2 changed or uncertain nodes.
      packages/cli/test/explain.test.ts → packages/cli/src/explain.ts (changed)
      packages/cli/test/explain.test.ts (changed)
    Shadow mode runs every test; this is what static selection would do.
    $ trommel explain packages/cli/test/report.test.ts
    packages/cli/test/report.test.ts would be skipped (unproven static reachability): none of the 146 nodes it depends on changed.
    Shadow mode runs every test; this is what static selection would do.
    $ trommel explain packages/cli/test/cli.test.ts --to packages/cli/src/explain.ts
    packages/cli/test/cli.test.ts would run: it reaches 2 changed or uncertain nodes.
      packages/cli/test/cli.test.ts → g:declared:packages/cli/src/** → packages/cli/src/explain.ts (changed)
      packages/cli/test/cli.test.ts (changed)
    Path to packages/cli/src/explain.ts: packages/cli/test/cli.test.ts → g:declared:packages/cli/src/** → packages/cli/src/explain.ts
    Shadow mode runs every test; this is what static selection would do.
    $ trommel explain packages/cli/test/report.test.ts --to packages/cli/src/explain.ts
    packages/cli/test/report.test.ts would be skipped (unproven static reachability): none of the 146 nodes it depends on changed.
    packages/cli/test/report.test.ts does not reach packages/cli/src/explain.ts in the map. Static reachability cannot see what a test reads through fs.
    Shadow mode runs every test; this is what static selection would do.
    ```

    - The plan's why-path for both changed test files is the file itself. `explain` adds the seed the plan does not show: `explain.test.ts` imports `explain.ts`, and `cli.test.ts`, which runs the CLI as a child process, reaches it only through the declared input of `trommel.config.json`.
    - Each run exits 0 with nothing on stderr. `trommel explain packages/cli/src/explain.ts` exits 1: "packages/cli/src/explain.ts is not a test file Trommel plans at HEAD; it plans 46 test files".
    - After the fix wave, `trommel explain test/report.test.ts --head 3d14621` run from `packages/cli` prints the same two lines for `report.test.ts` as above, and so does the test's absolute path through the short (8.3) names of the directories above the repository. With the code at `252d9e7`, before the wave, the first said "L3: no map at .trommel/map/map.smap" and the second exited 1 as outside the repository.
- **Not yet seen in CI.** The Windows job runs the end-to-end tests in a temporary directory under `RUNNER~1`, which the ancestor walk of `repoPath` is for: there the absolute-path test names the repository through the short name. No CI job runs on macOS, where `/var` is a link to `/private/var`.

## 39. Artifact downloads follow a moved repository's redirect (2026-11-20)

- **Context.** Entry 9's probe saw an artifact download answer 302 to blob storage, and `getArtifactZip` took that status and no other. Runs 8, 9 and 10 (2026-11-17 to 2026-11-19) each ended facebook/lexical's 2026-11-15 item in `error`, with "GET https://api.github.com/repos/facebook/lexical/actions/artifacts/14178703494/zip returned 301: expected a redirect to the archive". So retrying did not help, and lexical stayed at 86 of 87 days.
  - **The repository moved.** On 2026-11-20, `gh api repos/facebook/lexical` answered with `meta/lexical`, id 318341089, and the artifact's own `archive_download_url` names `repos/meta/lexical/…`.
  - **The 301 points at the API, not at blob storage.** Asked without following, the old path answers `301 Moved Permanently` with `Location: https://api.github.com/repositories/318341089/actions/artifacts/14178703494/zip`. That address answers 401 without the token.
  - **Only the download saw it.** Listings use `redirect: 'follow'`, and fetch keeps the authorization header on a redirect within one origin. The download handles its redirect by hand, so that blob storage never sees the token.
  - No lexical day in the ten manifests mirrored an archive. 2026-11-15 is the first whose test report reached a download.
- **Decision.**
  - **Where a redirect points decides how it is followed, not its status.** Each of the Fetch standard's five redirect statuses, 301, 302, 303, 307 and 308, is accepted. A `Location` on the API's origin is an API request like any other: it is sent with the token and counts against the request budget. The first `Location` off that origin is the archive, fetched without the token as before.
    - **Rejected: taking a 301 like the 302.** Its `Location` is the API, so the archive request would reach it without the token and get 401.
    - **Rejected: `redirect: 'follow'` for the download.** Node's fetch drops the authorization header on a redirect to another origin, but whether blob storage sees the token would then rest on the runtime, not on code this repository tests.
  - **At most three redirects within the API,** then an error. A moved repository takes one.
  - **`repos.json` keeps `facebook/lexical`.** The API redirects every request, and a new name would change the `facebook__lexical` paths in the corpus.
- **Evidence.**
  - **Tests.** 8 new in `github.test.ts`, so 58 in `tools/corpus/test` and 1,009 in all on Windows 11, where entry 38 had 1,001 (elsewhere 1,008 pass and 1 is skipped). They cover each of the five statuses to another host, a moved repository's 301 followed with the token to a 302, a loop that stops after four requests, and a 200 that is not taken for an archive. Six failed before the fix: 301, 303, 307 and 308 to another host and the moved repository with the production message, and the loop because it stopped after one request.
  - **The fake API had served the archive from its own origin.** `github.test.ts` and `collect.test.ts` now serve it from a second fake server, as GitHub does, which passed before the fix as well.
  - **A hand mutant** that took every redirect for the archive fails the moved-repository and loop tests.
  - Lint, typecheck and the zero-dependency check are clean. The collector's output formats did not change; a download through a moved repository costs one more request.
- **Not done.**
  - **Not yet seen in a run.** The collector runs at `main`, so the fix applies from the first daily run after it merges. The artifact expires at 2026-11-22T20:23Z, so the run on 2026-11-22, which starts around 11:00 UTC, is the last that can mirror it. After that the listing marks it expired, the collector skips it, and the day completes without the archive.

## 40. The lockfile corpus check: the root lockfile is no unreached input, Berry 6 and 9 are read (2026-11-20)

- **Context.** Entry 37 left the corpus check of the lockfile design's §9.4 undone until Ojas approved clones. On 2026-11-20 he approved six: honojs/hono and excalidraw/excalidraw, which the design names, and vuejs/core, toss/es-toolkit, prettier/prettier and typescript-eslint/typescript-eslint, which are also the proposed golden-graph repositories (HANDOFF §8). They are full clones with no checkout, at `~/Projects/trommel-clones` (HANDOFF §12).
- **Decision.**
  - **The check is `bench/lockfile-corpus.ts`,** run on one clone at a time. Over the first-parent history of a year before the clone's HEAD it does three things:
    - it reads the root lockfile of every commit that changed one, as the builder reads it (`readLockfile`), and lists each refusal with its reason;
    - it plans every lockfile-only commit as CI would: `trommel graph` at the first parent, then `trommel plan --shadow --static` at the commit, in the same process;
    - it plans every dependency commit the same way: one that changes root lockfiles and `package.json` files and nothing else.
    - Each plan is counted by outcome: tests selected through changed packages, L1 at the root with its causes, L1 in a package, L3, or nothing selected. The script also counts why-paths that end at a package the plan did not report as changed.
    - **Why dependency commits too:** the design asked for lockfile-only commits on hono and excalidraw, and there were almost none. hono had 2 in the year, both before it moved from bun to pnpm on 2026-09-24, and excalidraw had none: every lockfile change came with other files. Most real bumps change a `package.json` as well.
    - **Why six repositories:** with two, the check would have measured almost nothing. The four more cover Berry 8 and 10, two large pnpm monorepos, and about 470 more commits.
  - **The root lockfile is no unreached input** (`select/plan.ts`). A script that names a directory above the lockfile with `new URL(…, import.meta.url)` depends on every file below it (entry 26), the lockfile included, so the lockfile is a file node. When no test reached the script, every change to the lockfile escalated the root under entry 29, although the planner leaves a lockfile that is no node to its `p:` nodes. Now the unreached-node rule skips an `f:` node at a root lockfile path, as the rule for files outside the graph always did.
    - A test that does reach the lockfile file still runs on every change to it, through that node.
    - The check found the pattern in vuejs/core's `rollup.config.js`, typescript-eslint's `eslint.config.mjs` and six of prettier's scripts.
    - The rule skips `f:` keys only: `p:pnpm:#env`, whose path is also `pnpm-lock.yaml`, still escalates when no test reaches it.
  - **Berry lockfiles of `__metadata` versions 6 and 9 are read** (`lockfile/yarn-berry.ts`). Version 9 has the shape of 8 and 10. Version 6 (yarn 3) writes a dependency's npm range as the manifest has it, `b: ^2.0.0`, while the keys carry yarn's default protocol, `b@npm:^2.0.0`. So in version 6 alone, a range no key holds is looked up again as `npm:<range>`. A range that names its protocol, such as `workspace:^`, is found as before. Versions 8 and later write the protocol in both places, so they get no fallback.
    - Version 4 (yarn 2) and 7 are still refused. The refusal now names the four versions read.
  - **The engine stays `trommel-static-4`** (entry 26's rule). Hash definitions and the reading of a map are unchanged, and the builder only reads lockfiles it used to refuse.
    - An older map of a repository with a version-6 or 9 lockfile recorded the lockfile as unparseable. The new planner reads the head's as Berry, so it plans every test once, as a change of lockfile kind (entry 37).
    - No golden fixture has such a lockfile, so neither golden hash moved.
- **Evidence.**
  - **Before the fixes,** with `main`'s core at `7d7f362`, on the six clones (a year to each clone's HEAD):
    - 888 of 979 lockfile versions read. The 91 refusals: hono's 20 bun lockfiles (not read by design), 49 versions of typescript-eslint's `yarn.lock` at metadata 6, before its move to pnpm, and 22 of prettier's at metadata 9.
    - 548 plans: 75 lockfile-only commits and 473 dependency commits. All 548 ran every test. 48 were L3 (hono's bun 8, typescript-eslint 25, prettier 15), 498 L1 at the root, and 2 on hono selected everything through a root `package.json` change.
    - In 16 of the L1 plans (vuejs/core 11, typescript-eslint 5) the lockfile file was the only cause.
  - **After them:**

    | Repository | Lockfile versions read | Plans | Run every test | L1 at the root | L3 | Distinct L1 causes |
    |---|---|---|---|---|---|---|
    | hono (pnpm since 2026-09-24) | 12 of 32 | 10 | 10 | 0 | 8 | 0 |
    | excalidraw (classic) | 18 of 18 | 0 | — | — | — | — |
    | vuejs/core (pnpm) | 125 of 125 | 77 | 77 | 66 | 0 | 618 |
    | es-toolkit (Berry 8) | 25 of 25 | 3 | 3 | 3 | 0 | 80 |
    | typescript-eslint (pnpm, Berry 6 before) | 227 of 227 | 166 | 164 | 159 | 0 | 1,398 |
    | prettier (Berry 9 and 10) | 552 of 552 | 292 | 292 | 292 | 0 | 1,937 |

    - "Distinct L1 causes" is the larger of the two kinds of commit; the causes name package nodes almost always.
    - 959 of 979 versions read: only hono's bun lockfiles are refused.
    - **Every L3 is hono's bun lockfile,** so no lockfile-only or dependency commit on a pnpm or yarn lockfile escalates to L3 because it cannot be read: the design's first condition.
    - **The why-paths name the changed packages:** in the 50 plans where tests were reached through a changed package (vuejs/core 5, typescript-eslint 45), no why-path ends at a package the plan did not report as changed. That is the second condition.
    - **The L1 commits are counted with their causes** in the results file, top ten per repository: the third.
    - **But 546 of 548 still run every test.** 520 escalate the root because a bumped package that no test reaches is an unmapped input (entry 29). The packages are mostly dev tools: eslint plugins, vite, vitest's coverage, knip, nx and the Angular compiler. 2 escalate a package of typescript-eslint, and only 2 of its plans run a subset: 277 of 291 tests and 276 of 289.
    - The design expected many L1 plans and counted on per-repository `inputs.ignore` lists for the replay. With 80 to 1,937 distinct package nodes behind them, that plan is now a question for Ojas (HANDOFF §10 item 18).
    - On vuejs/core, 97 to 196 of the 195 to 197 test files reach an uncertain file, so they run on every plan whatever changed (HANDOFF §11).
  - **Recorded** in `bench/results/2026-11-20-lockfile-corpus-win32.json`, before and after for each repository: counts by outcome and the top ten L1 causes. The per-commit lists (2.2 MB of raw output) are not committed; the script makes them again from a clone in about 27 minutes, 18 of them on prettier.
  - **Tests.** 7 new, so 1,016 pass in 46 files on Windows 11, where entry 39 had 1,009 (elsewhere 1,015 pass and 1 is skipped). Lint, typecheck and the zero-dependency check are clean.
    - `plan.test.ts`, 2: a root script with `new URL('.', import.meta.url)` makes `f:package-lock.json` a node, and a lockfile bump then selects the lodash importer with no escalation; a test that reaches the lockfile file runs on its change. The first failed before the fix with the corpus's own cause, "package-lock.json changed and no test reaches it".
    - `yarn-berry.test.ts`, 5: version 9 gives the model version 10 gives; version 6 resolves a bare range through `npm:`, keeps a range with a protocol, and leaves a range no key holds unresolved; version 10 gets no fallback; versions 4 and 7 are refused. The case that refused version 6 is gone. Four failed before the change.
    - **Hand mutants, all caught:** the unreached-node exemption for every key at a lockfile path, `f:` or not (fails the `p:pnpm:#env` test); the version-6 fallback for every version (fails the version-10 test).
  - **The real samples.** prettier's version-9 lockfile reads like its version-10 one, with 1 unresolved reference in 1,827: the `remark-parse` redirect that entry 36 found in version 10. typescript-eslint's version-6 lockfile reads with 74 unresolved references in 4,502, and all are descriptors its `resolutions` rewrote (`typescript@*` keyed as `typescript@npm:5.9.2`, and `@types/node`, `@types/estree`, `@types/react`, `@types/eslint-scope` and `tsx`). Those take the name node, as in versions 8 and 10 (design §6.5).
  - **This repository's last 70 commits,** planned by `main`'s CLI and by this branch's, are identical in the tests that would run, their why-paths, the forced tests and the escalations: 555 of 2,821 possible test-file runs. No root script here names the root directory (entry 26), and the lockfile is npm's.
- **Not done.**
  - **The decision on entry 29 for package bumps** (HANDOFF §10 item 18). Until it is made, M4's replay would measure run-all for nearly every dependency bump.
  - **Not yet seen in CI.** No run-all plan is expected: the engine id did not change.

## 41. `createRequire` under any name gives records (2026-11-21)

- **Context.** The foundation review's M6 (entry 27), probe 7: `const load = createRequire(import.meta.url); load('./x.cjs')` yielded no record, so the file read no `./x.cjs` and was not marked uncertain. The check of golden graphs (HANDOFF §8) reports a call through a `createRequire` result as a missed import, and the call appears in three of the six proposed repositories: hono (`createRequire(import.meta.url).resolve('typescript/bin/tsc')`), vuejs/core and es-toolkit (`absRequire(p).setup()`). So the lexer is fixed first.
- **Decision.** In `recognize` (`lex/ts.ts`):
  - **A call chained on `createRequire(…)`** is a record: `createRequire(u)('./x')` is `require` and `createRequire(u).resolve('./x')` is `require-resolve`.
  - **A name bound to the result** (`const|let|var X = createRequire(…)`, after an optional receiver such as `m.` or `module.`) acts as `require`: `X('./x')` is `require`, `X.resolve('./x')` is `require-resolve`, and a non-literal argument gives a `null` specifier. A bound `require` needs nothing new, since the existing branch already handles it.
  - **An escape is a non-literal `require` record:** `createRequire(…)` that is neither chained nor bound (`module.exports = createRequire(u)`), and any use of a bound name other than a call or `.resolve(` (`use(r)`). The function may then load anything.
  - **Names are file-wide, with no scope analysis.** A second variable of the same name costs precision only: its uses read as calls to `require`.
  - **An exported binding escapes too** (`export const|let|var load = createRequire(…)`): it gives a non-literal `require` record at the binding, since another file can call `load`. Calls in the same file keep literal records.
  - **`createRequire` under another name.** `import { createRequire as cr }` makes `cr` act as `createRequire`. Any other reference that is neither an import specifier nor an immediate call (`const cr = createRequire;`, `use(createRequire)`, `m.createRequire` uncalled) gives a non-literal `require` record, so such a file is uncertain, never silently empty.
  - **Only the file's own base gives literals.** `createRequire`'s argument must be exactly `import.meta.url`, `import.meta.filename` or `__filename`. For any other argument every call through it (chained, bound, bound to `require`, or via a renamed import) gives a non-literal record, since the call loads relative to that other path, not the importing file.
  - **An import of `createRequire` that is never called** gives only its static record.
  - **The engine stays `trommel-static-4`** (entry 26's rule). A map from the older builder lacks only edges that were missing anyway, so planning from it is no less safe than before. Neither golden hash moved: their fixtures have no `createRequire`.
- **Evidence.**
  - **Tests.** 9 new: 7 in `lexer.test.ts`, one golden fixture (`create-require.mjs`, with the hono, vuejs/core and es-toolkit lines and a bound call), and one in `static.test.ts` where a test resolving `typescript/bin/tsc` through `createRequire` has a STATIC edge to the `p:` node of `typescript` and is not uncertain. Review added 4 more, on the exported binding, the renamed import, other references and the base argument, so 13 in all and 1,029 pass on Windows 11. Before the fix 7 of the first 9 failed, with missing records (the `const require = …` guard and the never-called import passed), and all 4 of the later ones failed before their fix.
  - **A hand mutant** that dropped the escape rule (a bound name used in any way but a call or `.resolve(`) fails the escape test, and only it.
  - **The fixture's expectations did not change:** its hono, vuejs/core and es-toolkit lines use `import.meta.url` or already gave a non-literal record.
  - **This repository's last 70 non-merge commits,** planned by `main`'s CLI and by this branch's (`graph --rev <c>^`, then `plan --mode shadow --static`), select identical tests (`run` minus `wouldSkip`) on all 70: 554 test-file runs each, and 591 when repeated after the review fixes. `scripts/test/test-files.test.ts` has one `createRequire(import.meta.url).resolve(…)` call, which gave the same record before and after.
  - Lint and typecheck are clean.
- **Not done.**
  - **A coarse record where a precise one is possible.** A `createRequire` result held in a typed binding (`const r: NodeRequire = createRequire(…)`), a destructuring or a re-export gives a non-literal record and its calls give none: the file is uncertain, which is safe. Names are file-wide, so a same-named parameter or property reads as a call to `require`.

## 42. A module-relative URL with a computed path is a non-literal record (2026-11-23)

- **Context.** The check of golden graphs (HANDOFF §8) found a missed import in prettier, at `eslint.config.js:16` and `website/scripts/update-stable-docs.mjs:49`. `new URL(x, import.meta.url)`, where the first argument is an identifier or any other non-literal, gave no record and no uncertainty. The lexer's `new` branch recorded `new URL(…)` only when the first argument was a string or a template, so a file that loads a module-relative file computed at runtime read as having no such dependency, and a test reaching it could be skipped when the loaded file changed.
- **Decision.** In `recognize` (`lex/ts.ts`), a `new URL(<first>, import.meta.url)` whose first argument is neither a string literal nor a template gives a `url` record with a `null` specifier, so the file is uncertain (uncertainty means run).
  - **Some top-level argument must be exactly `import.meta.url`,** after a comma at the call's own depth and followed by `)` (a trailing comma is allowed). Every such comma is tried, not only the first: the depth count tracks `( [ {` but not `<>`, so in `new URL(f<A, B>(x), import.meta.url)` the first comma is inside type arguments. This is coarse and sound: a false positive only makes a file uncertain. `f(1, 2)`, `[1, 2]` and `{ a, b }` inside an argument are skipped, as is a template's interpolation, so `new URL(f(1, import.meta.url), base)` gives nothing.
  - **The literal cases are unchanged:** a string gives its specifier, a template without substitutions gives its text, and a template with substitutions already gave a `null` record.
  - **No record** for `new URL(x)` and `new URL(x, base)`: they are not module-relative loads.
  - **The engine stays `trommel-static-4`** (entry 26's rule). A map from the older builder lacks only an uncertainty that was missing anyway, so planning from it is no less safe than before. Neither golden hash moved: `lex/golden.test.ts` changed only by the new line in `glob.ts`, and `graph/golden.test.ts` and `smap/golden.test.ts` pass unchanged.
- **Evidence.**
  - **Tests.** 8 new: 6 in `lexer.test.ts` (a computed path; the argument's own nesting depth; commas inside type arguments, added in review; a trailing comma, a line break and a comment between the arguments, added in review; the literal cases; no record for one argument or another base), one line in the `glob.ts` fixture (line 12, `new URL(file, import.meta.url)`, expected `url` with a `null` specifier), and one in `static.test.ts` where such a file is in `map.uncertain`. Before the fix 4 failed (the two lexer tests of the non-literal case, the fixture and the builder test). 1,252 pass on Windows 11; lint and typecheck are clean.
  - **A hand mutant** that made the non-literal branch push nothing fails those 4 tests, and only them.
  - **This repository's last 70 non-merge commits** (`graph --rev <c>^`, then `plan --mode shadow --static --head <c>`), planned by this branch before and after the change, are identical in the tests that would run (`run` minus `wouldSkip`), the affected tests, the forced tests, the escalations and the uncertain files on all 70: 629 test-file runs of 3,284. This repository has no computed `new URL(x, import.meta.url)`. Against `main`'s CLI, 14 commits differ, all by entry 41's `createRequire` change (`tools/golden/src/summary.ts` and `summary.test.ts` hold a call through a `createRequire` result with a non-literal argument), not by this one.
- **Not done.**
  - **A coarse record where a precise one is possible.** `new URL(path.join('a', 'b.json'), import.meta.url)` and a constant held in a variable are not resolved: the file is uncertain, which is safe.
  - **Not yet seen in CI.**

## 43. Golden graphs: six pinned repositories, every import checked against TypeScript (2026-12-05)

- **Context.** One of M1's exit criteria is "Golden graphs for 6 repos reviewed" (roadmap §1), and HANDOFF §8 said that what gets committed was not designed. Ojas approved the design on 2026-11-21: `docs/superpowers/specs/2026-11-21-golden-graphs-design.md`, built by the plan `docs/superpowers/plans/2026-11-21-golden-graphs.md`. The repositories are the six clones of entry 40. T6 is measured on them too.
  - **The first look** (spec §5, `main`'s CLI with no config, 2026-11-20): on four of the six, most or all tests reach an uncertain file. excalidraw 108 of 154, vuejs/core 198 of 198, typescript-eslint 313 of 332 and prettier 1,515 of 1,515; hono 35 of 161 and es-toolkit 0 of 816. Each is a precision cost: an uncertain file always runs.
  - **The plan's Task 1 is entry 41,** and the lexer miss that the check found (class C below) is entry 42. Both merged in #31 before this.
- **Decision.**
  - **The bar (Ojas, 2026-11-20; spec §2).** An error is unsafe when it could skip a test that should run: a runtime import that the lexer misses without marking the file uncertain, or reads as type-only; an import resolved to the wrong file; a missing edge to a config, a workspace package or a lockfile entry that an import goes through; a phantom dependency. Every unsafe finding is fixed before M1 closes. Every other error is a precision cost, counted and recorded for M4.
    - **Not blocking M1:** what static analysis cannot see by design, such as fixtures read through `fs`, where each would-skip is labelled unproven and M2's records close it; and the two hoisting cases that the lockfile soundness property tolerates (entry 37).
  - **HANDOFF §10 item 17 is answered: phantom dependencies block M1** (Ojas, 2026-11-20), **and their fix is coarse and sound** (Ojas, 2026-11-21; spec §8.2). Each lockfile gets one node that every entry and every npm install location depends on. It has an edge to every name node, or for npm to every install location, and its hash covers its outgoing edges, so any change to the resolved lockfile reaches every test that reaches a package. The engine id changes, to `trommel-static-5` unless a fix of spec §8.1 takes it first. The fix gets its own short design and pull request.
  - **The foundation review's known gaps are fixed in M1** (Ojas, 2026-11-21; spec §8.1), whether or not the six exercise them: M6's file kinds that can import but are not lexed (probe 3), `file:` links outside the workspace (probe 5), a workspace package shadowed by a nearer installed copy (probe 6) and `createRequire` under another name (probe 7, entry 41); and L2, glob keys that collide. This answers HANDOFF §10 item 14 for M6 and L2.
  - **Approach A (spec §4): TypeScript checks every import, and CI enforces it.** B, the same check on the local clones only, lands a stale golden graph whenever a rerun is forgotten. C, about 100 sampled edges per repository, misses an error class that hits 1% of imports about a third of the time. Only a check of every import supports "nothing unsafe".
  - **The spec's own calls** (its "my call"), approved with it:
    - the pins are each clone's HEAD on 2026-11-20;
    - each golden config is written as a careful user would, from the repository's runner config;
    - the check decides for itself what it compares: it picks files by extension, not with `isLexed`, and reads workspace members with its own code;
    - each resolution mode runs with the config's `paths` and `baseUrl`, and without them;
    - an unsafe finding whose fix needs a design of its own is held by an `open` entry, so `main` never carries a failing golden job;
    - CI is a workflow of its own, `golden.yml`, so that `ci.yml` stays offline;
    - the builder writes the first pass of each review, and Ojas's approval to merge is the sign-off;
    - T6's "incremental" is the map of a commit one edit after the pin, a full rebuild while extraction is not cached, and the edit appends a comment line to the lexed file with the most dependents.
  - **`tools/golden`** is a workspace, `@trommel/tool-golden`. It depends on `@trommel/core`, `@trommel/cli` and the pinned `typescript` 6.0.3, and on nothing new. It reads the repositories through git only.
    - **Pins.** `repos.json` holds each repository's URL, commit, tree and object format.
    - **The golden commit.** `fetch` puts each pinned commit in a fresh repository under `.trommel/golden/` (`git fetch --depth 1 --no-tags`, from GitHub or from `--from <dir>`) and checks its tree against the pin. The golden commit adds `trommel.config.json` to that tree with `git hash-object -w`, `git mktree` and `git commit-tree`, under a fixed author, committer and date, so its id is the same everywhere. The map is `trommel graph --rev <golden commit>`, run through the CLI's `run`.
    - **The oracle** (`src/oracle/`) shares no lexing or resolution code with the engine. TypeScript's parser finds each file's runtime import sites: the lexer's twelve kinds, and calls through a `createRequire` result. `resolveModuleName` resolves each literal site in `bundler`, `node16` and `node10`, each with and without `paths`, over a host on the golden tree that links each workspace member at `node_modules/<name>`. Globs are matched by a case-exact matcher of the check's own, so both CI OSes give the same bytes.
    - **The five checks** are containments (spec §7.2). `imports`: each literal site is a runtime lexer record with that specifier, and each non-literal site has a non-literal record, which makes the file uncertain. `resolution`: each repository file that TypeScript lands on is reached from the importer by a direct edge or through `r:` and `c:` hubs. `configs`: each file reaches its nearest `package.json`, its nearest `tsconfig.json` and the `extends` chain. `packages`: each bare import of a name other than a Node builtin, which lands on no repository file, has a `p:` edge, or the importer is uncertain. `tests`: every file that the config's patterns match, by the check's own matcher, is a test of the map. Files that Trommel marks uncertain, and files that TypeScript cannot parse, are not compared.
    - **The accepted list.** `accepted.json` accepts a disagreement only as `not-runtime`, `builtin` or `oracle-error`. `open` holds an unsafe finding until its designed fix lands: it is printed on every run and does not fail it, and M1 cannot close while one remains. An entry that matches no finding is stale and fails the check.
    - **The summary.** `summary.json` is canonical JSON, written by `update` only: the pin and the golden tree, the engine id, the config's blob id, the SHA-256 of the map and the length and SHA-256 of its SMAP file, counts, the uncertain table and its causes, the five known-gap patterns, 100 edges sampled by the SHA-256 of `<from>\0<to>` across the kinds of node an edge joins, and the check's totals.
    - **Commands.** `fetch`, `update` and `check`, each with `--only <name>`, `--cache <dir>` and `--root <dir>` (`tools/golden/README.md`). Exit 0 when clean; 1 on drift, an unaccepted disagreement or a stale entry; 2 on a usage or setup error, such as a tree that is missing or not the pinned one. `update` and `check` never fetch.
  - **The oracle links each member, and a linked root, for the whole repository,** a superset of what any install links. So it cannot see a workspace or root name that a nearer installed copy shadows (M6, probe 6). The summary's `shadowedWorkspaces` counts such names until the fix of spec §8.1.
  - **The engine stays `trommel-static-4`.** Nothing here changes `packages/`, and no golden hash moved.
- **Evidence.**
  - **The six maps** (`summary.json`, engine `trommel-static-4`). `Files` counts the golden tree, so each is one more than spec §5's count of the pinned tree.

    | Repository | Files | Lexed | Tests | Nodes | Edges | Uncertain files | Tests that reach one |
    |---|---|---|---|---|---|---|---|
    | honojs/hono | 586 | 458 | 147 | 2,161 | 4,978 | 72 | 24 |
    | excalidraw/excalidraw | 1,343 | 722 | 154 | 3,384 | 13,037 | 20 | 154 |
    | vuejs/core | 705 | 517 | 198 | 1,911 | 8,494 | 44 | 198 |
    | toss/es-toolkit | 4,880 | 2,027 | 712 | 7,369 | 21,506 | 18 | 0 |
    | prettier/prettier | 9,806 | 6,057 | 1,610 | 13,870 | 79,010 | 514 | 1,610 |
    | typescript-eslint/typescript-eslint | 7,400 | 2,814 | 332 | 12,829 | 28,246 | 550 | 332 |

  - **The check's totals:**

    | Repository | Files compared | Unparsed | Sites | Resolutions | Disagreements |
    |---|---|---|---|---|---|
    | honojs/hono | 386 | 0 | 795 | 3,151 | 0 |
    | excalidraw/excalidraw | 702 | 0 | 4,176 | 12,433 | 0 |
    | vuejs/core | 473 | 0 | 1,727 | 9,095 | 0 |
    | toss/es-toolkit | 2,009 | 0 | 5,662 | 25,732 | 0 |
    | prettier/prettier | 4,921 | 622 | 2,575 | 42,863 | 1, `open` |
    | typescript-eslint/typescript-eslint | 2,213 | 51 | 2,067 | 9,952 | 0 |

  - **The known-gap patterns:**

    | Repository | `unlexedImports` | `fileLinks` | `createRequireSites` | `globBars` | `shadowedWorkspaces` |
    |---|---|---|---|---|---|
    | honojs/hono | 0 | 0 | 2 | 0 | 1 |
    | excalidraw/excalidraw | 94 | 0 | 0 | 0 | 0 |
    | vuejs/core | 3 | 0 | 8 | 0 | 0 |
    | toss/es-toolkit | 16 | 0 | 27 | 0 | 0 |
    | prettier/prettier | 6 | 0 | 22 | 0 | 1 |
    | typescript-eslint/typescript-eslint | 42 | 0 | 1 | 0 | 7 |

  - **Task 10's triage.** The first `update` found 442 disagreements in four classes: hono 0, excalidraw 0, vuejs/core 0, es-toolkit 437, prettier 4 and typescript-eslint 1.
    - **A, 437 on es-toolkit: an oracle bug.** Check 4 found no package edge for imports of Yarn Berry's root workspace, such as `import { Queue as QueueToolkit } from 'es-toolkit'` at `benchmarks/performance/Queue.bench.ts:1`, which both importing workspaces declare as `workspace:^`. Trommel lands on the root's `exports` targets under `src/`, which is right. The oracle took the root as a member for pnpm only. Fixed in `08b48d3`: a root name that any workspace declares with `workspace:` makes the root a member. Check 2 then compared 25,732 resolutions where there were 23,984, with no finding.
    - **B, 2: an oracle bug.** `require(/* comment */)` in a prettier format fixture and `import();` in a typescript-eslint fixture of invalid syntax counted as non-literal sites. Neither loads anything. Fixed in `e80d2b7`: a call with no argument is no site.
    - **C, 2 on prettier: an engine miss.** `new URL(<identifier>, import.meta.url)` at `eslint.config.js:16` and `website/scripts/update-stable-docs.mjs:49` gave no record and no uncertainty. Fixed in the lexer (entry 42).
    - **D, 1 on prettier: an engine miss whose fix needs a design.** `scripts/release/run.js:9` imports `prettier/package.json`. Trommel's root name claim (`packages/core/src/resolve/resolver.ts:718-720`) resolves it to the repository's own `package.json`. Node, in a package scope with no name (`scripts/release/package.json`), loads `node_modules/prettier`, which `yarn.lock` installs as `prettier@npm:3.10.1`, so the map lacks that `p:` edge. It is an instance of M6, probe 6, held by the one `open` entry, in `tools/golden/repos/prettier__prettier/accepted.json`. It skips no test today: all 1,610 prettier tests reach `run.js`, as they reach every file, `yarn.lock` included.
    - **Not taken:** a check 4 that accepts evidence inside the named package's directory for a self-reference. For the root, that directory is the whole repository, so it would have accepted class D.
  - **`check` exits 0 on all six,** with prettier's `open` entry printed and nothing unaccepted or stale.
  - **Tests.** 222 in 14 files under `tools/golden/test`, on small fixture repositories, offline. Each commit that added tests names a hand mutation they caught. 1,258 pass in 60 files on Windows 11 (elsewhere 1,257 pass and 1 is skipped). Lint, typecheck and the zero-dependency check are clean.
  - **Entry 41's coarse rule cost this repository precision once.** A `Patterns` field named `createRequire` made `tools/golden/src/patterns.ts` uncertain, so the field is `createRequireSites`.
- **Not done.**
  - **The golden CI workflow** (`.github/workflows/golden.yml`, plan Task 12) is not built, so CI does not yet hold the summaries. Until it is, a pull request that changes the engine runs `fetch`, `update` and `check` by hand (CONTRIBUTING.md).
  - **T6 on the six** (plan Task 13) is not measured.
  - **The first-pass reviews** (spec §10), one `REVIEW.md` per repository, land in the next pull request. Ojas's approval to merge it is the sign-off.
  - **M1 waits for these fixes,** each its own pull request that regenerates the summaries it moves and says whether the engine id changes:
    - the known gaps still open: M6's probes 3, 5 and 6 (class D's fix) and L2;
    - the phantom-dependency node of spec §8.2;
    - two unsafe engine gaps found while the check was built. No oracle sees them, so no summary shows them:
      - `require` used as a value (`const r = require; r('./x')`, `foo(require)`) gives no record and no uncertainty. The fix is in the lexer.
      - Imports that the JSX automatic runtime adds are invisible. On hono, 21 of the 22 `src/**/*.test.tsx` files carry a `@jsxImportSource` pragma such as `/** @jsxImportSource ../../jsx */`, so Vitest loads `src/jsx/jsx-dev-runtime.ts` for each, an edge the map does not have. The fix has a design of its own: tsconfig `jsx` and `jsxImportSource`, and the pragma, become implicit imports of `<source>/jsx-runtime` and `<source>/jsx-dev-runtime`.
  - **Not the full list (2026-12-06).** The six reviews ruled two more fixes, which this list does not name: nested project lockfiles (prettier 2, excalidraw 4), and a runner alias that the graph gets wrong (vuejs/core 1). HANDOFF §8 holds the full list of fixes M1 waits for, items 1 to 9, which close the 17 `open` findings of the reviews.

## 44. The imports that the JSX automatic runtime adds are edges (2026-12-07)

- **Context.** HANDOFF §8 item 7, found by Task 10's final review (entry 43, "Not done"). With the automatic runtime, a transformer (TypeScript, esbuild or oxc in Vite and Vitest, Babel or SWC in Jest, `@vitejs/plugin-react`) adds to each file that holds JSX an import of `<source>/jsx-runtime`, or `<source>/jsx-dev-runtime` in development. The source comes from an `@jsxImportSource` pragma in the file, else from configuration, else it is `react`. Trommel added no edge and no uncertainty for it, which is unsafe under the bar of entry 43.
  - **hono 1, live.** 21 of the 22 `src/**/*.test.tsx` files carry a pragma naming `src/jsx`, relative to the file. On the golden commit (`4576c68`), a plan for an edit to `src/jsx/jsx-dev-runtime.ts` selected 25 of 147 tests and would skip 19 of the 20 pragma tests in the map.
  - **excalidraw 1, latent.** The source is the installed `react`, through tsconfig `jsx: react-jsx`, and every test reaches react's package node anyway.
- **Decision: a design of its own, coarse and sound.**
  - **Which files.** Every lexed `.tsx` and `.jsx` file, by its extension, whether or not it holds JSX. A `.js`, `.mjs` or `.cjs` file where the lexer saw a JSX element: Babel and SWC transform JSX in any file they are given, and Jest's default transform hands babel-jest every `.js` file. TypeScript refuses JSX in a `.js` file and oxc, under Vite's default includes, never parses it there, but neither decides for every runner. The gate is the lexer's own JSX state, which that file's import records already rely on, so a missed element is the lexer heuristic of HANDOFF §11, not a new gap. Without it every `.js` file of a repository without `react` would be uncertain.
    - Never a `.ts`, `.mts` or `.cts` file. TypeScript rejects JSX there, and the lexer lexes them without it. A runner configured to parse `.ts` as TSX (Babel's `isTSX` with `allExtensions`, SWC's `tsx: true`, an esbuild loader) is outside what the lexer models, a limit.
  - **Which sources.** Every `@jsxImportSource <x>` in the file's text, in any case, inside a comment or not (`lex/pragma.ts`, a scanner that does not lex): more sources than any transformer reads, never fewer. Unless the pragma is certain, also the configured source: `jsxImportSource` from the nearest `tsconfig.json` and its `extends` chain, as the resolver reads it (`Resolver.jsxImportSource`), else `react`.
    - **A certain pragma** lies in the file's leading comments, after a byte-order mark and a hashbang, alone on its comment line after an optional `*`, in Babel's exact form. TypeScript reads a pragma only in the leading comments, and Babel only in that form. So a pragma after the imports, in a string, or written `/** @jsxImportSource . **/` adds its source without dropping the configured one.
  - **Whatever `jsx` says.** `preserve`, `react`, `react-jsx`, `react-jsxdev`, no `jsx` at all, and an `@jsxRuntime classic` pragma all get the imports. A runner's transformer may choose the automatic runtime on its own: oxc does by default, and hono's Vitest config sets it.
  - **Both modules, as if the file had written them.** `<source>/jsx-runtime` and `<source>/jsx-dev-runtime`, a trailing slash dropped (hono's `../` names `../jsx-runtime`, where the transformers emit `..//jsx-runtime`), each resolved from the file as a `static` record and linked by the same code as the file's own imports. A relative source resolves from the file, where the transformers emit it.
    - The record's line is the pragma's, or the first JSX element's (`LexResult.jsx`), or 1 in a `.tsx` or `.jsx` file without one.
    - Each uncertainty cause reads `line N: JSX automatic runtime: <the usual reason>`, once per reason. The golden summaries count these causes as classes of their own.
  - **A source that resolves to nothing makes the file uncertain, the default `react` included.** It is entry 23's rule for any import. The ⊥ `p:` edge alone would do if a missing `react` could only fail loudly, but a JSX file in a repository without `react` takes its runtime from somewhere: usually a runner config's import source (Vite's `esbuild.jsxImportSource` or `oxc.jsx.importSource`, plugin-react's `jsxImportSource`, Babel's and SWC's `importSource`), which Trommel does not read before M2. hono's `oxc.jsx.importSource: './src/jsx'` is one. Then only uncertainty is sound.
  - **A tsconfig chain that cannot be read** (unparseable, or a package base outside `@tsconfig/`) makes a file that takes the configured source uncertain: the option may be set where it cannot be read. Bases under `@tsconfig/` are taken to set no `jsxImportSource`, as they are taken to set no `paths` (entry 17).
  - **An edit to the tsconfig reaches the file.** Every lexed file has an edge to its own `c:` hub, which links its tsconfig chain (entry 32), so an edit to `jsxImportSource` changes a node the file reaches. A test plans one.
  - **The code.** `lex/pragma.ts` (new); `LexResult.jsx`, the line of the first JSX element, set where the lexer enters an element (one small hunk in `lex/ts.ts`); `jsxImportSource` in `loadTsconfig`, the extending config and a later base winning, with the accessor `Resolver.jsxImportSource(dir)`; and `addJsxRuntime` in `graph/static.ts`, called once per lexed file.
  - **The engine stays `trommel-static-5`,** the id entry 57 gave it (entry 26's rule). The planner reads a map as before, and a map from the older builder lacks only edges and uncertainty that were missing anyway. Neither fixture pin moved: the golden fixture has no `.tsx` or `.jsx` file, and no JSX in its `.js` files.
- **Evidence.**
  - **What the transformers do,** checked with the TypeScript 6.0.3 and the oxc (rolldown 1.2.19, as Vite 8.3 uses it) that this repository installs. Both import `<source>/jsx-runtime` for a file with JSX, TypeScript's `react-jsxdev` imports `jsx-dev-runtime`, and a fragment alone imports it too. Neither imports anything for a file without JSX, nor under `@jsxRuntime classic`, and TypeScript nothing under `jsx: preserve`. oxc with no JSX options takes the automatic runtime and `react`. Both read hono's leading pragmas, `/** @jsxImportSource . **/` included. Neither reads a pragma after the first statement or in a string; oxc reads `/// @jsxImportSource` and TypeScript does not. oxc rejects JSX in a `.js` file and TypeScript in a `.ts` file. The design's sources are a superset of each.
  - **Tests.** 30 new: 8 for the pragma scanner (`test/lex/pragma.test.ts`), 3 in `lexer.test.ts` for `LexResult.jsx`, 5 in `resolver.test.ts` for `jsxImportSource`, among them a property (400 runs) that it depends only on what the `c:` hub records, 11 in `static.test.ts` (hono's shape, with a plan that selects both tests after an edit to the runtime; the tsconfig source, with a plan after an edit to it; the default; the uncertain cases; `.ts`; the `.js` gate; certainty; `jsx` ignored), and 3 cases for the golden summaries' cause classes. Before the fix 27 of them failed. 1,305 pass on Windows 11; lint, typecheck and the zero-dependency check are clean.
  - **Hand mutants.** Dropping the pragma's sources fails 4 tests (hono's edges, hono's plan, an unresolved relative source, certainty). Gating `.tsx` and `.jsx` alone, without the lexer's JSX, fails the `.js` test.
  - **hono, live.** On the same commit and edit, this branch selects 45 of 147 tests and skips none of the 20 pragma tests. The 20 added are the 19 pragma tests and `src/helper/ssg/plugins.test.tsx`.
  - **The golden summaries** (`update`, then `check` exits 0 on all six, with prettier's one `open` entry):

    | Repository | Static edges | Uncertain files | Tests that reach one | New uncertain files |
    |---|---|---|---|---|
    | honojs/hono | 4,817 → 4,939 | 72 → 84 | 24 → 28 | 12 `.tsx` |
    | excalidraw/excalidraw | 12,879 → 13,380 | 20 | 154 | 0 |
    | vuejs/core | 8,291 → 8,306 | 45 | 198 | 0 |
    | toss/es-toolkit | unchanged | 19 | 0 | 0 |
    | prettier/prettier | 77,395 → 78,424 | 514 → 647 | 1,610 | 133 |
    | typescript-eslint/typescript-eslint | 27,900 → 28,087 | 550 | 332 | 0 |

    - **hono.** The 4 tests that now reach an uncertain file are themselves uncertain: `src/helper/ssg/plugins.test.tsx` (no JSX and no pragma, so `react`, which `pnpm-lock.yaml` lacks), `src/helper/streaming/sse.test.tsx` and `src/jsx/index.test.tsx` (their pragmas follow imports, at lines 2 and 13), and `src/jsx/jsx-runtime.test.tsx` (`/** @jsxImportSource . **/`, which Babel does not read). Of the other 8, six are under `benchmarks/jsx` (`react`, `preact` and `nano-jsx` are not root packages), and `build/fixtures/jsx-types/index.tsx` and `runtime-tests/bun/index.test.tsx` take `hono/jsx` from their tsconfig, whose exports name `dist/`. `runtime-tests/deno/middleware.test.tsx` gains a cause. The check compares 374 files where it compared 386, since uncertain files are not compared.
    - **prettier.** 128 format fixtures, 1 integration fixture and 4 files of `website/playground` hold JSX and `react` is not in `yarn.lock`; 149 files already uncertain gain a cause. Every prettier test reached an uncertain file before. 10 of the 133 were files TypeScript cannot parse, so the check compares 4,797 files where it compared 4,920, and 613 unparsed where it had 623.
    - **excalidraw, vuejs/core, typescript-eslint.** Edges to the source's package and its hubs. vuejs/core's five type tests `packages-private/dts-test/*.test-d.tsx`, already uncertain, gain a `react` cause.
  - **Rebased onto entries 51 to 57** (`main` = `a01518d`, 2026-12-10). The numbers here are against that `main`, whose base counts moved under those entries. Prettier has one more newly uncertain format fixture and one fewer that gains a cause: `tests/format/flow/typeapp-call/typeapp_call.js` was uncertain on a lexer `unterminated-jsx` diagnostic before entries 51 to 53, lexes cleanly after them, and holds JSX while `react` is not in `yarn.lock`. The `Tsconfig` that entry 55 returns for a symlink cycle in an `extends` chain gained the `jsxImportSource` field; it is uncertain, so a file that takes its source from it is uncertain too.
  - **This repository's last 70 non-merge commits,** each planned from a map of its parent (`graph --rev <c>^`, then `plan --mode shadow --static --head <c>`) by `main`'s CLI and by this branch's, select identical tests (`run` minus `wouldSkip`) on all 70: 629 of 4,238 test-file runs, at `main` = `a01518d`. (Before the rebase onto entries 51 to 57, at `ecb1945`: 541 of 4,037, also identical.) Its only `.tsx` and `.jsx` files are three fixtures that no test reaches: `packages/core/test/fixtures/resolve/tsconfig-paths/src/components/Button.tsx` becomes uncertain (`react` is not in `package-lock.json`), and the two lexer fixtures, already uncertain, gain that cause.
- **Not done.**
  - **A source named only in a runner config** is not read before M2. Where the pragma, the tsconfig or `react` resolves, the file links that one, and a runner config naming another source leaves that edge out: the class of HANDOFF §11's runner aliases. A package source is still covered by DECISIONS 29's escalation when no test reaches it.
  - **A precision cost for M4.** A `.tsx` or `.jsx` file without JSX gets the imports (hono's `plugins.test.tsx`), and so does a file under `@jsxRuntime classic` or `jsx: preserve`. Reading the runner's transformer, in M2, would narrow both.

## 45. Phantom dependencies: one lockfile node, engine `trommel-static-6` (2026-12-07)

- **Context.** HANDOFF §8 item 5, decided in entry 43 and golden-graphs spec §8.2 (Ojas, 2026-11-21: coarse and sound). An installed package can load a name it does not declare: by hoisting (npm, classic yarn, Berry's `node-modules`), through pnpm's `.pnpm/node_modules`, or by Plug'n'Play's fallback to the root workspace's dependencies. No lockfile records the require, and the package's code is not in git, so the map had no edge, and a bump of the loaded copy could skip a test that reaches the loader. es-toolkit's Finding 2 adds a second route: `.yarnrc.yml`'s `packageExtensions` add dependencies that `yarn.lock` does not record.
- **Decision** (confirmed by Ojas on 2026-12-11, entry 61).
  - **The node.** Each parsed lockfile has one node: `p:npm:#lockfile`, `p:pnpm:#lockfile` or `p:yarn:#lockfile` (`lockfileNodeKey` in `core/lockfile/lockfile.ts`). It cannot collide with another key: every npm install location has a `node_modules/` segment, `lockfileFromModel` refuses an entry id `#lockfile` as it refuses `#env`, a name node ends in `@*`, and `#env` is another literal.
  - **Its edges.** Every pnpm and yarn entry, and every npm install location, has an edge to it. It has an edge to every name node, and for npm to every install location. Every name the lockfile mentions (an entry's, a declared one, a dependency's or a peer's) now has its name node in the map; before, only a name that an unresolved reference or a peer pointed at had one. An entry's hash does not cover its edge to the node, which never moves.
  - **Its hash** follows the hubs' rule (entry 32): the SHA-256 of the canonical JSON of its sorted edge keys, form 1 in SMAP. A name that appears or disappears changes it; a copy that changes changes the name node it reaches, or for npm the location.
  - **So** a test that reaches any package reaches every package node, and any change to the resolved lockfile (a bump, a copy added or removed, a hoisting move) selects it, with a why-path through the node, such as `[test/a.test.ts, src/a.ts, p:npm:node_modules/a, p:npm:#lockfile, p:npm:node_modules/y]`.
  - **The planner judges unmapped inputs without the node.** It makes every test that reaches a package reach every package, which is no evidence that what a runner or a tool loads outside the graph is reached, the thing entry 29 guards. So `forwardReach` from the tests does not expand it, it is never an unmapped input itself, and neither is a name node whose only in-edge is from it, which is in the map only for it. Every escalation is the one `trommel-static-4` gave. Selection, the reverse reach from changed nodes, follows it. npm's shadow rule skips it.
  - **`inputs.ignore`** matches the node by the lockfile's path. It is never an escalation, so a pattern that matches a package (`node_modules/eslint`) now only exempts that package's escalation: a test that reaches any package still runs through the node.
  - **`diffLockfiles` and `trommel diff`** compare `nodes`, so they list the node as changed when a name appears or disappears, and name nodes as added, changed or removed. `trommel explain` shows paths through it, and `--to p:npm:#lockfile` names it.
  - **Not by layout** (spec §8.2): a narrower set for Plug'n'Play or isolated pnpm needs `.yarnrc.yml` and `.npmrc`, which the lockfile design keeps out.
  - **The engine id is `trommel-static-6`** (entry 26's rule; `main` took `trommel-static-5` for entry 57 first): a `trommel-static-5` map lacks the node, so planning from it would skip a phantom's test. Entries 45 to 50 merged together (`fix/handoff8-combined`, 2026-12-11), and this one bump covers them: entry 46 moves the fixture pins too, and the pins are those of the combined builder. Expect one run-all plan per cache until a push to `main` caches a `trommel-static-6` map.
- **Evidence.**
  - **Tests,** committed first in `52b16fd` (`587e7e1` before the rebase onto `a01518d`), where all 30 fail on the old engine: 16 in `lockfile.test.ts` (the node's edges, hash, dependents and what moves its hash, in npm, pnpm, Berry and classic yarn); the refused id in `model.test.ts`; in `plan.test.ts` a phantom bump that selects its test in each of the four formats, the package-level bump that now selects both packages in three, HANDOFF §10 item 18's escalation, and `inputs.ignore`'s narrower reach; and the soundness property in four layouts. 1,377 pass in 61 files on Windows 11 on top of `a01518d`; lint, typecheck and the zero-dependency check are clean.
  - **The lockfile soundness property** (`lockfile-soundness.test.ts`, `install-tree.ts`). Before, generated packages required only what they declared, and the property tolerated two residual misses (rulings R9 and R11: 4 in 700 runs of Berry's `node-modules`, 1 in classic yarn). Now each package may require one name it does not declare, and the oracle loads it as each layout does: pnpm from `.pnpm/node_modules`, which hoists the lowest version in use; hoisted layouts by position; Plug'n'Play by its fallback to the root workspace's declaration. No miss is tolerated. Before the fix it failed in all four layouts within 12 to 123 runs; after it, 700 runs of each pass.
  - **Two hand mutants.** Dropping the entries' edge to the node fails 20 tests, the property in all four layouts among them. Following the node in the unmapped-input reach fails 3, among them the item-18 test, where both escalations vanish.
  - **HANDOFF §10 item 18 is not answered by this.** Spec §8.2 says its root escalation "no longer fires". It still fires: the test above holds it, and the second mutant shows what would change. Under that mutant, a pnpm or yarn version bump of a root-declared package that nothing imports would still escalate, since its root lookup changes and the node does not point at lookups.
  - **es-toolkit's Finding 2** is fixed: a test that reaches `sandpack-vue3` reaches `p:yarn:@lezer/common@*` through `p:yarn:#lockfile`, and any test that reaches a package reaches whatever the fallback loads. An edit to `.yarnrc.yml` itself, `packageExtensions` included, escalates the root before and after: it is one of the review's 124 unreached root files (Precision costs, item 2), and this changes no escalation.
  - **The golden summaries.** `update` then `check` exit 0 on all six, with prettier's one `open` entry. Each summary moved in the engine id, the map's hashes and SMAP length, `counts.nodes.p` and `counts.edges.static` only, and 4 to 8 of its 100 sampled edges, each new one an edge to or from the node or from a name node new to the map. SMAP files grow by 4% (prettier) to 32% (hono); `p:` nodes by 63% (prettier) to 77% (hono). The tests that reach an uncertain file did not move. Each `REVIEW.md` has a dated correction line.
  - **This repository's last 70 non-merge commits,** planned by this branch and by `main`'s CLI (`graph --rev <c>^`, then `plan --mode shadow --static --head <c>`), select identical tests on all 70 commits up to `a01518d`: 629 of 4,238 test-file runs. None of them changes `package-lock.json`. Before the rebase, on the 70 up to `ecb1945`, it was 541 of 4,037, also identical; there the one commit that changed it, `7df0a5b`, already ran all 47 tests.
  - The fixture pins moved with the engine: `graph/golden.test.ts`'s hash (`p:` nodes 6 to 7), SMAP vectors 2 and 3, and vector 1's engine bytes, all in `docs/smap-format.md`.
  - **Merged with entries 46 to 50** on `fix/handoff8-combined` (2026-12-11), onto `main` at `3703641`. The pins were regenerated once for the combined builder: `graph/golden.test.ts`'s hash `1ad4d868…` (`p:` nodes 7), and vector 2 of `docs/smap-format.md` (3,945 bytes). 1,507 tests pass in 63 files. `tools/golden`'s `update` then `check` exit 0 on all six, with no disagreement and no `open` entry. This repository's last 70 non-merge commits up to `3703641`, planned by that `main`'s CLI and by the combined branch, select the same tests on all 70: 678 of 4,256 test-file runs.
- **Not done.**
  - **Precision.** Any lockfile change reruns every test that reaches a package, which on the six is every test. Under entry 29 nearly every real bump already did (entry 40), and the name node's own cost (HANDOFF §11) folds into this one. M2's records narrow it.
  - **A phantom require of a workspace package's name.** A third-party package that loads a workspace member by a name it does not declare loads repository files, and a workspace link's name node has no edge to them. It is coarse to close (every member's files) and not seen on the six. Suspended to M2 by Ojas on 2026-12-11 (entry 59).

## 46. A bare import of a workspace name also gets the edge of the lockfile's lookup (2026-12-07)

- **Context.** The foundation review's M6 (entry 27), probe 6: a bare import of a workspace package's name resolved to the member's files and had no `p:` edge. Where a nearer installed copy shadows the member's link for that importer, a bump of the copy reached nothing through the import. It is HANDOFF §8 item 3, and the golden findings prettier 1 (the one `open` entry, Task 10's class D), hono 2 and typescript-eslint 1. The resolver also claims the root package's name for every importer (`resolver.ts:718-720`), even outside the root's package scope, where Node does no self-reference: prettier's `scripts/release/run.js` loads the installed `prettier@npm:3.10.1`, and Trommel resolved it to the root's `package.json` only.
- **Decision** (confirmed by Ojas on 2026-12-11, entry 60).
  - **The rule.** In `resolveBare`, a name that is a workspace (a member, or the claimed root) keeps its targets, the member's files, and now keeps its package name too, with a new `Resolution.workspace` field. The builder then adds what any bare import gets: the edge of `lockfile.locate(name, importer)`. That is the importer's lookup when its package declares the name (case 1: a link lookup, or an installed copy), the name node when the lockfile knows the name but the importer's package does not declare it (case 2), or the missing-package node `p:npm:node_modules/<name>` (case 3, with no uncertainty: the member's files are targets). npm's `locate` walks the install locations as Node does, so it finds a nested copy before the root's link.
  - **Coarse, not "only when nearer".** The edge is added whether or not `locate` finds a copy nearer than the link, the member's own link included. Spec §8.1's narrower wording would leave an npm case open: an install location that an entry's dependency edge also reaches. A later nearer copy marks that location changed under npm's shadow rule, and since it is reached no escalation fires, while the importer had no edge. A link lookup's hash changes only when a declaration changes, so the extra edges cost almost no reruns.
  - **Per layout.** pnpm, isolated: case 1 is exact; its hidden hoisting (`.pnpm/node_modules`) is reached only from installed packages, and public hoisting is under the name node. Berry `node-modules`, hoisted: case 1 is exact, case 2 the name node. PnP: only declared names load, case 1. Classic yarn: members are linked at the root, and a range a member does not satisfy gets an entry of its own, case 1. npm: install locations, nearest first.
  - **The root claim stays** for every importer, a superset of Node's self-reference. Outside the root's scope the import now also has the copy's edge, which is what Node loads. Narrowing the claim would need to know whether some workspace links the root, which depends on declarations and the layout, and it would narrow almost nothing on the six.
  - **No lockfile:** a workspace import is uncertain (`<name>: there is no lockfile`), since which copy is nearest is unknowable. **An unparseable lockfile** gives the edges to the lockfile files, as for any bare import, beside the member's files.
  - **Unresolved stays unresolved.** A workspace import that finds no file, such as an unexported subpath, is `unresolved`, never `external`, so it stays uncertain as before.
  - **`shadowedWorkspaces`** keeps its count, the workspace and root names that the lockfile also installs as a copy, but no longer marks a gap: each import of such a name has the lockfile's edge. It says where a review looks.
  - **The engine is `trommel-static-6`.** The golden fixture's `src/a.ts` imports its workspace package `lib`, which now also has an edge to `p:npm:node_modules/lib`, so both golden pins moved. It is the same bump as entry 45's: the two merged together (`fix/handoff8-combined`, 2026-12-11), and the pins are those of the combined builder.
- **Evidence.**
  - 14 new tests: 9 in `test/graph/static.test.ts` (npm, pnpm with a link member and a root-scope import through the name node, Berry, classic yarn, the root's name from outside its scope, no lockfile, an unparseable lockfile, an unexported subpath, a member whose entry is missing) and 5 in `test/select/plan.test.ts` (a bump of the copy selects the importer's test with no escalation, on each of the four formats; a bump of the root's copy selects the out-of-scope test). All but the missing-entry test failed before the fix. Three tests of entries 53 to 55, whose fixtures import a workspace package with no lockfile, now expect the no-lockfile cause as well.
  - Three hand mutants, each caught: dropping the package name in the workspace branch (20 tests fail), `external` for a workspace import (1, the missing-entry test: since entry 54 an unexported subpath has a reason, so it is unresolved anyway), and the no-lockfile condition without workspaces (4).
  - `npm test` (1,363 tests in 61 files), `lint`, `typecheck`, `check:deps` and `scripts/check-dco.ts` pass.
  - Golden graphs: `update` and `check` exit 0 on all six. Against `main`'s summaries, static edges grew by 682 in excalidraw, 462 in typescript-eslint, 439 in vuejs/core, 310 in es-toolkit, 36 in hono and 3 in prettier, and no uncertain file or test count moved. On the earlier base `ecb1945`, a diff of the maps found only added edges, and no node hash or uncertain cause changed. The new `p:` nodes are name nodes and missing-package nodes of workspace names that some importer does not declare. prettier's `open` entry no longer occurs and is removed: its summary shows 0 disagreements. The REVIEW.md files of prettier, hono and typescript-eslint carry dated corrections.
  - Precision: in excalidraw, vuejs/core, prettier and typescript-eslint, every test that reaches a new name node or missing-package node already reaches an uncertain file, and hono's one such test runs on every plan. es-toolkit's 18 tests now reach `p:yarn:es-toolkit@*`, whose hash changes only when a declaration or a copy of `es-toolkit` changes: the one real cost.
  - The 70-commit planner replay on the base `a01518d`: 629 of 4,238 possible test-file runs, identical to the base's CLI.
- **Not done.** The oracle still links every member for the whole repository, so the check cannot show a shadowed member as a disagreement (HANDOFF §11). The map has the edge regardless.

## 47. Nested project lockfiles: a bare import below one is uncertain (2026-12-10)

- **Context.** HANDOFF §8 item 8, ruled during prettier's review (its Finding 2) and widened by excalidraw's Finding 4. Only the root lockfile is read. A directory that holds its own lockfile is a project of its own once someone installs there: Node walks up from the importer and finds that project's `node_modules` before the root's, so a bare import below it can load a copy the root lockfile does not describe. In prettier's `scripts/release`, 24 imports in 14 files linked the root's copies of five packages; in excalidraw's `dev-docs`, `src/components/Highlight.js` linked the root's `react@19.0.0` while `dev-docs/yarn.lock` installs 18.2.0. excalidraw's `examples/with-nextjs/yarn.lock` is the contrast: a stale lockfile of a workspace member, which Yarn 1 ignores.
- **Decision** (coarse and sound; confirmed by Ojas on 2026-12-11, entry 59).
  - **A nested project** is a directory, not the root, that holds a file with a lockfile name the root's detection knows (`package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`, `bun.lockb`) and is no workspace member directory (`core/lockfile/nested.ts`).
  - **Below it,** in the deepest such directory, each bare or `#` import that is no builtin, of any runtime kind but `url` and `glob`, makes its file uncertain, with the reason `<specifier>: <dir> has its own lockfile`. The file also gets an edge to each of the project's lockfiles. The edges the import got from the root lockfile stay.
  - **The cases the item named:**
    - a lockfile in a directory that is no member: the rule above;
    - in a member's subdirectory: the same, since that directory is no member either;
    - in a member's own directory: ignored. npm, Yarn 1, Berry and pnpm's default shared lockfile install a member from the root lockfile, which is how Trommel links it;
    - unparseable, or of a format Trommel does not read: the same rule, since a nested lockfile is never parsed;
    - a workspace package imported by name below a nested project: uncertain too, since that project's install may hold a registry copy (prettier's `scripts/release/run.js` imports `prettier/package.json`);
    - a change to a nested lockfile reaches the tests of every file linked to it, which run anyway. One that no file is linked to stays an unreached file, which escalates its owning package (entry 29), as before.
  - **`readLockfile` does not change,** so the planner and `trommel diff` read the same root lockfile as before.
  - **Not resolved through the nested lockfile.** A second lockfile model would be precise, but a nested lockfile may be of a format or version Trommel does not read, and uncertainty is sound for all of them.
  - **The pass** runs after the per-file loop of `buildStaticMap` and lexes again only the files below a nested project, so that loop and `addResolution` are untouched. `tools/golden`'s `causeClass` groups the new reason by project.
  - **An import the engine adds or follows** (added on `fix/handoff8-combined`, 2026-12-11) is no record of the file's own: the JSX automatic runtime's (entry 44), a loaded stylesheet's bare `@import` (entry 48), or a runner alias's package (entry 49). Below a nested project such an import took the root lockfile's copy unseen. So, after the records, a file below a nested project that wrote no bare import and has an edge to a `p:` node is uncertain, one reason per package, `<p: key>: <dir> has its own lockfile`, and depends on the project's lockfiles. The pass now runs after the loaded files' pass, so a stylesheet's edges are in the map. Tests: `c18324d` (two fail before the fix, two guards); fix `07133a9`; a hand mutant that drops the edge pass fails the two. On the six it adds causes to hono's `benchmarks/jsx` files, which were uncertain already, and no uncertain file.
  - **The engine stays `trommel-static-6`,** which this ships with (entries 45 and 46, merged together): no map of that engine has been cached.
- **Evidence.**
  - **Tests,** committed first in `452da2d`: 8 new. 5 fail before the fix: two builder tests in `static.test.ts` (the rule, with relative, builtin, type-only and `#` imports, and an unparseable lockfile; the deepest project and a member's subdirectory), one plan test in `plan.test.ts` (a test that reaches such a file runs on every plan, and a bump of the nested lockfile escalates nothing), and two `causeClass` cases. 3 pass before and after, as guards: a member's own lockfile changes nothing, a tree with no nested lockfile is unchanged, and a root lockfile bump selects as before. 1,385 pass in 61 files on Windows 11; lint, typecheck and the zero-dependency check are clean.
  - **Hand mutants.** Dropping the uncertainty, so that such a file keeps only its edge to the nested lockfile, fails the three tests of the rule. Dropping the member exclusion fails the two guards that hold a member's own lockfile.
  - **The golden summaries.** `update` then `check` exit 0 on all six. Three moved, by this rule only:
    - **prettier:** 13 more uncertain files (527): 11 in `scripts/release`, the 11 its review counted as not uncertain, and 2 in `scripts/tools/eslint-plugin-prettier-internal-rules`, a precision cost, since that project installs nothing. Files already uncertain in `scripts/tools/bundle-test` and `website` gain the reason. 46 more static edges. The tests that reach an uncertain file stay 1,610 of 1,610. `scripts/release/run.js` is now uncertain, so the check no longer compares it, and the one `open` entry of `accepted.json` matched no finding: stale, so it is removed, not accepted. That instance is now safe; the root name claim behind it is still HANDOFF §8 item 3, with hono's and typescript-eslint's findings.
    - **excalidraw:** `dev-docs/src/components/Highlight.js` is uncertain (21 files), and 7 files of `dev-docs` that were uncertain gain the reason. 9 more static edges, and one new sampled edge, from that file to its `u:` node. No test reaches `dev-docs`, so the tests that reach an uncertain file stay 154. `examples/with-nextjs` is a member, and nothing there moved.
    - **hono:** 22 files of `benchmarks/jsx`, `benchmarks/query-param` and `benchmarks/routers`, each a project with its own lockfile and already uncertain, gain the reason; 25 more static edges, to those lockfiles.
    - vuejs/core, es-toolkit and typescript-eslint did not move.
  - **This repository's last 70 non-merge commits,** planned by this branch and by `main`'s CLI at `a01518d` as in entry 45, select identical tests on all 70: 629 of 4,238 test-file runs.
- **Not done.**
  - **Precision.** A file below a nested project always runs its tests, even where the project installs nothing, and a tsconfig `paths` alias below one counts as bare.
  - **pnpm's `shared-workspace-lockfile=false`,** set in `.npmrc`, which Trommel does not read, gives each member its own lockfile, which this rule ignores.
  - **An alternative for M4** (entry 59): keep the edge to the project's lockfiles and drop the uncertainty, so the file's tests run only when such a lockfile changes.

## 48. A file that an import loads and the engine does not lex is followed or uncertain (2026-12-07)

- **Context.** The foundation review's M6 (entry 27), probe 3, and HANDOFF §8 item 1: an import of a `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet file gave a plain target, whose own imports were neither followed nor flagged. A runner that compiles such a file loads files the graph does not link, so a test could be skipped when one of them changed. The six golden reviews found it five times: excalidraw 2, vuejs/core 2, es-toolkit 3, prettier 4 and typescript-eslint 2. No suite of the six compiles such a file. The same gap covers a file with no extension, which Node's CommonJS loader runs as JavaScript (es-toolkit's `.yarn/sdks/typescript/bin/tsc`).
- **Decision** (confirmed by Ojas on 2026-12-11, entry 61). After the per-file loop, the builder takes every target of an import record that is not a URL and not a module (`isModule`), and judges each once by its path (`graph/loaded.ts`, `loadedKind`):
  - **Data** (JSON, JSON5, YAML, TOML, CSV, text, `.node`, source maps, web manifests, PDFs, images, SVG, fonts, audio and video) is a dependency by its bytes alone: the edge already there is enough. A `.d.ts` file is a module and needs nothing.
  - **A stylesheet** (`.css`, `.pcss`, `.postcss`, `.scss`, `.sass`, `.less`) is scanned by `lex/css.ts`, a small scanner of its own, not the TypeScript lexer. It reads `@import` (the first part of each comma list, Less option groups skipped), `@use`, `@forward`, `@reference`, `@plugin`, `@config`, `@value … from`, `composes: … from`, `meta.load-css(` and `url()`, with comments, strings and escapes, `//` comments outside plain CSS, and the indented syntax's newline-ended statements.
    - **Each literal links to every candidate a preprocessor may pick,** existing ones as edges and absent ones as ⊥ nodes, so a candidate that appears changes the stylesheet. Relative first, as Sass, Less, postcss-import and Vite's `preferRelative` do: for Sass the partial `_x`, `.scss`, `.sass` and `.css`, the import-only `.import.scss`, and `_index` or `index`; `.less` for Less; `.css`, `index.css` and `package.json` (which makes the stylesheet uncertain if present) for plain CSS. Only when no candidate exists does a bare-looking specifier go to the resolver, and through it the lockfile.
    - **What a stylesheet loads is followed in turn,** through a worklist, so a partial that a partial `@use`s is reached.
    - **A `url()` target is data,** as a module-relative URL is (entry 26): an edge, never followed, and a missing one is no uncertainty. `sass:` modules are built in.
    - **Uncertain:** an interpolated or otherwise non-literal specifier, a scheme or protocol-relative URL in a rule that loads (`@import 'https://…'`), a root-relative path, a `~/` or `pkg:` alias, a path outside the repository or through a symlink or submodule, a package stylesheet entry that the resolver finds in the repository, an unterminated comment, string or `url(`, and bytes that are not UTF-8.
  - **Anything else** (`.vue`, `.svelte`, `.astro`, `.mdx`, `.md`, `.html`, `.wasm`, Stylus, a file with no extension, any other kind) gets a `u:` node of its own, with the cause ``a <ext> file that is imported is not lexed, so its own imports are unknown``. The node is the loaded file's, not the importer's, so every importer reaches it, through a glob, a dynamic import or a mock too. `.wasm` is code, since the ES module integration resolves its imports.
  - **The CLI reads the bytes** of every stylesheet in the tree beside the lexed files (`StaticInput.sources`); a missing one is a builder error, as for a lexed file.
  - **No engine change of its own** (entry 26's rule). A map from the older builder lacks only edges and uncertainty that were missing anyway, so planning from it is no less safe than before. Neither fixture pin moved: `graph/golden.test.ts` and `smap/golden.test.ts` pass unchanged. It merged with entries 45 to 50 and ships under their `trommel-static-6`.
- **Why it is sound.** Every loaded file is in one of three classes. Data cannot load anything, so its bytes are all it brings. A stylesheet's loads are followed to every file a preprocessor could choose, absent ones included, and whatever the scanner cannot read makes it uncertain. Everything else is uncertain, and uncertainty means run. The class is decided by the path alone, so a new kind defaults to uncertain.
- **The cost on the six.** No test of the six newly reaches an uncertain node, so no test is forced.
  - **excalidraw:** 694 more static edges, all from its 85 loaded stylesheets, and 32 more file nodes: three stylesheets that only `@use` reached, four `Assistant` fonts by `url()`, and 25 absent Sass candidates.
  - **vuejs/core:** 4 uncertain files: two `App.vue` files, and `download/template/index.html` and `README.md`, which `download.ts` imports with `?raw` (a precision cost: Vite reads them as text).
  - **es-toolkit:** 15 uncertain files, the `.vue` components the VitePress theme imports; no test reaches the theme.
  - **prettier:** 1 uncertain file, `website/playground/header.vue`. Every test reaches it through the root URLs, but every test ran already.
  - **typescript-eslint:** 1 more edge, from `custom.css` to `prism.css`.
- **Evidence.**
  - **Tests.** 39 new: 22 in `lex/css.test.ts` (each rule form and dialect, comments, strings, escapes, interpolation, Less variables and option groups, the indented syntax, the diagnostics); 14 in `static.test.ts` (a `u:` node of its own for each of `.vue`, `.svelte`, `.astro`, `.mdx`, `.md` and `.html`; a file with no extension; a glob, a dynamic import and a mock; data and declaration files stay plain; a URL-only or unimported file is untouched; the stylesheet follow with its ⊥ candidates; every uncertainty cause; a bare stylesheet through the lockfile; no build without a stylesheet's bytes); and 3 in `plan.test.ts` (an edited Sass partial selects its test with the path `test → r:src/a → src/a.ts → src/a.scss → src/_vars.scss`; an appearing candidate selects it; a test that loads a `.vue` file always runs). Before the fix 15 of the 17 builder and planner tests failed; the other two guard what must not change (data, and a target only a URL names). One test of entry 56 changed: its case-insensitive glob loads `src/Plugins/D.TS`, which no lexer reads (extensions match case-sensitively), so that file is now uncertain. 1,388 pass on Windows 11 on top of entries 51 to 57; lint, typecheck and `check:deps` are clean.
  - **Two hand mutants.** Dropping the `u:` node for an unlexed file (`b.uncertain(path, unlexedCause(path))`) fails the 9 tests of that rule. Dropping the worklist's `queue.push(target)` fails the stylesheet-follow test.
  - **Golden graphs.** `check` exits 0 on all six with no new disagreement. Against `main` at `trommel-static-5`, five summaries moved, as above; hono's did not. The vuejs/core and es-toolkit samples moved (edges to new `u:` nodes entered each), and their reviews' sample tables and references were renumbered to the summaries.
  - **This repository's last 70 non-merge commits** (to `a01518d`), planned by `main`'s CLI and by this branch's, select the same tests on all 70: 629 of 4,238 test-file runs each. This repository loads no stylesheet and no unlexed file by import.
- **Not done.**
  - **Runner config for stylesheets.** Sass load paths, Less `paths` and bundler aliases are not read, like the runner aliases of HANDOFF §11: a configured load path that would win over the relative candidates and the lockfile is not seen. Suspended to M2 by Ojas on 2026-12-11 (entry 59).
  - **Tailwind `@source` and v3's `content` globs** are not followed: they read files as text to build CSS.
  - **Precision.** A `?raw` or `?url` import of a code-kind file is uncertain, though Vite reads it as text. A `.vue` file's `<script>` could be lexed instead of the whole file being uncertain; M4 may do that.
  - **Not yet seen in CI.**

## 49. Runner aliases that `trommel.config.json` declares (2026-12-10)

- **Context.** HANDOFF §8 item 9 and vuejs/core's finding 1. Vitest's `resolve.alias` sends `vue` to `packages/vue/src/index.ts`, but Trommel reads no runner config before M2, and where a tsconfig sets no `paths` it follows the workspace name to `packages/vue/index.js`. An aliased specifier that also resolves without the alias lands on another file than the one that runs, and a test that reaches only the alias's file is skipped when it changes. The same holds for Jest's `moduleNameMapper`. And an `import.meta.glob` pattern such as `'@/plugins/*.ts'`, which Vite places only through an alias, was joined to the importer's directory and matched nothing, silently.
- **Decision (confirmed by Ojas on 2026-12-11, entry 61).** Design (a) of the two the lane weighed: the aliases are declared in `trommel.config.json`, plus one default that needs no config.
  - **`aliases`** is a list of `{ "find", "replacement", "regex"? }`. A string `find` matches the whole specifier or a prefix that a `/` follows, as Vite's does; with `regex: true` it is a regular expression, as Vite's RegExp `find` and Jest's mapper keys, and `$1` in the replacement refers to its groups. A `replacement` is `./` and a path from the repository root, or a package specifier. `config.ts` validates them (no absolute path, no `..` out of the repository, no backslash, a regex that compiles), `rulesOf` passes them on, and the CLI hands them to `StaticInput.aliases`.
  - **Every alias that matches a record is applied, on top of the record's own resolution** (`graph/alias.ts`, `addAliased` in the builder). A repository path becomes a specifier relative to the importer, and the resolver resolves it as any other, so its edges, hubs and ⊥ probes are the resolver's own, which the planner recomputes by key. Order does not matter: a runner applies the first match, and the union covers it whatever the order, and the config of more than one runner. A rewrite that resolves to nothing is `unresolved`, and one whose regex group leaves the repository is uncertain, so the importer runs. URL records are left alone.
  - **An aliased glob pattern is rewritten** the same way. An exclusion that more than one alias matches is dropped, which only adds matches, and an aliased pattern with a `base` makes the file uncertain.
  - **The default without a config:** a glob pattern that is neither relative, root-relative, `**` nor a `#` import, and that no declared alias matches, makes its file uncertain. Vite rejects such a pattern unless an alias places it.
  - **What is sound by default, and what needs the config.** Without `aliases`, an aliased import whose specifier resolves nowhere is `unresolved`, and so runs (as before), and an aliased glob is uncertain (new). A specifier that also resolves without its alias, as vuejs/core's `vue`, needs the alias declared; until M2's plugin exports the runner's aliases, that stays a limit (HANDOFF §11). Option (b), scanning runner configs by default, was rejected: config files are JavaScript that computes its aliases (`scripts/aliases.js` lists a directory at run time), so a scan would be either partial, which is unsound, or so coarse that every test reaches every file.
  - **`tools/golden`'s vuejs/core config mirrors its 15 Vitest aliases,** in Vite's order, each to `./packages/<p>/src/index.ts`.
  - **No engine change of its own** (entry 26's rule). A map built without aliases lacks only edges and uncertainty that were missing anyway, and a change to `trommel.config.json` already makes the planner run everything (§3.5). Neither fixture pin moved. It merged with entries 45 to 50 and ships under their `trommel-static-6`.
- **Evidence.**
  - **Tests.** 17 new, and `rulesOf`'s default test now names `aliases: []`: 9 in `cli/test/config.test.ts` (8 rejected configs and the accepted forms), 7 in `static.test.ts` (the gap without aliases; the alias's file on top of the static target; every matching alias, so a prefix that names no file makes the importer uncertain; a bare replacement and a regex with groups; a regex group that leaves the repository; an aliased glob, and one that needs an undeclared alias; URLs, relative imports and unmatched names untouched) and 1 in `plan.test.ts` (an edit to the alias's file affects the test through it, where without the alias only the unreached-file backstop runs it). Before the fix 16 failed (15 new and the default test); the gap test and the untouched-records test guard what must not change. 1,405 pass on Windows 11; lint, typecheck and `check:deps` are clean.
  - **A hand mutant** that dropped the builder's `addAliased(...)` call fails the 6 builder and planner tests of the feature.
  - **Golden graphs.** `check` exits 0 on all six. Only vuejs/core's summary moved: 440 more static edges and 2 more `r:` hubs from the 459 sites the aliases match, 1 more uncertain file (`packages-private/sfc-playground/src/vue-server-renderer-dev-proxy.ts`, whose `vue/server-renderer` the `vue` alias turns into `packages/vue/src/index.ts/server-renderer`, no file) and one more `not found` reason in `vue-dev-proxy-prod.ts`. The check reads one file fewer, since it does not read an uncertain file, and the config's blob and the golden tree changed. No test newly reaches an uncertain file. Two sampled edges left and two alias edges came in; the review's table is renumbered.
  - **This repository's last 70 non-merge commits** (to `a01518d`), planned by `main`'s CLI and by this branch's, select the same tests on all 70: 629 of 4,238 test-file runs each, the same as with DECISIONS 48 alone. This repository declares no aliases and has no aliased glob.
- **Not done.**
  - **Undeclared aliases** on a specifier that also resolves without them, until M2 exports the runner's resolution config. Suspended to M2 by Ojas on 2026-12-11 (entry 59).
  - **A Vite `customResolver`, an alias that a plugin adds, and Sass or Less load paths** are not expressible in `aliases`.
  - **Not yet seen in CI.**

## 50. A `file:`, `link:` or `portal:` dependency is followed to its directory (2026-12-10)

- **Context.** The foundation review's M6 (entry 27), probe 5: a dependency linked or copied from a directory that is not a workspace member got a `p:` node, with the hash `link:<dir>` or the entry's content, and no edge to that directory's files. An edit there reached no importer, so it escalated the root (entry 29) instead of selecting the tests that load it. It is HANDOFF §8 item 2. `fileLinks` is 0 on the six, so no review found it.
- **Decision** (confirmed by Ojas on 2026-12-11, entry 60).
  - **Where the links come from.** The resolver gathers, once, every directory or tarball a name is linked or copied from: each `file:`, `link:` and `portal:` declaration in the package.json of the root, of every workspace member and, in turn, of every linked directory, the root's `resolutions`, `overrides` and `pnpm.overrides` included (an override's selector names its package last); and the lockfile's own links, through one optional accessor, `Lockfile.links`. npm gives its link entries' `resolved` directories; a model gives its link references and its `file:`, `link:` and `portal:` entries, pnpm's path from the lockfile's directory and Berry's from the workspace its `locator` names. So an override that only the lockfile shows is followed too. Paths are POSIX from the repository root, `../`-prefixed outside it.
  - **Followed as a workspace member is.** A bare import of such a name resolves into each directory, a superset over importers, whether the install links it (npm, pnpm and Berry `link:`, Berry `portal:`) or copies it (pnpm and Berry `file:`, classic yarn): the copy is made from the directory, so the same edges are sound. A directory with no package.json gives its index, or the subpath as a plain path, as Node does. The package.json files read are configs of the import.
  - **The import keeps its package name,** so the lockfile's edge stays. With no lockfile it is uncertain, as a workspace import is (entry 46). When the linked directory gives no file it is unresolved, never external.
  - **A tarball in the repository** (`file:x.tgz`) is a target, so the import has an edge to its `f:` node; an absent one is a ⊥ node.
  - **A path outside the repository** makes the importer uncertain (`<name> is linked outside the repository (<path>)`): no edge can reach files that are not in the tree.
  - **Classic yarn's `file:` entry** has neither `integrity` nor `resolved`, and its reader refuses it, so such a lockfile is unparseable (L3 when it changes). The declaration is still followed. Reading that entry is the reader's change, not this one.
  - **No engine change of its own:** the golden fixture has no such dependency, so no pin moves from entry 46's, and this ships under entries 45 and 46's id, `trommel-static-6`, with which it merged.
- **Evidence.**
  - 18 new tests, each failing before the fix: 14 in `test/graph/static.test.ts` (npm's link entry, and one no declaration shows; pnpm's `link:`, a copied `file:` directory and a link only the lockfile has; Berry's `link:`, `portal:` and `file:`; classic yarn's `file:` and `link:`; a directory outside the repository; a tarball in the repository; a directory with no package.json; one where nothing resolves) and 4 in `test/select/plan.test.ts` (an edit in the linked directory selects the importer's test with no escalation, on each format).
  - Hand mutants, each caught: the package.json branch never taken (9 tests fail), no uncertainty for an outside path (1), the model's links empty (1), npm's links empty (1), and `external` for a linked directory that gives no file (1).
  - `npm test` (1,381 tests in 61 files), `lint`, `typecheck`, `check:deps` and `scripts/check-dco.ts` pass.
  - Golden graphs: `update` changes no summary, and `check` exits 0 on all six: none has such a dependency.
  - The 70-commit planner replay on the base `a01518d`: 629 of 4,238 possible test-file runs, identical to the base's CLI.
- **Not done.** The links are a superset over importers: an importer that does not declare the name also follows the directory. The classic yarn reader's refusal of `file:` entries stays.

## 51. Lexer call forms, `vitest` receiver, and `import.meta.glob` `caseSensitive: false` (2026-12-07)

- **Context.** Triage of the lexer and resolver review (batch B1 plus F3c and X2, and decisions D2, D3, D4, D6, D7) identified silent drops in `packages/core/src/lex/ts.ts`:
  - generic type arguments before `(` (`import.meta.glob<T>`, `vi.importActual<T>`, `jest.requireActual<T>`, etc., finding F1) and `vitest.<method>(...)` (X2);
  - optional-chaining calls (`require?.()`, `require.resolve?.()`, `module?.require?.()`, `import.meta?.resolve?.()`, `createRequire?.()`, and mock/actual optional calls, F12);
  - calls with a literal/template argument followed by an ASI block statement on the next line (`require('./x')\n{}`, F11);
  - `require.resolve('./x', { paths })` dropping the second argument when the specifier is relative or `/`-rooted (F10, D4);
  - `dontMock`, `deepUnmock`, and `unstable_mockModule` absent from `MOCK_METHODS` (D3);
  - `import.meta.glob(..., { caseSensitive: false })` ignoring `caseSensitive` (F3c);
  - exact `.js` specifiers when both `foo.js` and `foo.ts` are committed (F2, D2): kept as-is per entry 17 and documented in [HANDOFF.md](HANDOFF.md) §11.
- **Decision.** In `packages/core/src/lex/ts.ts`:
  - **Type arguments (`skipTypeArgs`, `callOpen`) and `vitest` receiver.** Added `'vitest'` alongside `'vi'` and `'jest'`. `callOpen` accepts optional `?.`, balanced `<...>` type arguments, and optional `?.` before `(` across `import.meta.{glob,globEager,resolve}`, `vi`/`vitest`/`jest` methods, `require`, `module.require`, `.resolve`, `createRequire`, and bound `createRequire` aliases (in both the pre-pass and main pass). `skipTypeArgs` tracks `bracketDepth` (`()[]{}`) separately from `angle` so semicolons inside object types like `<{ a: string; b: number }>` do not abort, handles `>>` (-2) and `>>>` (-3) when `bracketDepth === 0` while leaving `=>` and `>=` intact, and advances templates via `after()`. `import<T>(` remains a non-call signature (entry 14). In `Scanner.scanPunctuator`, `?.` sets `regexOk = false` so `?.<T>()` in `.tsx`/`.js` is not mis-scanned as JSX.
  - **Mock methods (D3).** Added `'dontMock'`, `'deepUnmock'`, and `'unstable_mockModule'` to `MOCK_METHODS`, matching the golden oracle's `JEST_MOCK`.
  - **ASI block heuristic (F11).** `call()` treats `name(...) {` as a method definition only when `!isLiteral(arg) && kinds[arg] !== T_TEMPLATE_SUBST`, preserving class/object methods while recognizing `require('./x')\n{}`, ``require(`./x`)\n{}``, `require('./a' + b)\n{}`, and ``require(`${d}/x`)\n{}``.
  - **`require.resolve` second argument (F10, D4).** When `kind === 'require-resolve'` has a non-empty second argument (ignoring trailing commas) and the first literal is `.`, `..`, or starts with `./`, `../`, or `/`, `call()` emits `specifier: null` (uncertain). Bare specifiers (e.g. `require.resolve('pkg', { paths })`) keep their literal record, `import.meta.resolve`'s second argument stays ignored, and nested `new URL` stays as in entry 26.
  - **`import.meta.glob` `caseSensitive: false` (F3c).** The options parser walks `{ ... }` at `depth === 0` (using `after()` so templates and nested objects like `{ query: { base: 'x' } }` do not clobber top-level `base` or `caseSensitive`). Any `caseSensitive` property other than exact literal `true` folds patterns before storing, in a form compatible with `globToRegExp` (`glob.ts` escapes `[` inside `{...}`): ASCII letters outside `{...}`/`[...]` become `[aA]`; inside `[...]` leading `!`/`^` and same-case ranges are preserved (`[!a-c]` -> `[!a-cA-C]`) while cross-case ranges or unclosed `[` fall back to `patterns: null`; inside flat `{...}` (no nested `{`, `[`, `*`, `?`, at most 64 expanded strings) alternatives are cartesian-expanded without `[`, else `patterns: null`. When `caseSensitive: false` and `base` is set, ASCII letters in `base` are folded too (or `patterns: null` if `base` contains glob metacharacters `[*?[\]{}!]`).
  - **Exact `.js` paths with a TypeScript twin (D2).** No code change (`resolver.ts` keeps entry 17's exact-path-first rule); [HANDOFF.md](HANDOFF.md) §11 notes that TS-first loaders (`tsx`, `ts-node` ESM loader) can pick `foo.ts`.
  - **Engine id stays `trommel-static-4`.** Neither `golden.test.ts` nor `golden.smap` moved, and map/glob formats are unchanged.
- **Evidence.**
  - **Tests.** 17 new tests (14 in `packages/core/test/lex/lexer.test.ts` covering F1, X2, D3, F12, F11, F10/D4, F3c, plus expanded `generated programs` property cases; 3 end-to-end tests in `packages/core/test/graph/static.test.ts`). All 17 failed before the fix and pass after it. All 4 triage harness cases (`f01.mjs`, `f03c.mjs`, `f10-12.mjs`, `x2.mjs`) produce the expected edges / `u:` nodes and `would run` verdicts in `trommel explain`.
  - **4 hand mutants, all caught:** dropping `bracketDepth === 0` on `;` in `skipTypeArgs` (1 failed), dropping `?.` in `callOpen` (3 failed), disabling `caseSensitive: false` folding in `glob` (5 failed), and dropping the `require.resolve` second-argument check in `call` (1 failed).
  - **Full gate.** `npm run lint` (0 errors, 0 warnings), `npm run typecheck` (0 errors), and `npm run check:deps` (0 errors) are clean. In `npm test`, 60 of 61 test files (1,284 tests) pass; `tools/corpus/test/publish.test.ts` has 8 pre-existing failures on Windows due to global git `safe.bareRepository=explicit`.
  - **Golden graphs.** `fetch`, `update`, and `check` exit 0 across all six repositories (only prettier's 1 pre-existing `open` entry). Five summaries are unchanged; `tools/golden/repos/prettier__prettier/summary.json` moved (`uncertainFiles`: 514 → 513, `lexer unterminated-jsx`: 195 → 193, `unparsed`: 622 → 623) because `tests/format/flow/typeapp-call/typeapp_call.js` (`o.m?.<T>(e);` / `f?.<T>(e);`) is no longer mis-scanned as `unterminated-jsx` after `?.` sets `regexOk = false`, and then enters TypeScript's parser check where Flow syntax counts as unparsed.
  - **70-commit history replay.** Identical selections (`run` minus `wouldSkip`) on all 70 non-merge commits of `origin/main` (`541 / 4037` on baseline and branch, 0 differing commits, 0 errors).

## 52. `require` used as a value yields a non-literal `require` record (2026-12-07)

- **Context.** [HANDOFF.md](HANDOFF.md) §8 item 6 flagged that `require` used as a value (`const r = require; r('./x')`, `foo(require)`, `load = require`, `cond ? require : f`, `require.apply(...)`, `require.call(...)`, `require.bind(...)`, `{ require }`, `[require]`, `return require`) produced no import record and no uncertainty, leaving files such as `vuejs/core`'s `packages/compiler-sfc/src/style/preprocessors.ts:25,85,118`, `toss/es-toolkit`'s `.yarn/releases/yarn-4.12.0.cjs:4`, and `prettier/prettier`'s `.yarn/releases/yarn-4.18.1.cjs:4` (whose Yarn shims precede `eval("require")` and computed `"require"`) silently certain.
- **Decision.** In `packages/core/src/lex/ts.ts`:
  - **Bare `require` value uses.** When `require` is not consumed by `import x = require(...)`, not a property access on another object (`afterDot(i)`), not a `function` declaration name (`function require` / `function* require`), and not a direct `require(...)` or `require.resolve(...)` call, `isBareRequireValue` checks syntactic context before emitting `{ kind: 'require', specifier: null }`:
    - **Exempted non-value forms:** `typeof require`, `break`/`continue` labels, safe member reads (`require.cache`, `require.extensions`, `require.main` when not `.require`, and `require.resolve.paths`), type prefixes (`as`/`satisfies`/`is`/`type require =`/`type require<`), declaration prefixes (`const`/`let`/`var`/`using`/`class`/`interface`/`enum`/`namespace`/`module`), assignment/arrow LHS (`require = ...`, `require => ...`), TS optional/return-type syntax (`require?: ...`, `(): require`, `: require = ...`), and a lazy bracket/statement context pass (`getNonValueRequires`) distinguishing object/label keys (`{ require: v }`, `require: stmt`) from ternary consequents (`cond ? require : f`) and `case require:`, as well as destructuring patterns (`const { require } = ...`, `({ require } = ...)`, `const [require] = ...`), parameter bindings vs defaults (`(require) =>` vs `(load = require) =>`), `import`/`export ... from`/`export type`/`enum`/`interface`/type-object bodies, `class` member names/types (while catching field initializers `x = require` and method bodies), and type annotations (`var a: require = 42`, `(x: require) =>`).
  - **`module.require` and `require.main.require`.** Value uses of `module.require` (without `(` / `.resolve(` and not `typeof module.require`) emit `{ kind: 'require', specifier: null }`. Calls and value uses of `require.main.require` (and `require.main?.require`, matching `tools/golden/src/oracle/sites.ts:142`) emit `{ kind: 'require', specifier: null }` (`literalOk = false` because `require.main` resolves relative to the entry module, not the importing file).
  - **Engine id stays `trommel-static-4`.** Neither `packages/core/test/graph/golden.test.ts` nor `packages/core/test/smap/golden.test.ts` moved (`golden-fixture.ts` has no `require`), and map/glob formats are unchanged.
- **Evidence.**
  - **Tests.** 4 new tests: 3 in `packages/core/test/lex/lexer.test.ts` (bare value forms; Yarn shim, `Function` methods, indexing, `module.require`, `require.main.require`, uncalled `require.resolve`; negative cases covering `typeof`, safe members, object keys, destructuring/param/var/function/import/export bindings, enums, class fields, labels, and types) and 1 end-to-end test in `packages/core/test/graph/static.test.ts`. The 3 positive tests failed before the fix and pass after it.
  - **2 hand mutants, both caught:** removing the `push('require', i, null)` call in `isBareRequireValue` (2 failed in `lexer.test.ts`, 1 failed in `static.test.ts`), and removing `f.ternary === 0` from the `:` key check in `getNonValueRequires` (2 failed in `lexer.test.ts`).
  - **Full gate.** `npm run lint` (0 errors, 0 warnings), `npm run typecheck` (0 errors), and `npm run check:deps` (0 errors) are clean. In `npm test`, 60 of 61 test files (1,288 tests) pass; `tools/corpus/test/publish.test.ts` has 8 pre-existing failures on Windows due to global git `safe.bareRepository=explicit`.
  - **Golden graphs.** `fetch`, `update`, and `check` exit 0 across all six repositories (only prettier's 1 pre-existing `open` entry). `honojs/hono`, `excalidraw/excalidraw`, and `typescript-eslint/typescript-eslint` are unchanged. Only the three expected summaries moved:
    - `tools/golden/repos/toss__es-toolkit/summary.json`: `uncertainFiles` 18 → 19 (`.yarn/releases/yarn-4.12.0.cjs` uncertain on its 3 line-4 value uses);
    - `tools/golden/repos/vuejs__core/summary.json`: `uncertainFiles` 44 → 45 (`packages/compiler-sfc/src/style/preprocessors.ts` uncertain on `load = require` at lines 25, 85, and 118);
    - `tools/golden/repos/prettier__prettier/summary.json`: `uncertainFiles` 513 → 514 (`.yarn/releases/yarn-4.18.1.cjs` uncertain on its 3 line-4 value uses; `tests/format/flow/flow-repo/require/require.js` gains line 35 `require.call(null, "DoesNotExist")`).
  - **70-commit history replay.** Identical selections (`run` minus `wouldSkip`) on all 70 non-merge commits of `origin/main` (`541 / 4037` on baseline and branch, 0 differing commits, 0 errors).

## 53. Postfix `!` regex state and `ambiguous-slash` across `}` and ASI boundaries (2026-12-07)

- **Context.** Finding F8 (triage B5, D8) found three `regexOk` edge cases in `packages/core/src/lex/ts.ts`:
  1. TypeScript's postfix non-null assertion `!` (`a! / 2`, `foo()! / 2`, `a! < b` in `.tsx`) cleared to `regexOk = true` via `scanPunctuator()`, causing `/ 2 ...` or `< b` to lex as a regex literal or JSX element and swallow downstream `require`/`import` calls on the same line.
  2. `/` immediately after `}` (`{}` object division vs block-followed regex) always lexed as a regex literal when another `/` appeared later on the line (e.g., `const c = {} / 2; const mod = require("secret-pkg"); // ok`), silently swallowing the import without uncertainty.
  3. `/` starting a new line after an ASI-terminated non-expression declaration (`type Str = string\n/"/.test("x")`, `import x from '../src/brace.ts'\n/'/.test(x)`, ``type T = string\n/`/.test('a')``, `let s: string\n/"/.test(x)`) saw `regexOk = false`, lexed `/` as division, and let `'`, `"`, or `` ` `` open an unclosed string or template that swallowed subsequent lines' `import` statements cleanly or with mis-located diagnostics.
- **Decision.** In `packages/core/src/lex/ts.ts`:
  - **Line tracking and postfix `!`.** `Scanner.skipTrivia()` tracks `newlineBeforeToken` (across line terminators in whitespace and `/* ... */` comments). In `scanPunctuator()`, when `!this.jsx || this.tsx` (`ts`/`tsx`) and `text === '!'`, `this.regexOk` becomes `prevRegexOk || this.newlineBeforeToken`: postfix `!` on the same line after an expression (`prevRegexOk === false`) keeps `regexOk = false`, while prefix `!` (`!/x/`, `if (ok) !/x/`, line-initial `!` after ASI) and `.js` keep `regexOk = true`.
  - **ASI declaration tracking and `ambiguous-slash`.** `Scanner.scanJs()` tracks per-block statement state (`type` alias, `import` declaration excluding `import(`/`.`, `export ... from` / `export type` / `export declare` / `export import` / `export as namespace`, `declare`, uninitialized/typed `let`/`var`/`const` before an unnested `=`, function overload signature before `{`, and `break`/`continue`/`debugger`), resetting via ASI across `newlineBeforeToken` at paren/bracket depth 0 (`canEndAsi` + `NO_ASI_START_*`). When `/` sees `!regexOk && newlineBeforeToken` after an ASI-ended non-expression statement (or sees `regexOk && prev === '}'`), it lexes via `scanRegex()`, and if a same-line `T_REGEX` matches whose body contains `'`, `"`, `` ` ``, or `\b(?:import|require)\b` (or closes directly into `/*`), emits diagnostic `'ambiguous-slash'` (`DiagnosticCode`), making the file uncertain while continuing expression continuations (`const k = x\n  / 2`) as division with zero false positives.
  - **Engine id stays `trommel-static-4`.** Neither `packages/core/test/graph/golden.test.ts` nor `packages/core/test/smap/golden.test.ts` moved, and all 6 golden pin summaries are unchanged.
- **Evidence.**
  - **Tests.** 5 new tests: 4 in `packages/core/test/lex/lexer.test.ts` (postfix `!` in `ts`/`tsx`, prefix `!` across ASI newline and `.js`, `}` before `/` swallowing quotes/backticks/`import`/`require` vs `as any / 2` and clean block regexes, ASI line-initial regexes across quotes/backticks/imports vs valid multi-line divisions, plus 5 valid shapes added to `generated programs`) and 1 end-to-end test in `packages/core/test/graph/static.test.ts`. The 3 positive lexer tests and 1 static test failed (`4 failed | 106 passed`) before the fix and pass after it.
  - **2 hand mutants, both caught:** forcing `this.regexOk = true` for `!` in `scanPunctuator` (`2 failed | 108 passed` across `lexer.test.ts` and `static.test.ts`), and suppressing `this.diag('ambiguous-slash', start)` in `scanRegexAndCheck` (`3 failed | 107 passed` across `lexer.test.ts` and `static.test.ts`).
  - **Full gate.** `npm run lint` (0 errors, 0 warnings), `npm run typecheck` (0 errors), and `npm run check:deps` (0 errors) are clean. In `npm test`, 60 of 61 test files (1,293 tests) pass; `tools/corpus/test/publish.test.ts` has 8 pre-existing failures on Windows due to global git `safe.bareRepository=explicit`.
  - **Golden graphs.** `fetch`, `update`, and `check` exit 0 across all six repositories (only prettier's 1 pre-existing `open` entry), and `git diff --stat tools/golden` is empty (0 summary diffs, 0 uncertain-count growth on any pin).
  - **70-commit history replay.** Identical selections (`run` minus `wouldSkip`) on all 70 non-merge commits of `origin/main` (`541 / 4037` on baseline and branch, 0 differing commits, 0 errors).

## 54. Resolver package scope: workspace root mocks, object `browser`, `${configDir}` and multi-package `imports` (2026-12-07)

- **Context.** Triage of the 2026-12-06 lexer and resolver review (`docs/research/2026-12-06-lex-resolve-triage.md`, batch B2) confirmed four package-scope gaps that can drop a runtime edge without uncertainty under spec §2:
  - **X1 (`vi.mock` / `vi.importActual` on a workspace package):** `resolveBare` returned after resolving the workspace package, skipping `rootMocks` even though Vitest checks `<root>/__mocks__/<name>` first for bare specifiers.
  - **F4 (object `browser` field):** `resolvePackage` ignored object-valued `browser` fields, `probePath` never checked the owning package's `browser` remappings for internal relative imports (`./util.ts` -> `./util-browser.ts`), and `resolveBare` never checked the importer's `package.json` for bare overrides (`"lodash": "./src/lodash-shim.ts"`).
  - **F5 (`${configDir}` in `tsconfig`):** `loadTsconfig` did not substitute `${configDir}` in `baseUrl` and `paths` with the directory of the leaf `tsconfig.json` (and instead joined `${configDir}/…` onto `pathsBase`).
  - **F9 (`imports` key naming multiple packages):** `Evidence` held a single `packageName` string overwritten by each bare target of an `imports` entry, and `static.ts` returned after linking the first installed package.
- **Decision.**
  - **X1:** Pass `ImportKind` into `resolveBare` (both from `resolve` and `resolveImportsField`). When a workspace member matches and `kind === 'mock' || kind === 'actual'`, also call `rootMocks(name, from, ev)`. Static imports of workspace packages keep their existing behavior so unrelated maps do not gain spurious `__mocks__` directory nodes.
  - **F4:** Keep union semantics so both Node/SSR and browser targets remain linked. In `probePath`, read the owning package's `package.json` silently first (so packages without an object `browser` field keep exact-file hubs, empty `configs`, and unchanged hashes) and, only when `browser` is a plain object, record `package.json` in `ev.configs` and resolve matching string targets inside the package with a per-probe `seenBrowser` set so `browser` cycles (`a.ts -> a.ts` or `a.ts <-> b.ts`) never trigger false `'resolution cycle'` uncertainty or order-dependent hub caches. Also apply object `browser` mappings in `resolvePackage` (both with and without `exports`, including `"."`) and in `resolveBare` against the importer's own `package.json` (both `specifier` and `name`, resolving `./` targets via `resolvePath` and bare targets recursively with a cycle guard); `false` entries add nothing extra.
  - **F5:** Thread `leafDir` (the directory of the nearest `tsconfig.json`) through `loadTsconfig` without caching base configs independently of `leafDir`. Expand `${configDir}` in `baseUrl` and per-entry in `paths` (`PathSubstitution.base = leafDir` vs `null` for `pathsBase`) so a shared `tsconfig.base.json` resolves non-`${configDir}` entries against `pathsBase` and `${configDir}` entries against each leaf package's own directory. Leave `outDir`, `include`, `rootDir`, and `extends` untouched.
  - **F9:** Replace `Evidence.packageName` with a `Set<string>` (`packageNames`), expose sorted deduplicated `Resolution.packageNames` alongside `Resolution.packageName` (`packageNames[0]`) for compatibility, iterate over all package names in `static.ts` (using `continue` rather than `return` after linking an installed entry) and in `plan.test.ts`'s soundness oracle, and when `targets` is empty in `finish()` only emit `'external'` if `ev.reason === undefined`.
  - **The engine stays `trommel-static-4`.** Neither golden fixture hash moved (`graph/golden.test.ts`, `smap/golden.test.ts`).
- **Evidence.**
  - **Tests:** 12 new unit test blocks in `packages/core/test/resolve/resolver.test.ts` (97 passing) and 4 in `packages/core/test/graph/static.test.ts` (54 passing), plus `plan.test.ts`'s soundness oracle updated for `packageNames`. All 16 new/affected cases failed before the fixes and pass after; 4 hand mutants (dropping `rootMocks` in X1, dropping `browserOverrideForPath` in F4, substituting `dir` instead of `leafDir` in F5, and restoring `return` for `continue` in `static.ts` for F9) were each caught by the tests.
  - **Full gate:** `npm run lint`, `npm run typecheck`, `npm run check:deps` pass with 0 errors; `npm test` passes 60 / 61 files (1,283 tests; the 8 failures in `tools/corpus/test/publish.test.ts` are pre-existing host `safe.bareRepository=explicit` failures).
  - **Golden pins:** `node tools/golden/src/main.ts check` exits 0 with only prettier's 1 known `open` entry. Only `excalidraw/excalidraw` (`d` nodes 38→39, `static` edges 12,874→12,879) and `typescript-eslint/typescript-eslint` (`d` nodes 73→78, `static` edges 27,886→27,900) summaries moved, both exclusively from X1 adding root `__mocks__` directory nodes on existing `vi.mock`/`vi.importActual` calls against own workspace packages (no `__mocks__` files exist in either repository, so no selections or uncertain counts changed).
  - **Planner history replay:** Across the last 70 non-merge commits of this repository, selections (`run` minus `wouldSkip`) are identical to `origin/main`: `541 / 4037` with 0 errors and 0 differing commits.

## 55. Resolver symlinks and root index probing (F6, F7, F13) (2026-12-07)

- **Context.** Triage batch B3 (`docs/research/2026-12-06-lex-resolve-triage.md` §4) identified three unsafe resolver bugs:
  - **F6:** Eleven read sites in `packages/core/src/resolve/resolver.ts` (`configChain`, `ownerDir`, `findTsconfig`, `loadTsconfig` `extends`, `workspaces`, `mockCandidates`, `rootMocks`, `packageJson`) checked `vfs.kind(...) === 'file'` instead of following in-repo symlinks, silently ignoring symlinked `tsconfig.json`, `extends` targets, `package.json`, `pnpm-workspace.yaml`, and `__mocks__` files.
  - **F7:** In `Resolver.probe`, unfollowable file symlinks (whose target lies below a symlinked directory, outside the repository, in a cycle, past depth 8, or at a directory/submodule) left the link in `ev.targets` or did not set `ev.uncertain = true`, allowing `finish` or a resolving sibling candidate to drop uncertainty silently.
  - **F13:** `Resolver.probePath('')` formatted `` `${path}/index${extension}` ``, emitting `'/index.ts'` (a bogus `f:/index.ts` node under `GitVfs`) when `.` or `..` resolved to the repository root.
- **Decision.**
  - **Unified symlink following (`followFile`, `isFileOrSymlink`, `followConfig`, `probeIfPresent`).** Relative in-repo file symlink chains are followed up to depth 8 with cycle detection, stopping on `belowSymlink`, leading-`/` targets, repository escapes (`joinPath === null`), directories, submodules, cycles, or depth > 8. Every symlink hop and the final resolved target (or final missing path when dangling) are recorded in evidence (`configs` or `targets` and `absent`), and file bytes are read from the resolved target. `loadTsconfig` preserves `dirname(path)` (the symlink's own directory) as the governing directory for `baseUrl`, `pathsBase`, and `extends`, matching TypeScript 6.0.3. Broken or unfollowable symlinks at config, `extends`, `packageJson`, and `workspaces` sites mark the config/hub `uncertain`.
  - **`probe` and `belowSymlink` uncertainty.** Unfollowable symlinks in `probe` (and `belowSymlink`, and symlinked `__mocks__` directories) do not add the symlink to `ev.targets`, record `ev.note(reason)`, and set `ev.uncertain = true`. `finish` preserves `reason` when `ev.uncertain` is true, and `buildStaticMap` (`packages/core/src/graph/static.ts`) emits a `u:` node even when a sibling candidate resolves. Ordinary in-repo dangling file symlinks stay non-uncertain with the link in `targets` and the missing target in `absent`, preserving `static.test.ts` and `plan.test.ts`.
  - **Root index probing.** `probePath` replaces `` `${path}/index${extension}` `` with `joinPath(path, \`index${extension}\`)!`, probing `'index.ts'` rather than `'/index.ts'` at the root.
  - **The engine stays `trommel-static-4`** (entry 26). Neither `packages/core/test/graph/golden.test.ts` nor `packages/core/test/smap/golden.test.ts` moved.
- **Evidence.**
  - **Tests.** Added unit and `fakeRepo` (`120000` git index) tests in `packages/core/test/resolve/resolver.test.ts` and `packages/core/test/graph/static.test.ts` covering F6, F7 (including sibling-candidate masking), and F13 (with and without root `package.json`), plus broken config symlinks and ordinary dangling symlinks; all failed before the fix and pass after. `npm test` passes 60 of 61 test files (1,281 tests; only `tools/corpus/test/publish.test.ts` fails 8 pre-existing `safe.bareRepository=explicit` git checks). `npm run lint`, `npm run typecheck`, and `npm run check:deps` exit 0.
  - **Hand mutants.** Five hand mutants (reverting `joinPath` in `probePath`, dropping symlink check in `findTsconfig`, dropping `ev.uncertain = true` in `probe`, using `dirname(target)` in `loadTsconfig`, dropping symlink check in `mockCandidates`) were each caught by the tests and restored.
  - **Golden graphs and history replay.** `node tools/golden/src/main.ts check` exits 0 on all six pins with 0 summary diffs. The 70-commit planner replay (`541 / 4037` selections) has 0 differing commits and 0 errors.

## 56. `import.meta.glob` dialect normalization in `resolveGlob` (2026-12-07)

- **Context.** The 2026-12-06 lexer and resolver review (finding F3) and triage found three silent-drop gaps in `import.meta.glob` resolution:
  - a leading-slash `base` option (`{ base: '/src/plugins' }`) was joined onto `fromDir` instead of the importer's package root (`this.owner(request.from, ev)`), matching nothing;
  - nested braces (`{a,{c,x}}`, `{a,sub/{c,x}}`) and wildcards or path segments inside `{…}` broke in `globToRegExp`, which closes at the first `}` and escapes `*`/`?`/`[` inside brace alternatives;
  - negated POSIX classes (`[!a-c]`) were passed verbatim into JS `RegExp`, where `!` is a literal character and `^` negates, matching `a.ts` instead of `d.ts`.
  Meanwhile, Vite 8.3.8 passes `noextglob: true` (`vite` glob plugin), so extglobs (`!(…)`, `+(…)`, `@(…)`, `*(…)`, `?(…)`) match nothing in Vite either (triage decision D5).
- **Decision.** Rewrite glob inputs into the map's existing stored dialect inside `Resolver.resolveGlob` (`packages/core/src/resolve/resolver.ts`), leaving `globToRegExp` and `escapeGlob` (`packages/core/src/resolve/glob.ts`) unchanged so `select/plan.ts` reads the exact same dialect and `ENGINE` stays `trommel-static-4`:
  - **Leading-slash `base`.** When `request.base` starts with `/`, resolve `baseDir` via `joinPath(this.owner(request.from, ev), \`.\${request.base}\`)` (recording the package-root lookup in `c:<dirname(from)>`), matching line 742's convention for leading-slash patterns.
  - **Brace normalization before `joinPath`.** Expand brace groups that contain nested `{…}`, glob meta-characters (`*`, `?`, `[`), or path-navigation segments (`.`, `..`, leading `/`, or `/` before `..`) into top-level pattern variants (distributing negated `!` excludes as `!variant`, since `!(P1 || P2) === !P1 && !P2`), capped at 256 expansions per pattern. Braces inside `[…]` are skipped as character-class literals. Unbalanced or oversized brace groups record `ev.note('unsupported glob')`, making the file uncertain. Single-level plain-literal braces (`{a,b}`) and brace-free patterns (`src/pages/*.ts`) stay byte-identical so existing map hashes and keys do not move.
  - **`[!…]` normalization after `joinPath`.** Run `joinPath` first, then rewrite `[!…]` with at least one character after `!` to `[^/…]` (matching one non-slash, excluded character). Running `rewriteNegatedClasses` after `joinPath` prevents `joinPath` from splitting on `/` inside `[^/…]` (e.g. `[!./a]` collapsing `/./` into `[^/a]`). `[!]` (a single `!`, as emitted by `escapeGlob('!')`) and unclosed `[` stay literal.
  - **Extglobs (D5).** Extglobs keep matching nothing in `import.meta.glob`, documented in `HANDOFF.md` §11.
- **Evidence.**
  - **Tests.** Added unit tests in `packages/core/test/resolve/resolver.test.ts` (6 tests), `packages/core/test/graph/static.test.ts` (2 tests), and `packages/core/test/select/plan.test.ts` (1 test), covering `cases/f03.mjs` and `cases/f03b.mjs`, `base: '/'` and package-scoped `base`, wildcards and `[!…]` inside braces, negated `!{a,{b,c}}` excludes, `[!./a]` ordering, `[!]` preservation, brace-in-class, unbalanced/oversized uncertainty, extglobs, and byte-identical `src/pages/*.ts` and `{a,b}` patterns. Verified pre-fix failures, and verified four hand mutants (reverting leading-slash `base`, reverting `[!…]` rewrite, reordering `[!…]` before `joinPath`, and reverting brace expansion) were all caught.
  - **Golden hashes and pins.** `packages/core/test/graph/golden.test.ts` and `packages/core/test/smap/golden.test.ts` keep the pinned `trommel-static-4` hashes unchanged. `node tools/golden/src/main.ts check` exits 0 with zero summary diffs across all six pinned repositories.
  - **Planner history replay.** Over the last 70 non-merge commits on `origin/main`, both baseline and branch select `541 / 4037` test-file runs with 0 errors and 0 differing commits.
  - **Checks.** `npm run lint`, `npm run typecheck`, `npm run check:deps` pass with 0 errors; 60 of 61 Vitest files (1,276 tests) pass (`tools/corpus/test/publish.test.ts` has the 8 pre-existing `safe.bareRepository=explicit` environment failures).

## 57. Collision-free glob node keys and engine `trommel-static-5` (2026-12-07)

- **Context.** Foundation review finding L2 (`docs/research/2026-11-foundation-review.md`, probe 9): `Resolver.resolveGlob` keyed `ev.globs` by `absolute.join('|')` (`packages/core/src/resolve/resolver.ts`), while `Resolver.resolveUrl` keyed directory URLs by the raw `[pattern]` string (`pattern`). In `MapBuilder.glob` (`packages/core/src/graph/static.ts`), two distinct pattern lists whose `|`-joined keys matched (such as `import.meta.glob(['./p/*.ts', './q/*.ts'])` and a single pattern holding `|`, or a directory URL `new URL('./p|q/', import.meta.url)` and `import.meta.glob(['./p', './q/**'])`) shared one `g:glob:` node, keeping the first node's hash and overwriting `map.globs[key]` with the last importer's pattern list. When a file matching only the first importer's patterns was added, `selectStatic` recomputed the hash from the overwritten pattern list, saw no change, and skipped the first importer's tests.
- **Decision.**
  - **Key pattern-based glob nodes by canonical JSON SHA-256.** Export `globKey(patterns)` from `packages/core/src/resolve/resolver.ts` (and `@trommel/core`), computing `sha256(canonicalJson(patterns))` over the normalized pattern array (preserving array order, matching `docs/smap-format.md` §4.5 and avoiding any `|` ambiguity or UTF-8 unpaired-surrogate loss via JSON escaping). Both `resolveGlob` (`globKey(absolute)`) and `resolveUrl` (`globKey([pattern])`) use it, so `addResolution` builds `g:glob:<digest>`. Identical normalized pattern lists (including `import.meta.glob('./data/**')` and `new URL('./data/', import.meta.url)`) still share one `g:glob:<digest>` node; distinct pattern arrays or orders never collide.
  - **Other `g:` prefixes stay unchanged.** `g:workspaces`, `g:inputs.global`, and `g:declared:<match>` (where `rule.match` is a single pattern string) have mutually disjoint prefixes and cannot collide with `g:glob:<digest>` or each other.
  - **Engine bumped to `trommel-static-5`.** Because `golden-fixture.ts` uses both `import.meta.glob('./pages/*.ts')` and `new URL('./data/', import.meta.url)`, its pinned JSON and SMAP hashes moved. Per D9 and entry 43, `ENGINE` in `packages/core/src/graph/static.ts` is bumped from `'trommel-static-4'` to `'trommel-static-5'`. **Older `trommel-static-4` maps are invalidated** (they lack collision-free keys, so `decodeSmap` refuses them and plans fall back to run-all once). Updated `packages/core/test/graph/golden.test.ts` (`5fc1dc2c…66ba`), `packages/core/test/smap/golden.test.ts` (`golden.smap` 3,886 bytes, SHA-256 `eb555204…40f`, Vector 3 `8244b9ed…1d1`), `packages/core/test/smap/vector-one.ts`, `packages/core/test/smap/smap.test.ts`, `packages/cli/test/cli.test.ts`, `docs/smap-format.md`, and all six `tools/golden/repos/*/summary.json` files.
- **Evidence.**
  - **Tests.** Added L2 probe 9 tests in `packages/core/test/resolve/resolver.test.ts` (1 test + updated literal `key` expectations in 6 tests and `misc/_expected.json`), `packages/core/test/graph/static.test.ts` (3 tests + updated literal key), and `packages/core/test/select/plan.test.ts` (3 tests covering both lex orders + updated literal keys). Verified pre-fix failures (including `selected(selection)` missing the multi-pattern glob test in `plan.test.ts`), and verified two hand mutants (reverting `resolveGlob` to `absolute.join('|')` and reverting `resolveUrl` to `pattern`) were caught by 17 and 8 tests respectively.
  - **Golden graphs.** `node tools/golden/src/main.ts fetch --from C:\Users\ojass\Projects\trommel-clones`, `update`, and `check` exited 0 across all six pinned repositories, with only the `engine: trommel-static-4 → trommel-static-5` / map hash / length updates and 2 re-ranked `f>g` sample edges in `honojs/hono`; zero new disagreements (only prettier's known `open` entry) and zero node/edge count changes.
  - **Planner history replay.** Over the last 70 non-merge commits on `origin/main`, both baseline and branch select `541 / 4037` test-file runs with 0 errors and 0 differing commits.
  - **Checks.** `npm run lint`, `npm run typecheck`, `npm run check:deps` pass with 0 errors; 60 of 61 Vitest files (1,283 tests) pass (`tools/corpus/test/publish.test.ts` has the 8 pre-existing `safe.bareRepository=explicit` host failures).
  - **Combined integration (entries 51–57, branch `agy/lex-resolve-fixes`).** Integrating all seven fixes added symlink support (`followFile`) to `readPackageJson` (object `browser` overrides) alongside `loadTsconfig`'s `leafDir` + `nextSeen` handling, cross-lane integration tests in `packages/core/test/graph/static.test.ts`, regenerated summaries across all six golden pins under `trommel-static-5` (`excalidraw`: `d` 38→39, `static` 12,874→12,879; `hono`: glob samples updated under `globKey`; `prettier`: `uncertainFiles` 514 net with `yarn-4.18.1.cjs` and `require.js:35` caught and `typeapp_call.js` fixed, `lexer unterminated-jsx` 195→193, `unparsed` 622→623; `es-toolkit`: `uncertainFiles` 18→19 [`yarn-4.12.0.cjs`]; `typescript-eslint`: `d` 73→78, `static` 27,886→27,900; `vuejs/core`: `uncertainFiles` 44→45 [`preprocessors.ts`]), `1,336` passing tests across 60 non-sandbox files (`1,349` on clean Windows; only `tools/corpus/test/publish.test.ts`'s 8 `safe.bareRepository=explicit` sandbox failures when run in full), and identical 70-commit replay selections (`541 / 4,037`, 0 differing commits, 0 errors).

## 58. T6 measured on the golden-graph repositories (2026-12-11)

- **Context.** T6 asks for a 10,000-file TypeScript repository's static graph in under 30 s cold and under 3 s incremental, measured on the golden-graph repositories ([bench/TARGETS.md](bench/TARGETS.md)). Golden-graphs spec §11 and entry 43 decided how: "incremental" is the map of a commit one edit after the pin, a full rebuild while extraction is not cached, and the edit appends a comment line to the lexed file with the most dependents. Apart from the final sign-off of the six reviews, T6 was the last open piece of M1. Ojas approved a short design refreshing §11 on 2026-12-11: `docs/superpowers/specs/2026-12-11-t6-golden-graphs-design.md`, built by `docs/superpowers/plans/2026-12-11-t6-golden-graphs.md`.
- **Decision.**
  - **`bench/golden-graph.ts`** times three fresh `trommel` processes per run in each pin's cache repository: `graph` of the golden commit (cold), `graph` of the edit commit (incremental), and `plan --mode shadow --static` from the golden map to the edit. It reports medians of 5 runs and every sample as canonical JSON.
  - **No downloads.** It reads the verified trees of `.trommel/golden` only (`verifyPin`, never `fetchPin`), and a missing tree stops it with exit status 2 and the `fetch --from` command.
  - **The edit** goes in the regular, lexed file with no `u:` node that the most tests reach. Ties go to the path that sorts first. An uncertain file is skipped because appending to one that ends inside an unterminated construct need not be a plain content change. The edit commit keeps the file's bytes and mode, and its author, committer, date and message are fixed, so its id is the same on every machine (`tools/golden/src/t6.ts`, `editCommit`).
  - **The structure check.** The run stops unless the edit's map has the same node keys and edges as the golden map: only hashes may differ. A plan that runs every test, because it had no usable map or escalated to L3, is refused, never timed.
  - **TARGETS.md's first amendment,** dated 2026-12-11 and committed before any number (`d8ddd75`), says that "incremental" is a full rebuild in M1. The target stays 3 s, and incremental is measured again once an extraction cache lands.
  - **A global input is a fair edit.** In all six the file that the most tests reach is one that every test reaches through the global inputs: a Vite config that the default `inputs.global` names, or a file behind the setup files a golden config names. It is kept, because the design picked the file "so the plan has the most why-paths to find", and the build's time does not depend on which file changes. Each plan then selects every test, its worst case.
- **Evidence.**
  - **The numbers** ([bench/README.md](bench/README.md), [results/2026-12-11-golden-graph-win32.json](bench/results/2026-12-11-golden-graph-win32.json)), medians of 5 on Windows 11, Ryzen AI 7 350, Node 26.4, git 2.55, engine `trommel-static-6` at `32acc7b`, a clean tree:

    | Repository | Files | Cold | Incremental | Plan |
    |---|---|---|---|---|
    | prettier/prettier | 9,806 | 1,397 ms | 1,395 ms | 500 ms |
    | typescript-eslint/typescript-eslint | 7,400 | 1,019 ms | 1,012 ms | 511 ms |
    | toss/es-toolkit | 4,880 | 957 ms | 952 ms | 399 ms |
    | excalidraw/excalidraw | 1,343 | 743 ms | 739 ms | 348 ms |
    | vuejs/core | 705 | 575 ms | 585 ms | 318 ms |
    | honojs/hono | 586 | 549 ms | 546 ms | 343 ms |

  - **T6 is met.** prettier, the largest at 9,806 files, builds in 1.4 s cold against 30 s, and in 1.4 s incremental against 3 s. None of the six has 10,000 files. The synthetic 10,000-file repository of `bench/static-graph.ts` (1.8 s cold, entry 34's evidence) stands beside prettier.
  - **Tests.** 19 in `tools/golden/test/t6.test.ts`, offline, on hand-built maps and small repositories, one of them a map the CLI built. Three hand mutations were each caught: dropping the `u:` check failed 3 tests, dropping `withoutGitVariables` failed 1, and dropping the `isLexed` check failed 3. The 19th came from the whole-branch review: an L3 plan is refused. It failed before its fix. 1,526 tests pass in 64 files on Windows. `npm run lint`, `npm run typecheck` and `npm run check:deps` are clean. No engine change, so no golden summary moved.
  - **The first run is not the recorded one.** The first full run recorded its own results file as uncommitted work (`dirty: true`), because the shell creates that file before the script starts. The flag now ignores untracked files (`32acc7b`), and the run was repeated. The first run's raw output is kept in [results/2026-12-11-golden-graph-first-run-win32.json](bench/results/2026-12-11-golden-graph-first-run-win32.json). Its medians differ from the recorded run's by at most 35 ms, except typescript-eslint's, where three cold samples and two of each other kind ran slow (up to 1.5 s cold and 1.9 s incremental) and the medians were 1,209 ms cold and 1,099 ms incremental. Every median of both runs is under both targets.
- **Implication.** M1's exit criteria are met except the final sign-off of the six reviews (HANDOFF §8). Incremental builds stay full rebuilds until extraction is cached (architecture §3.2, entry 15). Measuring again then is part of that work.

## 59. Ojas's rulings: entry 47 confirmed, three gaps of entries 45, 48 and 49 suspended to M2 (2026-12-11)

- **Context.** HANDOFF §1 left the designs of entries 45 to 50 for Ojas to confirm before M1's final sign-off. Each was built coarse and sound under the bar of golden-graphs spec §2, but three of them left a gap that can still skip a test, each named under its entry's "Not done":
  - **Entry 45:** a third-party package that requires a workspace package's name it does not declare loads repository files, and the workspace link's name node has no edge to them.
  - **Entry 48:** a Sass or Less load path, or a bundler alias in a stylesheet, that wins over the relative candidates and the lockfile is not seen.
  - **Entry 49:** an alias that `trommel.config.json` does not declare, on a specifier that also resolves without it, lands on another file than the one that runs.
- **Decision.**
  - **The three gaps are suspended to M2** (Ojas, 2026-12-11). In each, a runner's or a tool's config decides what loads, and the static graph cannot read that config before M2. M2's records, which see the files a test loaded, are where each is decided. The bar's default closes a gap in the milestone that finds it; this departs from it by Ojas's explicit call. The only coarse fix found for entry 45's gap costs nearly all selection (Evidence), and entries 48 and 49 have none that does not read runner configs. They are HANDOFF §10 item 19, and each stays a limit in HANDOFF §11.
  - **Entry 47 is confirmed as built** (Ojas, 2026-12-11). A bare or `#` import below a nested project makes its file uncertain, and the file depends on the project's lockfiles.
  - **Its alternative is left to M4:** keep the file's edge to the project's lockfiles and drop the uncertainty, so its tests run only when such a lockfile changes. The argument that it is sound: an install there follows that lockfile and the folder's `package.json`, and the file already depends on both. Any other config there (`.npmrc`, `.yarnrc.yml`, `.pnp.cjs`) is a file that no import reaches, so a change to it escalates its owning package (entry 29). Only precision changes, so it waits for M4, which must prove it sound and measure it on the corpus first. On the six it frees no test: every prettier test reaches an uncertain file already, no test reaches excalidraw's `dev-docs`, and hono's files below nested projects are uncertain for other reasons.
  - **Still waiting on Ojas:** the designs of entries 45, 46, 48, 49 and 50, apart from the suspended gaps, and rulings R9 to R11 (entry 37, HANDOFF §10 item 16). Entry 60 answers all of these but the designs of entries 45, 48 and 49, and entry 61 confirms those.
- **Evidence.**
  - **What entry 45's coarse fix would cost.** It would give each workspace link's name node an edge to its member's files. In this repository's tree at `2a2fd48`, a reverse reach from `p:npm:#lockfile` in the map that `trommel graph` builds reaches all 64 test files, and the lockfile node reaches every name node. So nearly any edit to a workspace package would run all 64. Today the planner replay of the last 70 commits selects 678 of 4,256 test-file runs (entry 45).
  - **No code changed,** so no test, golden summary or fixture pin moved.
- **Implication.** M1's final sign-off can go ahead with these gaps open and named. M2's design must take up HANDOFF §10 item 19, and M4's precision work gets entry 47's alternative.

## 60. Ojas's rulings: entries 46 and 50 and ruling R10 confirmed, rulings R9 and R11 superseded (2026-12-11)

- **Context.** Entry 59 recorded Ojas's first rulings on entries 45 to 50 and left the rest waiting, with rulings R9 to R11 of entry 37 (HANDOFF §10 item 16). Before he ruled, each was weighed against the alternatives its entry and the two designs had set aside: golden-graphs spec §8.1 and the lockfile design's §6.4, §6.7 and §9.2.
- **Decision** (Ojas, 2026-12-11).
  - **Entry 46 is confirmed as built.** Every bare import of a workspace or root name also gets the edge of the lockfile's lookup, whether or not a nearer copy exists. The root claim stays a superset, and with no lockfile such an import is uncertain. The alternatives:
    - **The edge only where a nearer copy exists** (spec §8.1's wording) leaves npm's case open. A copy that appears later, at an install location another package already depends on, counts as changed but reached, so no escalation fires, and the importer had no edge to it.
    - **Narrowing the root claim to the root's package scope**, as Node's self-reference does, depends on declarations and the layout, and narrows almost nothing on the six.
    - **Assuming the workspace link when there is no lockfile** is a guess: nothing records whether a copy is installed.
  - **Entry 50 is confirmed as built.** A `file:`, `link:` or `portal:` dependency is followed into its directory for every importer, as a workspace member is. The alternatives:
    - **The package node alone** is safe only while nothing else reaches the directory. Once a test reaches it some other way, an edit there escalates nothing, and the tests of the code that loads it by name are skipped.
    - **Following the link only for importers that declare the name** is unsafe in hoisted layouts (npm, classic yarn and Berry's `node-modules`). There the link sits in the root `node_modules`, so any package can load it without declaring it. Telling the layouts apart needs `.npmrc` and `.yarnrc.yml`, which the lockfile design keeps out.
  - **Rulings R9 and R11 are superseded by entry 45, not confirmed.** They let the lockfile soundness property tolerate two misses. Since entry 45 it tolerates none, as `lockfile-soundness.test.ts` says, so they govern nothing.
  - **Ruling R10 is confirmed.** The property's hoister keeps a peer that the parent provides visible, as Yarn guarantees and spec §6.7 relies on. It skips installs where packages provide each other's peers in a cycle: about 3% of Berry `node-modules` draws when last measured, before the review's fix round changed how peers are provided. The alternatives:
    - **Dropping the guarantee** fails the property on installs Yarn never writes.
    - **Modelling the cycles** needs a more complex hoister for draws that would pass anyway. Every edit the property generates changes the resolved lockfile: a bumped, added or removed declaration, a re-pointed dependency, a second version, or a re-published tarball. Since entry 45, any such change selects every test that reaches a package.
  - **Still waiting on Ojas:** the designs of entries 45, 48 and 49, apart from the gaps entry 59 suspended to M2. Entry 61 confirms them.
- **Evidence.**
  - **What the property can still catch.** For the reason just given, it can no longer catch a lookup that points a file at the wrong package: the test still reaches a package, and so every package. Its header's claim that "a wrong lookup in the model shows as a miss" now holds only for a lookup that leaves the file with no package at all. Entry 45's hand mutant shows it still catches a dropped edge to the lockfile node. The model's own tests (`model.test.ts`) and the planner's example tests still catch a wrong lookup. HANDOFF §11 records this.
  - **No code changed,** so no test, golden summary or fixture pin moved.
- **Implication.** Of the designs that entries 45 to 50 left for Ojas, only those of 45, 48 and 49 remain, and none of them blocks a test: their unsafe gaps are named and suspended to M2 (entry 59).

## 61. Ojas's rulings: the designs of entries 45, 48 and 49 confirmed (2026-12-11)

- **Context.** After entries 59 and 60, only the designs of entries 45, 48 and 49 waited for Ojas, apart from the gaps of theirs that entry 59 suspended to M2. Each was weighed against the alternatives that its entry and golden-graphs spec §8 had set aside.
- **Decision** (Ojas, 2026-12-11). All three are confirmed as built.
  - **Entry 45: one node per lockfile** that every entry depends on, with an edge to every name node, so any change to the resolved lockfile selects every test that reaches a package. The alternatives:
    - **A narrower set by layout,** for Plug'n'Play or isolated pnpm, needs `.yarnrc.yml` and `.npmrc`, which the lockfile design keeps out. Of the six, only es-toolkit would gain (spec §8.2).
    - **The planner could follow the node to judge unmapped inputs.** Then a bumped package would count as reached whenever any test reaches a package, which is no evidence that what a runner or a tool loads outside the graph is reached, the thing entry 29 guards. It would also decide HANDOFF §10 item 18 by the way, so it is left to that item.
    - **Leaving phantom dependencies a known gap** was ruled out by Ojas on 2026-11-20 (entry 43).
  - **Entry 48: a file that an import loads and the engine does not lex** is data (an edge), a stylesheet (scanned, and what it loads followed to every candidate), or uncertain with a `u:` node of its own. The alternatives:
    - **Making the importer uncertain for every such file,** as the foundation review recommended, would make most of excalidraw's components uncertain through their stylesheets (spec §8.1).
    - **Marking the importer uncertain rather than the loaded file** misses some importers. The loaded file's own `u:` node is reached by every importer, through a glob, a dynamic import or a mock too.
    - **Lexing a `.vue` file's `<script>`** instead of making the file uncertain is a precision gain that M4 may take.
  - **Entry 49: runner aliases declared in `trommel.config.json`,** resolved on top of each record's own resolution. An aliased glob that no declared alias places is uncertain. The alternative:
    - **Scanning runner configs by default** fails. A config is JavaScript that computes its aliases (vuejs/core's `scripts/aliases.js` lists a directory at run time), so a scan is either partial, which is unsound, or so coarse that every test reaches every file.
- **Evidence.** The weighing above, from each entry's own record. No code changed, so no test, golden summary or fixture pin moved.
- **Implication.** Every design that entries 45 to 50 left for Ojas is ruled on (entries 59 to 61). What stays open is named: the three gaps of HANDOFF §10 item 19, for M2, and entry 47's alternative, for M4. M1's final sign-off waits on no ruling.

## 62. M1's golden-graph criterion is met: six final reviews, the deferred notes triaged (2026-12-12)

- **Context.** One of M1's exit criteria is "Golden graphs for 6 repos reviewed" (roadmap §1). HANDOFF §8 says when it is met: when all six reviews are signed off, CI shows no unaccepted disagreement and no `open` entry, and every unsafe finding is fixed, the phantom-dependency fix included (spec §10). Merging #33 signed off the first passes on 2026-12-05. Since then entries 44 to 57 fixed their findings, entry 58 met T6, and entries 59 to 61 ruled on every design of entries 45 to 50. HANDOFF §1's worklist left three steps: a final pass of each review, the triage of the golden-graphs plan's deferred notes, and this entry.
- **Decision.**
  - **Each `REVIEW.md` is a final pass,** in `tools/golden/REVIEW-TEMPLATE.md`'s layout, written from the `trommel-static-6` summary and the source at the pin. Every number was checked against the summary or a rebuilt map whose SHA-256 matches it, and every claim of absence names its command. Every finding has its final status: fixed, with its commit, or by design. Each review names the limits that still apply: the three gaps suspended to M2 (entry 59, HANDOFF §10 item 19) where they could arise, and the precision costs for M4. Ojas's approval to merge the pull request is their sign-off (spec §10), as it was for the first passes.
  - **No finding can skip a test, apart from those spec §2 calls by design:** what a test reads at run time through `fs`, a tool or the runner, which static analysis cannot see. Each is labelled unproven, and M2's records close it. The final pass found one more of them, vuejs/core's Finding 6.
  - **The deferred notes are settled** ([2026-11-21-golden-graphs-deferred.md](docs/superpowers/plans/2026-11-21-golden-graphs-deferred.md)). Each was checked again on `main`, and none can skip a test.
    - Fixed: items 3, 8, 10 (the oracle's header) and 11 (spacing) in `09b3ee8`, and item 17, already, in `29bf929`.
    - Deferred to M4: items 1, 2, 4 and 5. In each, the `createRequire` escape makes a file uncertain where it could be precise.
    - Decided, with a reason each: the rest. Item 15's `pnpm-workspace.yaml` with no `packages:` key holds the root only, as pnpm documents and as the engine reads it.
  - **The golden-graphs plan is closed.** Every step is ticked from its task's commit on `main`.
  - **M1's criterion is met when this pull request merges:** the six reviews are signed off; `check` exits 0 on all six with no disagreement, no `open` entry and every `accepted.json` empty; and every unsafe finding is fixed (entries 41, 42, 44 to 50, 52 and 57; the oracle's own bugs in `08b48d3` and `e80d2b7`), with three gaps suspended to M2 by Ojas's call (entry 59). With T6 (entry 58), P10 (HANDOFF §9) and SMAP byte-identical across OSes (entries 33 and 34), every exit criterion of M1 in roadmap §1 is met, and M2 can start.
  - **Merged (2026-12-12).** This pull request merged as [#49](https://github.com/trommelci/trommel/pull/49), which signed off the six reviews: M1 is done.
- **Evidence.**
  - **The six maps** (`summary.json`, engine `trommel-static-6`):

    | Repository | Files | Lexed | Tests | Nodes | Edges | Uncertain files | Tests that reach one |
    |---|---|---|---|---|---|---|---|
    | honojs/hono | 586 | 458 | 147 | 3,047 | 8,189 | 84 | 28 |
    | excalidraw/excalidraw | 1,343 | 722 | 154 | 4,548 | 18,703 | 21 | 154 |
    | vuejs/core | 705 | 517 | 198 | 2,494 | 11,218 | 50 | 198 |
    | toss/es-toolkit | 4,880 | 2,027 | 712 | 8,557 | 26,322 | 34 | 0 |
    | prettier/prettier | 9,806 | 6,057 | 1,610 | 14,895 | 83,038 | 661 | 1,610 |
    | typescript-eslint/typescript-eslint | 7,400 | 2,814 | 332 | 14,654 | 34,853 | 550 | 332 |

  - **The check's totals:**

    | Repository | Files compared | Unparsed | Sites | Resolutions | Disagreements | Accepted | Open |
    |---|---|---|---|---|---|---|---|
    | honojs/hono | 374 | 0 | 770 | 3,063 | 0 | 0 | 0 |
    | excalidraw/excalidraw | 701 | 0 | 4,175 | 12,433 | 0 | 0 | 0 |
    | vuejs/core | 471 | 0 | 1,724 | 9,084 | 0 | 0 | 0 |
    | toss/es-toolkit | 2,008 | 0 | 5,662 | 25,732 | 0 | 0 | 0 |
    | prettier/prettier | 4,784 | 613 | 2,522 | 42,732 | 0 | 0 | 0 |
    | typescript-eslint/typescript-eslint | 2,213 | 51 | 2,067 | 9,952 | 0 | 0 | 0 |

  - **The findings:** 33 in the six reviews. 26 are fixed, each with its commit: hono 3 of 4, excalidraw 3 of 4, vuejs/core 4 of 6, es-toolkit 5 of 6, prettier 7 of 8 and typescript-eslint 4 of 5. The other 7 are by design. In every review all 100 sampled edges are right.
  - **The final pass checked its claims against the source.** For example, es-toolkit's Finding 6 is live but by design: `check-dist.spec.ts` builds and packs the package at run time, and by its imports it reaches five files, itself included, and no source file. Prettier's 613 unparsed files were recounted with TypeScript's parser over the pinned tree, which gave the summary's 4,784 compared files once `git ls-tree -z` kept the three non-ASCII paths unquoted.
  - **No engine change,** so no golden summary or fixture pin moved, and `check` exits 0 as it did at `fd4aa22`.
- **Implication.** M1 is done once this pull request merges. M2's design takes up the three gaps of HANDOFF §10 item 19. M4's precision work gets each review's "Precision costs for M4", items 1, 2, 4 and 5 of the deferred notes, and entry 47's alternative.

## 63. M2's design: Vitest only, local runs in WSL, a coverage provider with a start-up preload, records clear causes about which imports a file has (2026-12-12)

- **Context.** M1 is done (entry 62), and M2 is dynamic recording (roadmap §1). HANDOFF §1 listed what M2's design had to take up: the three gaps of HANDOFF §10 item 19, the minimum Vitest and Jest versions, the foundation review's L7, and two recommendations of roadmap §6 that were not yet decided: Vitest recording before Jest's, and the replay container started in M2. The design is [docs/superpowers/specs/2026-12-12-m2-vitest-recording-design.md](docs/superpowers/specs/2026-12-12-m2-vitest-recording-design.md), approved on 2026-12-12.
- **Decision.**
  - **Jest moves after K1.** M2 records Vitest only, and T7 is measured on Vitest. 13 of the 15 replay candidates use Vitest (roadmap §6). prettier, the only Jest repository among the six clones, is recorded once Jest is. Jest's minimum version is chosen then.
  - **Vitest 3.0 is the floor.** The clones run Vitest 3.0 to 5.1, and the custom coverage provider API is in 3.0's source (tag `v3.0.0`) as it is in 5.1's. A CI job checks the recorder against Vitest 3, 4 and 5 (design §5.4).
  - **The open-source suites run locally in WSL, with no container.** excalidraw (Vitest 3.0), vuejs/core (4.1) and hono (5.0) are each checked out from its clone at the golden-graph pin and recorded with its reviewed golden config (design §8). The replay container stays in M4. The downloads are an official Node build and three installs, and each is asked for first.
  - **The recorder is a Vitest custom coverage provider.** `trommel record` adds `--coverage.enabled --coverage.provider=custom --coverage.customProviderModule=<recorder>` to the command, so no project file changes. `coverage` is a root-only option, so one flag covers every project, and a replayed commit needs no edit.
  - **A preload covers the main process's start-up.** The provider loads only after Vitest has read its config and built its plugins. So `trommel record` also adds the recorder's preload to `NODE_OPTIONS`, which hooks `fs`, `fs/promises`, `child_process` and `worker_threads` from each process's first line (design §5.2).
    - A run whose main process started without the preload, because a script overwrote `NODE_OPTIONS`, gives every record a `preload-missing` flag.
    - A child of the main process other than Vitest's pool workers and esbuild's service gives every record a `subprocess` flag.
    - `env/NODE_OPTIONS` is measured with the preload taken out, so a record can match a run made without the recorder.
  - **A record may clear the causes of a `u:` node that say which imports a file has, never those that say where an import resolves** (design §4.4).
    - Clearable: a lexer diagnostic, an import with a non-literal specifier, and a file the lexer does not read that Vite turned into a module. A record clears them when its test's scope ran the file, Vite transformed the file in that run, and every resolution observed for it agrees with the static resolver. M2's spike checks, for each Vitest major, that every import of a transformed file passes through the recorder's hooks; a major where it does not clears nothing.
    - Never cleared: every other cause, every stylesheet cause included, and any cause the engine adds later, until a DECISIONS entry says otherwise.
    - A record lists what it cleared as (node, cause) pairs, and a node counts as cleared only when all its causes are.
    - The static map's builder tags each cause with its kind beside the map. The tag is in neither SMAP nor the `u:` node's hash, so the engine stays `trommel-static-6` and no golden hash moves.
  - **The rest of the record contract (design §4) is its own entry,** written at the start of M2's first plan, before any record is written. The three gaps of entry 59 are decided in M2's third plan, each with a fixture (design §7).
- **Alternatives.**
  - **A Vite plugin that the project adds** gives resolutions through Vite's public hooks, but it needs a config edit in every repository and in every commit M4 replays, and projects do not inherit root plugins by default.
  - **A preload as the whole design** follows Node children for free, but it still needs Vitest's hooks to tie a read to a test file, and a project's scripts can overwrite `NODE_OPTIONS`. It is kept for start-up, and as M4's lever for following Node subprocesses.
  - **No preload** leaves a start-up read that leaves no trace in the final configuration as a gap that can skip a test, which the safety bar does not allow.
  - **Clearing non-literal imports only** frees almost no test of excalidraw or vuejs/core. Every test there reaches a `u:` node (entry 62), and non-literal imports are few of the causes: 8 of excalidraw's against 72 lexer diagnostics, and 10 of vuejs/core's against 33 lexer diagnostics and 4 files not lexed.
  - **Starting the replay container in M2** puts Docker and the container's design ahead of the first record. Docker is not installed on the development machine, and three local suites are enough for M2's exit criteria.
- **Evidence.**
  - The provider API (`startCoverage`, `takeCoverage`, `stopCoverage`, `initialize`, `onAfterSuiteRun` with `testFiles` and `projectName`), read from Vitest's source at `v3.0.0`, and `coverage` among Vitest's `NonProjectOptions`.
  - The clones' Vitest versions, from their lockfiles: excalidraw 3.0.6, vuejs/core 4.1.10, hono 5.0.1, es-toolkit 4.1.10.
  - The causes in the golden summaries at `trommel-static-6`.
  - Ubuntu's Node 22.22.1 in WSL was built without TypeScript support (`process.features.typescript` is false), so the runs use an official build of Node 22.18 or later.
  - No code changed.
- **Implication.** Roadmap §1's M2 row drops Jest's reporter, and roadmap §6's two recommendations are decided. Architecture §8.1's risk 4 and §8.3's question 4 are answered for Vitest. M2 is built in three plans, each its own pull request: the record contract and core, the recorder on Trommel, and the open-source runs with T7 (design §10).

## 64. The record contract: what M2's records hold, how evidence becomes nodes, and how shards merge (2026-12-12)

- **Context.** ADR-0005 fixes what a record is: the closure C_R(t) as (node, hash) pairs over the union graph, its digest, the environment, the engine and recorder versions, completeness flags and time, with three capture scopes. It leaves the details to M2. M2's design ([docs/superpowers/specs/2026-12-12-m2-vitest-recording-design.md](docs/superpowers/specs/2026-12-12-m2-vitest-recording-design.md) §4) settles them, and its §10 asks for them in one entry before any record is written. This is that entry. M2's first plan ([docs/superpowers/plans/2026-12-12-m2-record-core.md](docs/superpowers/plans/2026-12-12-m2-record-core.md)) builds it, and adds the rules for turning evidence into nodes that the design left to the builder.
- **Decision.**
  1. **The records file** (design §4.1). One canonical JSON file in format `trommel-records-1`, with three fields:
     - `configs`: each project's reported configuration, keyed by its `runner-config` digest;
     - `records`: each record with the fields of the design's table (`test`, `project`, `snapshot`, `config`, `engine`, `recorder`, `time`, `environment`, `closure`, `digest`, `discharged`, `flags`, `sources`, `envRead`);
     - `unrecorded`: each test file that got no record, with its reason: `failed`, `skipped`, `browser` or `typecheck`.

     The recorder is `trommel-vitest-1`. A file that is not canonical is rejected, and so are three broken references: a `configs` key that is not a SHA-256 digest, a record whose `runner-config` names no stored config, and a `discharged` node that is not in the record's closure.
  2. **The environment** (design §4.2). Its components:
     - `runtime`, the full Node version;
     - `platform`;
     - `image` (`ImageOS`);
     - `runner` and `runner-config`;
     - `env/<NAME>` for `env.track` plus `TZ`, `LANG`, `LC_ALL`, `NODE_ENV` and `NODE_OPTIONS`.

     Every value is hashed with `envHash`, except `runner-config`, which is already the SHA-256 digest that keys the stored configs (item 4) and is stored as it is. A value that is neither 64 lower-case hex characters nor null is a recorder error, so a raw value never reaches a records file. `NODE_OPTIONS` is measured with the preload's `--import` removed, and is null when nothing else remains.
  3. **Scopes** (design §4.3). They are the test file's, the worker's and the run's.
     - The recorder tells core whether each project is isolated. In a project that is not, every test file gets the union of that project's windows, and of every other window sent by a worker that sent one of them. A passing test file that none of the project's windows names is a recorder error, and no records are written.
     - Each window names its worker by an id unique in the run (a process id alone can be reused). A worker that sent a window in an isolated project and any other window, in any project, is a recorder error, and no records are written.
     - Every record holds the run's scope. Run scope leaves out a main-process read of a module Vite transformed: a read of module M's own source is M itself (design §4.4), and M reaches a record through its scripts and the map's edges. *(2026-12-24, entry 66 item 15: only a read the recorder marked as the runner's own is left out.)* A read stays run scope when any of these holds:
       - the main process has written anything under the root outside bookkeeping, because a file a transform wrote could carry M into a test that reads it; *(2026-12-23, entry 66 item 12: a main-process directory write above a bookkeeping prefix does not count while no event of the run found anything below that directory.)*
       - no window of the run ran M, because a module that runs only in the main process, such as a globalSetup file and its imports, acts for every test;
       - any process wrote or removed M's path, or an ancestor of it, before the read, matched without regard to case, because the source the read saw is then not S's, and the output rule must judge it.
     - A transformed module's dependencies become edges from every node the module maps to, a package node included. A transformed module that maps to no node and has dependencies flags the records that ran it `unmapped-script`.
  4. **The `runner-config` digest.** It is the SHA-256 of canonical JSON of `["trommel-runner-config-1", root, project]`, over the root's and the project's resolved options, normalised:
     - a path under the repository becomes `{ "path": <repository-relative> }`;
     - a RegExp becomes `{ "regexp", "flags" }`;
     - a function becomes `{ "function": true }`;
     - a Map, Set, Date or other class instance keeps its class name and its contents;
     - a cycle becomes `{ "cycle": true }`.

     The top-level keys left out are `include`, `exclude`, `project`, `shard`, `changed`, `related`, `maxWorkers`, `minWorkers`, `fileParallelism`, `reporters`, `outputFile`, `silent`, `ui`, `api`, `watch`, `coverage`, `cache` and `cacheDir`, and also `sequence.seed` unless `sequence.shuffle` is on. Every other option is in. *(2026-12-25: `reporter` and `_cliFilters` are left out too, and the same keys are left out inside `cliOptions` and `providedOptions`. Vitest 3 and 4 copy `--reporter` into `reporter`, and Vitest 5 repeats the command line and the options a run gave in the other three. Without this, a shard's records had a digest of their own and could never match a plan.)*
  5. **Evidence.** What the recorder guarantees, so that core never has to guess (the comments of `record/evidence.ts` repeat it):
     - **Time.** Every file event carries `t`, which is `performance.timeOrigin + performance.now()` in the process that saw it, so events compare across the run's processes. For `read`, `stat` and `list`, `t` is taken before the call starts; for `write` and `remove`, after it returns. *(2026-12-19, entry 66: `t` is `process.hrtime.bigint()` in milliseconds, the machine's monotonic clock, because `performance.timeOrigin` differs between processes by up to 9.8 ms on Windows.)*
     - **Paths.** The run's `root` is the repository's top directory as `fs.realpathSync.native` gives it. A file event's `real` is the realpath of its path; for a miss, it is the realpath of the deepest ancestor that exists, joined with the rest. Each script is an absolute path or `file:` URL, realpathed the same way, so Vite's `/@fs/` ids and root-relative module URLs are resolved by the recorder. The same holds for a resolution's importer, for its target when that is a file, and for a transformed module and its dependencies.
     - **Writes.** A `write` or `remove` is logged only when the call succeeded and created, replaced or removed the entry. A call that keeps any of the old contents (an append, an `open` with `a`, `a+` or `r+`, a positional write, a truncate to a non-zero length) also logs a `read` of the path, timed before it. A rename, copy or link from A to P also logs a `read` of A. `mkdir` of a directory that exists, `chmod` and `utimes` are no writes. *(2026-12-22, entry 66: a write that creates or replaces a directory entry, such as `symlink`, a `rename` onto P or a `cp` destination entry, gets as `real` the entry's own location, not where a link points.)*
     - **Caller.** *(2026-12-24, entry 66 item 15: a main-process `read` or `stat` that Vite or Vitest made itself carries `by: 'runner'`; no other event does.)*
     - **Bookkeeping** prefixes name only Vitest's results cache, Vite's `cacheDir` and the recorder's own output. Core ignores a prefix under which S holds any entry. *(2026-12-19, entry 66: also each `node_modules/.vite-temp` directory the main process wrote in, and Vitest's module cache directory.)*
     - **The working tree.** `worktreeOid` gives, for a symlink, the blob id of its target text, as `git add` stores it. `ignored` answers for directories as well as files.
  6. **Mapping** (design §4.5):
     - **Hashes come from S.** A hash is always `fileHash` or `listingHash` over S's tree, or the lockfile's own hash. The working tree never gives one.
     - **Packages.** A path under `node_modules` maps by its last `node_modules/` segment and the name after it.
       - npm: the install location, `p:npm:<location>`.
       - pnpm and yarn: the name node, `p:pnpm:<name>@*` or `p:yarn:<name>@*`, whose hash covers every copy of the name. This is coarse and sound; finding the exact entry is precision for M4.
       - A path below a nested project, a directory with its own lockfile that is no workspace member (entry 47), maps to no package node: that project's install is not the root lockfile's, so a root node could miss a change to it.
       - A package node owns a path only when the lockfile gives it a hash: a name the lockfile lacks, or one it declares and does not install (⊥), owns none.
       - A path no node owns is `unmapped-script` when it ran, and `untracked-read` when it was read. A miss there maps to `f:<path>` (⊥) and the lockfile node, or, below a nested project, to that project's lockfiles. *(2026-12-24, entry 66 item 16: a `stat` that finds a `node_modules` folder, and a read or `stat` of the package manager's own state files there, map as a miss does, with no flag.)*
       - A script that ran through a workspace link (an npm entry whose hash is `link:…`, or a name in the lockfile's links) maps through the link to `f:<dir>/<rest>` when exactly one directory of the repository is linked, and is `unmapped-script` otherwise. The link's own node does not cover the files behind it. For pnpm and yarn, whose links are keyed by name, the script maps to the name node as well, because a registry copy of the same name may be what ran. *(2026-12-30, entry 68 items 2 and 5: a file that a package loads this way also brings what chose it, and a link to the repository's root maps like any other.)*
     - **Misses.** A miss also maps to `f:<a>` for each ancestor `a` of its path below the root. Such a node hashes ⊥ for a tree or an absent path, so it changes only when the ancestor becomes a file or a symlink, which would change what the miss finds. *(2026-12-25, entry 66 item 19: a miss maps to `d:<path>` too.)*
     - **Locations.** Only an absolute path or a `file:` URL that lies outside the root is outside. A file event's path is never cut at a `?`; only a script id has a query. Any other id that is no path of the repository (a bare name, a relative path, an `http:` or `wasm:` URL, an eval) is `unmapped-script` when it ran. *(2026-12-30, entry 68 items 3 and 5: code made from a string is not, and neither are the modules that Vite makes for itself.)* For a Windows root, `\\?\`, `\\.\` and `\\?\UNC\` prefixes are removed and the root itself is compared without regard to case; the part below the root keeps its case, so a path S lacks in that case is flagged.
     - **Outputs.** A read of path P is an output, and maps to nothing, when the record's scopes hold a write or a removal of P with an earlier `t`, and no write or removal of P outside those scopes comes between. A read whose latest earlier write or removal of P lies outside the record's scopes is flagged, `modified-read` if S has P and `untracked-read` if not. A write, removal or rename onto an ancestor directory of P counts as one of P. Another test's writes and removals are matched without regard to case, which can only add flags; the record's own are matched exactly, because folding them could make a read an output. *(2026-12-22, entry 66: a read is an output only when an own write or removal covers its `real`, or its `path` when `real` is null; its `path` is no longer matched against the record's own writes. Other tests' writes keep matching on both.)*
     - **Where the run disagrees with S**, the record is flagged:
       - a file read or run that S lacks: `untracked-read`;
       - a tracked file whose working-tree blob differs from S's: `modified-read`, compared at the path's realpath, for a read and for a `stat` that found it;
       - a path whose realpath differs from itself, where S does not hold it as the same symlink: `modified-read` if S holds a file or a tree there, `untracked-read` if S lacks it, whether the call found something or missed; where S holds a symlink there, its working-tree target is compared with S's;
       - a `stat` that found what S lacks: `untracked-read`; a miss where S has the path: `modified-read`;
       - a listing with a name that S lacks and git does not ignore: `untracked-read`, with detail `d:<dir>`; a listing missing a name of S: `modified-read`.

       Names that git ignores, such as `node_modules` and build output, are left out of the listing comparison, because the runner lists the repository root itself. Reading such a file is still flagged. *(2026-12-23, entry 66 item 13: a listing of the repository root also leaves out the name `.git`.)*
     - **Outside the repository**, and the runner's bookkeeping, map to nothing. The run report lists them.
  7. **Resolution pairs and clearing** (design §4.4, entry 63).
     - A pair agrees only when the static resolution of it is certain: resolving the same literal import from the importer raises no uncertainty cause. A config that cannot be read, a nested lockfile, a package the lockfile lacks, a missing lockfile and an alias that names nothing each make it uncertain.
     - A certain pair agrees when its observed target is among the static resolution's target files or package names, or when both are builtins. A specifier the static resolver cannot resolve raises a cause, so such a pair differs; only a pair the static resolver resolves to nothing without a cause (today a `data:` URL) agrees when nothing was observed either. Every other pair differs, an uncertain one included, whatever its target. *(2026-12-30, entry 68 item 5: an absolute path inside the repository is judged as the relative specifier it stands for, with or without an extension; the import of its helper that Vite adds to a computed import is left out; and Vite's empty module for a Node builtin agrees when the static resolver finds no package of that name.)*
     - An agreeing pair's probes become dynamic edges from the importer. One pair that differs flags every test whose scope ran the importer. A pair that differs whose importer no window ran, a module of the main process, flags every record. An importer given through a workspace link is judged as the one repository file it maps to.
     - A pair whose importer is no absolute path, `file:` URL or virtual id (one starting with `\0` or `/@id/`), or whose importer starts with `/@fs/`, blocks every clearing of the run and flags every record `resolution-mismatch`. Such a form can name a repository file by another path, which item 5 rules out.
     - Any other importer that maps to no repository file is skipped. Outside the root, in a package, in the runner's bookkeeping or virtual, it is no repository file. A record that ran one that no node owns is flagged `unmapped-script`, and a repository file that only such an importer loaded is an unexplained load.
     - A cause raised for an `import.meta.glob` is about resolution, whatever its patterns, because which files a glob matches is where it resolves. Only an import of another kind whose specifier is not a literal gives a `non-literal` cause.
     - Causes are cleared under entry 63's three conditions, and only when the run's evidence says clearing is on. The recorder turns it off for a Vitest major whose spike did not confirm that every import of a transformed file passes through its hooks.
  8. **The closure** (design §4.5). It is the forward reach from `f:<test>` over the union graph, and its digest is the SHA-256 of canonical JSON of `["trommel-closure-1", closure]`, as ADR-0005 says. `sources` counts a closure node as:
     - `static` when static edges alone reach it;
     - `declared` when static and declared edges do;
     - `dynamic` otherwise.

     A node the record hashes itself must agree with the map's hash for it, or the run is a recorder error and no records are written. A `p:` node is hashed only from a parsed lockfile; without one, a package the run used is flagged `untracked-read` instead.
  9. **Flags and their details:**

     | Flag | Detail |
     |---|---|
     | `subprocess` | the command's name |
     | `unmapped-script` *(2026-12-30, entry 68 item 3: not code made from a string)* | the normalised id or path |
     | `untracked-read`, `modified-read` | the repository path, or `d:<dir>`; for `untracked-read`, also a package's name (one the config names, with no parsed lockfile) or the location as given (a form the contract rules out) |
     | `resolution-mismatch` | `<importer> <specifier>` |
     | `unexplained-load` | the repository path |
     | `native-read` *(2026-12-25, entry 66 item 17)* | the package, the built-in module, or the repository path of the addon |
     | `preload-missing` | the empty string |

     Flags are sorted and unique.
  10. **The merge** (design §6.2).
      - Records are keyed by (project, test).
      - Records with equal engine, recorder, config, digest, environment and flags are one: the one with the earliest `time` is kept, and a tie goes to the smaller canonical JSON.
      - Records are sorted by test, project, environment digest, digest and time, then by canonical JSON, so records equal in those five fields still have one order.
      - `configs` are united, and one key with two different contents is an error.
      - `unrecorded` entries are united without duplicates.

      The merge is commutative, associative and idempotent.
- **Evidence.** The design's §4, and its builder check. The code that the rules of item 6 rest on:
  - `fileHash` and `listingHash` in `packages/core/src/graph/static.ts`;
  - the name nodes of entry 45, whose hash covers every copy of a name;
  - `TreeIndex.listing`, which gives S's names for a directory.

  No code changed.
- **Implication.** M2's first plan builds this contract in `packages/core/src/record/`, from synthetic evidence. Plan 2's recorder writes the evidence it reads, in the shape of `record/evidence.ts`. M3's union assembly and validity checks read the records file this entry defines.

## 65. `main` was rewritten once, to drop co-author trailers (2026-12-18)

- **Context.** 350 of the 471 commits on `main` ended with a `Co-Authored-By:` trailer, which GitHub reads as a second author of the commit. Entry 7 and the hand-off say that `main` is never rewritten.
- **Decision.**
  - `main` was rewritten once with `git filter-repo`, which removed only those trailer lines. Every tree, author, committer and date is unchanged. The old tip `235ecaf` and the new tip `877a5c3` have the same tree.
  - filter-repo translated the commit hashes quoted in commit messages. This change translates the 144 quoted in files.
  - The signatures GitHub put on the 51 merge commits it made are gone, because a signature covers the message and the parents.
  - Commits carry no co-author trailer from now on.
  - The rule stands: `main` is not rewritten again.
  - A branch cut before the rewrite is rebased with `git rebase --onto origin/main 235ecaf <branch>`. Merged as it is, it would bring the old history back.
- **Evidence.** A check of all 471 old and new pairs: the same tree, author, committer and encoding; parents that map; and each message equal to the old one without the trailer lines, with quoted hashes translated. GitHub's GraphQL `authors` lists one account on every commit of `main`.

## 66. The Vitest recorder: what the spike found, and how evidence reaches trommel record (2026-12-19)

- **Context.** M2's second plan ([docs/superpowers/plans/2026-12-19-m2-recorder.md](docs/superpowers/plans/2026-12-19-m2-recorder.md)) builds the recorder that writes the evidence of entry 64 item 5, and `trommel record -- <command>`, which reads it. Its first task, a spike on Vitest 3.0.6 (Vite 6.2.0), 4.1.11 (Vite 8.3.8) and 5.1.0 (Vite 8.3.8), answered the plan's questions S1 to S15 ([docs/research/2026-12-19-m2-recorder-spike.md](docs/research/2026-12-19-m2-recorder-spike.md)). Seven of the plan's defaults did not hold: S2 to S7 and S9. This entry states the recorder's choices before any recorder code is written, and the plan's Tasks 3 to 7 are revised to build them.
- **Decision.**
  1. **Per Vitest major (S1, S2, S4).** On all three majors, `onAfterSuiteRun` gives one window per test file, and its `testFiles` are relative to the project's root.
     - **Isolation.** A project is `isolated` when each of its test files gets a fresh process or thread:
       - Vitest 3: its pool is `forks` or `threads`; the root's `poolOptions.<pool>.isolate` is not false; its own resolved `poolOptions.forks.singleFork` (for `forks`) or `poolOptions.threads.singleThread` (for `threads`) is not true; and neither it nor the root sets `poolMatchGlobs`. Vitest 3 gives these pools their `isolate` from the root's `poolOptions` alone, so a project's own `isolate` changes nothing, and a `singleFork` project runs all its files in one worker.
       - Vitest 4 and 5: its pool is `forks` or `threads`, and its own `isolate` is true. A worker runs only one project's files.
       - Any other pool is not isolated. A project called isolated whose worker sends two windows still fails loudly, by the check of entry 64 item 3.
     - **Clearing** is on for Vitest 3 and off for Vitest 4 and 5, by entry 63's rule that a major where some import bypasses the hooks clears nothing. Vite 8's module runner resolves a relative `import(variable)` in the worker, and Vitest then calls `resolveId` without the importer. The cost: a record made on Vitest 4 or 5 clears no cause, so its test keeps every `u:` node it reaches. That covers vuejs/core, hono and Trommel itself.
     - **Vitest's module cache is off while recording.** Vitest 5.1 caches transforms on disk by default (`fsModuleCache`), and 4.1 does when `experimental.fsModuleCache` is on. The imports of a cached module never reach `resolveId`: on Trommel with a warm cache, 68 repository files reached it only without an importer, and none with the cache off. `initialize` adds a cache key generator that returns `false` for every module, which Vitest takes as "do not cache": on 5, `ctx.cache._modules.defineCacheKeyGenerator(project.config, () => false)` for each project; on 4, `ctx._fsCache.defineCacheKeyGenerator(() => false)`. Vitest then reads and writes no cached module, and its output is unchanged. When the cache is on and the adapter finds neither method, the provider throws, and the command fails, rather than recording a run whose imports it did not see. The cost: a recorded run transforms every module, as a cold run does. *(2026-12-25: `initialize` is too late for what Vitest loads before it, the provider itself and custom reporters. On 5.1.0 with a warm cache, a plugin's read while it transformed a reporter's module never happened, and a value that reporter put into `process.env` reached the tests with no trace. So the preload also adds `--fsModuleCache=false` on Vitest 5 and later, or `--experimental.fsModuleCache=false` from 4.0.11 on, to the main process's arguments before Vitest parses them, and takes out the command's own spelling of the option, which Vitest would refuse to see twice. A prerelease version gets no option, and `initialize` alone covers it.)*
     - **Which `resolveId` is wrapped.** The `pluginContainer` of every environment in `server.environments`, for each project's Vite server, on Vite 6 and Vite 8 alike, each container once: Vitest 5 projects may share the root's server. `server.pluginContainer` is not wrapped. On Vite 6 it delegates to the environments' containers, and on Vite 8 it is never read, because its getter can print a deprecation.
     - A Vitest major below 3 is refused, and a major above 5 takes 5's values. A Vite major with no adapter gets no wrap, `clearing: false` and no transformed modules. That is sound, because each load that only Vite explained becomes `unexplained-load`, and each main-process read stays in run scope.
  2. **The transport:**
     - `TROMMEL_RECORD_DIR` is a fresh directory under the OS temp directory, never under the root.
     - `run.json` is `RunEvidence` without `windows`, with `format: "trommel-evidence-1"`.
     - `windows.ndjson` has one `Window` per line, with `format: "trommel-window-1"`.
     - A worker's id is `<pid>-<threadId>-<random UUID>`, made once per thread.
     - A worker's environment is measured once, at its first `startCoverage`.
     - What a worker saw before its first window travels in that window's `before` and goes to run scope.
     - **A worker's coverage session** is opened by the preload, at the worker's first line, and stays open until the worker exits. `startCoverage` opens it only where the preload did not run, and `stopCoverage` does nothing. Vitest 4 and 5 load a project's custom test runner while `startCoverage` runs, so a session opened there can miss the runner's modules. Vitest calls `stopCoverage` after each task, also in a worker it reuses, and a session stopped there would leave the worker's later windows empty. In binary mode a take reports only the functions that ran since the last take, so a reused worker's later windows omit what its earlier ones reported. That is sound: a worker that sends two windows is in a project that is not isolated, where its windows are one scope (entry 64 item 3).
  3. **Where the hooks run (S5).** The preload installs them in Vitest's main process (`node_modules/vitest/vitest.mjs` on the main thread) and in its pool workers: on Vitest 4 and 5 the entries under `node_modules/vitest/dist/workers/`, on Vitest 3 tinypool's `node_modules/tinypool/dist/entry/process.js` and `worker.js`. It installs them in no other process, and the worker half installs them where the preload did not run.
     - `trommel record` puts the preload first in `NODE_OPTIONS`. Node runs `--import` modules in order, and every `--require` module before them, so a start-up module of the user's would otherwise read files unseen.
     - The run's `preload` is false, so every record is flagged `preload-missing`, when the main process's `NODE_OPTIONS` holds an `--import` before the preload's, or its `NODE_OPTIONS`, its `execArgv` or a project's worker `execArgv` holds `--require`, `-r`, `--loader`, `--experimental-loader`, `--env-file` or `--env-file-if-exists`. The preload cannot see what those read. The cost falls on runs that preload code of their own, such as `-r dotenv/config`.
     - Events that a worker logs after its last take are lost, because Vitest ends its workers without an `exit` event. They come after the worker's last test file.

     The hooked calls (Task 4 of the plan). They cover the callback and sync forms of `node:fs`, `fs.promises`, and the `FileHandle` that an `open` returns:

     | Call | Events |
     |---|---|
     | `readFile`, `openAsBlob`, `createReadStream`, and `open` with flags `r` or `rs` | `read` P |
     | `open` with `r+`, `rs+`, `a`, `a+`, `ax` or `ax+`; `appendFile`; `truncate` to a length above 0; `createWriteStream` with flags `a` or `r+` | `read` P (`t` before the call), then `write` P (after, on success) |
     | `open` with `w`, `w+`, `wx` or `wx+`; `writeFile`; `createWriteStream`; `truncate` to 0 | `write` P |
     | `copyFile`; `cp` | `read` A, or for `cp` a `read` per file and a `list` per directory of the source tree; then `write` P |
     | `rename` | `read` A, `remove` A, `write` P |
     | `link` / `symlink` | `read` A then `write` P / `write` P |
     | `mkdir` | a `write` for each directory it created; none when the directory existed |
     | `rm`, `rmdir`, `unlink` | `remove` P, on success |
     | `stat`, `lstat`, `access`, `exists`, `existsSync`, `realpath` (and `.native`), `readlink` | `stat` P |
     | `readdir`, `opendir` | `list` P, with the names |
     | `glob`, `globSync` (where present) | a `stat` per result, and a `list` of every directory below the pattern's static prefix |
     | `chmod`, `chown`, `utimes`, `fsync`, and calls that take a file descriptor | none |

     Besides `node:fs`: the seven `child_process` functions and `new worker_threads.Worker` log a child, `Module._resolveFilename` logs a `require` pair, and `trackEnv` records the environment variables read.
  4. **Native ESM (S15).** No hook. With the module cache off, no repository file of Trommel ran without an explanation, so `module.registerHooks` is not added. A repository file that loads natively is `unexplained-load`.
     - **Amended 2026-12-30: a hook for what an import finds and does not find.** Node looks for an ES module inside the runtime, past every other hook. So a native `import()` of a file that is not there, inside a `try`, left no trace and no flag, and a commit that adds the file could have skipped the test. `module.registerHooks` now logs each resolution of an `import()` or an `import.meta.resolve` that finds nothing, and each one that finds a file outside `node_modules`, as a pair of its own kind (`import`). Entry 68 item 2 says what the record makes of them. Every Node that Trommel supports has the hook (22.15). A repository file that loads natively stays `unexplained-load`.
  5. **Bookkeeping (S6, S11):** Vitest's results cache, each project's Vite `cacheDir`, each `node_modules/.vite-temp` directory the main process wrote in, and Vitest's module cache directory. That is `fsModuleCachePath` when set, and otherwise `node_modules/.vitest-cache` on Vitest 5 and `node_modules/.experimental-vitest-cache` on Vitest 4, below Vite's workspace root. Vitest creates and tags that directory even when every module bails out of the cache. The config bundle in `.vite-temp` is reported through `configFileDependencies`, so naming it bookkeeping drops nothing. The store of `experimental.recordDependencies` is `<cacheDir>/dependencies.json` (5.1.0), which the plan's cross-check reads.
  6. **One rule in core (S8, Task 3).** In run scope, a main-process `stat` of a module Vite transformed is that module, under the conditions under which its read is (entry 64 item 3). Main-process stats hit transformed modules on every major: 631, 191 and 47 of them in the probe, and 42 on Trommel. The plan's other rule, that a `stat` of `<root>/.git` maps to nothing, is dropped (S7): neither Vite major looks for `.git`, and no run touched a `.git` under its root. A main-process access to `.git` stays `untracked-read`, which flags every record.
  7. **Children the main process may start (S5).** By file and arguments:
     - a `fork` or a `Worker` whose file's realpath lies in the `vitest` or the `tinypool` package;
     - esbuild's service: basename `esbuild` or `esbuild.exe`, with an argument that starts with `--service`;
     - Rollup's report probe on Windows: `process.execPath` with exactly `-p` and Rollup 4's report-header script;
     - the command string `net use`, exactly, which Vite runs on Windows to map network drives;
     - the three commands that Tinypool, Vitest 3's pool, runs when it loads to count the processor's cores: two pipes that start with `cat /proc/cpuinfo` on Linux, and `sysctl -n hw.physicalcpu_max` on macOS, each by its exact text. Each worker of Vitest 3 loads Tinypool too, so a worker may run these, and nothing else *(2026-12-27)*.

     None of them reads a repository file: Vite 6 bundles the config through an esbuild `onLoad` that reads each file with the main process's `fs`. Any other child flags every record `subprocess`. *(2026-12-25: this holds for Vite's own builds only. A build that other code starts through esbuild's service is item 17's.)*
  8. **The command:**
     - the rewriting rule of the plan's Task 7: the first argument named `vitest`, then `run` or `related` kept, `watch`, `dev`, `bench`, `init` and `list` refused, and `run` inserted otherwise;
     - the four flags, `--coverage.enabled=true --coverage.provider=custom --coverage.customProviderModule=<provider> --coverage.reportOnFailure=true`, right after the subcommand, and a command that already passes a `--coverage` flag refused;
     - on Windows, a `.cmd` or `.bat` shim runs as `cmd.exe /d /s /c "<line>"`, each argument quoted as cross-spawn quotes it;
     - `--config`, refused when the tree has its own `trommel.config.json`.
  9. **The recorder's footprint.** When the recorder lives inside the recorded repository, its own runtime files and core's two leaf modules run in every worker, so they are in every record. That is a precision cost on Trommel only; elsewhere they are outside the root. *(2026-12-25: item 18 keeps these files from flagging every record.)*
  10. **Time (S9), global stores (S13) and one worker with two environments (S10):**
      - **`t` is `Number(process.hrtime.bigint()) / 1e6`**, the machine's monotonic clock, which every process and thread of a run reads alike. This amends entry 64 item 5. `performance.timeOrigin + performance.now()` placed a forked child's time up to 9.8 ms outside the interval in which its parent saw it reply, on Windows. Core compares `t` across processes in two places, and skew breaks both: the output rule (entry 64 item 6), where a read sorted after another process's write could be taken as an output and dropped, or another test's write sorted after a read could hide a `modified-read`; and run scope's "wrote before the read" (item 3), where a worker's write sorted after a main-process read would let that read leave run scope. `t` is never compared across runs or with wall time, so no core code changes, only the comment of `FileEvent.t`.
      - pnpm 10's global virtual store and Yarn 4's global cache map to `outside`, and Yarn's `.pnp.cjs` in the root to its own file node. Nothing changes.
      - No worker ran two projects' files on any major, and a project's `env` applies before `startCoverage`. A worker's environment, measured at its first `startCoverage`, holds for each of its windows.
  11. **Symlinks and outputs (2026-12-22).** This amends entry 64 items 5 and 6.
      - **Core.** A read is the record's own output only when one of the record's own writes or removals covers the read's `real`, or its `path` when `real` is null. The read's `path` is no longer matched against the record's own writes. The own writes keep both keys, `path` and `real`, so a write through a link still covers its target. Other tests' writes and removals keep matching on both the read's `path` and `real`, folded for case, which can only add flags.
      - **Hooks.** A write that creates or replaces a directory entry (`symlink`, a `rename` onto P, a `cp` destination entry) gets as `real` the entry's own location, the realpath of its parent joined with its name, not where a link points.
      - **Why.** A test that makes `<tmp>/link -> <root>/fixtures` and reads `<tmp>/link/one.txt` lost its dependency on `fixtures/one.txt`: the read's `path` had the test's own written `<tmp>/link` as an ancestor, and the symlink write's `real` was the link's target, so either key made the read an output. A skipped test that should run is the bug this tool must not have.
      - **Cost.** Almost none. A read with an unknown `real` falls back to its `path`. A read through a link that another test or `globalSetup` made stays flagged, as before.
  12. **A directory above bookkeeping counts when the run found things below it (2026-12-23).** This amends entry 64 item 3. A main-process `write` with `found: 'dir'` of a directory that S lacks and that lies strictly above a bookkeeping prefix (`node_modules` for `node_modules/.vite`) does not count as the main process's writing under the root. That holds only while no event of the run, in any process (the main process's files, every window's files, and what windows carried in `before`), found an entry (`found` not null) strictly below that directory outside bookkeeping, other than another directory the exception covers. Otherwise the write counts, as any write under the root does.
      - **Why.** `rename` and `cp` log one directory write (table above) and can bring files with them, and an allowed child's writes are invisible to the hooks. A test that read such a file saw an output, and the main process's reads of the transformed modules left run scope, so a dependency fell out of the closure. Going by what the run found covers every way files can arrive.
      - **Cost.** On a fresh checkout nothing is found below a directory the run created, so the exception still keeps transformed modules out of unrelated records. A run that does find something below it keeps those modules in run scope, which is coarse and sound.
  13. **`.git` is left out of the root listing (2026-12-23).** This amends entry 64 item 6. In the listing comparison, a listing of the repository root leaves out the name `.git`, as it leaves out names git ignores. Only the root: a `.git` in a listing of any other directory is compared as before. Reads and listings below `.git` stay flagged.
      - **Why.** Every checkout has `.git` at its root (a directory, or a gitdir file in a worktree), so no test can depend on its being listed. Vitest's test glob lists the root in the main process, so without this every record of every run was flagged `untracked-read d:`.
      - **Cost.** None.
  14. **On Windows the recorder logs no path that cannot exist there (2026-12-23).** This amends the table of hooked calls in item 3 above. On Windows the recorder logs no event whose path, after its drive or UNC prefix, has a segment that ends in `:` or holds one of `<>"|?*`. Such a path can never be found, so it carries no dependency. Core is unchanged, because it does not know the recording platform and `c:` is a legal name on Linux.
      - **Other colons are logged (2026-12-24).** The rule first dropped every path with a colon after the drive prefix. NTFS can open some of those: `a.ts::$DATA` is the content of `a.ts`, `a.txt:meta` is a named stream, and `d::$INDEX_ALLOCATION` is the directory `d`. A read of `src/a.ts::$DATA` maps to `f:src/a.ts` through its `real`, and the stream's own path is flagged `untracked-read`, because S holds no such name.
      - **Why.** Vite 6's main process stats `<root>\<cwd as given>`, which holds the drive letter in the case of the working directory. The two misses map to `f:` nodes of different case, so the records of a lowercase and an uppercase working directory differed.
      - **Cost.** None.
  15. **Only the runner's own read or `stat` of a transformed module is that module (2026-12-24).** This amends entry 64 items 3 and 5, and item 6 above. A main-process event leaves run scope only when, besides the conditions of entry 64 item 3, the recorder marked it `by: 'runner'`. An unmarked event stays run scope.
      - **The mark.** A main-process `read` carries it when its direct caller, the nearest stack frame outside Node, is Vite's `loadAndTransform` or code in `vitest` or `vite-node`. A main-process `stat` carries it when its direct caller is in `vite`, `vitest` or `vite-node`. No other event carries it. *(2026-12-25: two limits. An asynchronous frame is no direct caller: V8 adds the function that awaits a promise, so a plugin's `promise.then(readFile)` would look like Vite's or Vitest's own call. And a read by `loadAndTransform` counts only in a server Vitest made; a server that a plugin or a `globalSetup` file starts is that code's own reader.)*
      - **Requests through Vite.** A plugin that asks Vite for a module makes Vite the reader. So the recorder wraps `transformRequest` (of the server and of each environment), `ssrLoadModule` and `fetchModule`, and a call whose direct caller is outside those three packages counts as an unmarked read of that module and of everything it imports. *(2026-12-25: so do the other ways to get a module's code: `warmupRequest`, a module runner's `import`, the module graph's lookups and maps, and Vitest's `project.import`. Reading a graph's map counts as a request for every module in it. An environment's `fetchModule` is a request unless Vitest itself calls it, because a plugin can start a module runner of its own and Vite then makes that call. An `import()` of a variable is in no module graph, so "everything it imports" also takes what each module runner in the main process evaluated.)*
      - **Why.** A plugin that reads a module's source while it transforms another, or at start-up, can put that text into any module, and the reader's scripts never show it. Tagging each read with the module in progress, and making it an edge from that module, was rejected for two reasons. Vitest reads every test file outside any load or transform on 3.0.6, 4.1.11 and 5.1.0, and 5.1.0 also every module, so those untagged reads would stay run scope and every record would hold them all. A plugin that reads a file once and caches the text (`text ??= readFileSync(file)`) would tag only the first module it handled, and every later module would lose the dependency.
      - **Cost.** A plugin that reads many modules itself makes every record hold them. A renamed loader function in Vite makes records large, never wrong.
  16. **What the package manager writes about its own install is decided by the lockfile (2026-12-24).** This amends entry 64 item 6. Two things under the root map as a miss below `node_modules` does, with no flag: a `stat` that finds a folder named `node_modules`, and a read or `stat` that finds `.package-lock.json`, `.modules.yaml`, `.pnpm/lock.yaml`, `.yarn-integrity` or `.yarn-state.yml` directly below a `node_modules`. They map to `f:<path>`, its ancestors, and the lockfile node, or, in a nested project, that project's lockfiles. They stay flagged when no lockfile is parsed, and `modified-read` when S holds the path. A listing of `node_modules` and any other file there are as before, and so is a `node_modules` folder that S holds as a directory, which keeps its listing node. The output rule comes first, so a path another test wrote is still flagged, and a real path outside the root is judged as before.
      - **Why.** Every record of an installed project was flagged, so none could ever support a skip. On Vitest 3.0.6, 4.1.11 and 5.1.0, Vite stats the `node_modules` folder. Vitest 5.1.0 also reads `node_modules/.package-lock.json` and looks for the state files of pnpm and Yarn, and Vite 8 reads `node_modules/.modules.yaml`. All of these say what was installed, which the lockfile decides.
      - **Cost.** Any change to the lockfile then selects every recorded test. A miss below `node_modules` already causes that on Vitest 4 and 5.
  17. **Files that native code opens (2026-12-25).** The hooks see Node's `fs`. Code that opens a file in native code leaves no event, so a new flag, `native-read`, says that a scope ran such code. This amends entry 64's flags and item 7 above.
      - **`process.loadEnvFile(path)`** logs a `read` of the path, `.env` in the working directory by default. No flag.
      - **A native addon.** `process.dlopen` is wrapped. An addon loaded in a worker flags the window it was loaded in and every later window of that process or thread; one loaded before the first window, or in the main process, flags every record that holds that scope. In the main process three are exempt: Rollup's, which parses text it is given; `fsevents`, which Vite loads on macOS when it starts and which reports changes but reads nothing; and Rolldown's, for the next point.
      - **A bundler build in the main process.** esbuild and Rolldown read the entries of a build and what they import by themselves. A build flags every record, unless each of its entries is a configuration file whose dependencies the run reports: that is Vite bundling the config. Rolldown's builds are seen where its addon's bundler, watcher and dev-engine classes are used, and esbuild's in the `build` requests on its service's input. A request the recorder cannot decode, or a command it does not know, counts as a build. So does the rest of Rolldown's addon that looks for files on its own: its `ResolverFactory`, its copy of Vite's resolver when code other than Vite makes one, and any of the exports the recorder watches that is missing.
      - **A TypeScript configuration that Rolldown looks for.** Vite 8 has Rolldown find the `tsconfig.json` of each TypeScript module, and with `resolve.tsconfigPaths` of each importer. Rolldown takes the nearest one that includes the file, itself or through its `references`, and else goes on above it; it reports only the last file it took. The recorder does not match the patterns. It logs a `read` of every `tsconfig.json` from the module's directory up to the root, and of all that each extends and refers to, found or missing. Above the root it goes on only while it has found none. A file that the `tsconfig` option names is read in place of the search. No flag, unless a file names one that cannot be found or read.
      - **`node:sqlite`, `node:wasi` and `node:ffi`.** A process that has loaded one, by `process.moduleLoadList`, flags as an addon does. An in-memory database flags too: hooking the module would load it in every process and print its warning.
      - **`vite-node` is Vitest's only on Vitest 3, and only as Vitest's own server.** This amends item 15. On 4 and later no call from `vite-node` counts as the runner's. On 3, a request to Vite counts as Vitest's when it comes through the server object the recorder hands to Vitest's own `vite-node` server, and a `read` by `vite-node` carries no mark. A plugin can run a `vite-node` server of its own over Vitest's Vite server. Other code that takes the server from `project.vitenode` gets the plain one, so what it makes from that is not trusted either.
      - **Why.** On 3.0.6, 4.1.11 and 5.1.0, a file read by an esbuild or Rolldown build in `globalSetup` or a plugin, by Lightning CSS's `bundle`, by `process.loadEnvFile` or by `node:sqlite` was in no record, with no flag. An ordinary run loads one addon, Rollup's or Rolldown's, in the main process, and none in a worker, so it stays unflagged. On 4.1.11 and 5.1.0 a project made from Vite's TypeScript template lost `tsconfig.app.json`, which its `tsconfig.json` only refers to; the static map reads the nearest `tsconfig.json` and what it extends. Vite 6 reads the same files through `fs`, so 3.0.6 held them.
      - **Cost.** A test that loads an addon always runs, as one that starts `git` does. A plugin that loads one flags every record; Tailwind 4's scanner and Lightning CSS as Vite's CSS transformer are the cases to expect. Allowing a known addon needs a proof of what it reads, and waits for M4. Under `--project`, Vite bundles the configuration files of the projects left out too, and nothing reports those, so every record of such a run is flagged where one has a file of its own; in the runs checked, on all three versions, the records held those files anyway, so M4 can look at lifting this. Every `tsconfig.json` a run looked up is in all its records, as on Vitest 3.
  18. **The recorder's own files are explained (2026-12-25).** This amends item 9 and entry 64's `unexplained-load`. The run reports the recorder's two entry files, the preload and the provider. When they lie in the repository, they and every file the static map reaches from them, through files that hold no uncertainty cause, count as explained. They stay in every record's closure. The recorder's own files name every import with a literal, so none of them holds a cause, and a test keeps it so: a `u:` node counts as changed in every plan (ADR-0005), and one in these files would keep every record of this repository from supporting a skip.
      - **Why.** Node loads them natively, so nothing the recorder observes explains them, and all 86 records of Trommel's suite were flagged. `unexplained-load` means that whatever chose a file left no probes. Here the command names the two entries, and certain imports name the rest, so a different file can load only if one of these changes, and each is in every closure.
  19. **What a test may do to its files and its process (2026-12-25).** This amends entry 64 item 6 and the table of hooked calls in item 3 above.
      - **A miss is a missing folder too.** A miss maps to `f:<path>` and `d:<path>`. Whoever looked would find a folder there as well as a file, and then only the `d:` node changes.
      - **A write can need its path to be absent.** `mkdir`, `link`, `symlink`, an exclusive `open`, `writeFile` or `copyFile`, a `rename` onto nothing and a `cp` of a folder to nothing log their `write` with `created: true`. It is a miss at that path, and what the test reads there afterwards is still its own output. Item 12's exception holds here too: the `node_modules` that Vitest makes for its own files, where there was none, is no miss. A removal holds the node of the entry of S it removed.
      - **A write needs its folder.** It holds `d:<folder>` when S has the folder and it is not the root. When a call that writes or removes fails, a `stat` of its path and of its folder says why.
      - **A write can keep what was there.** `writeFile` and `open` with a flag that does not empty the file log a `read` as well. `cp` logs a write for each entry it covers, so a file that was already in the target folder is not taken for output. With `force: false`, `errorOnExist`, a `filter` or `COPYFILE_EXCL`, it logs a `read` of each file it finds there first.
      - **Calls that need a path to be there** log a `stat`: `chmod`, `chown`, `utimes` and their variants, `statfs`, `watch`, `watchFile`, and a `truncate` to nothing.
      - **A stream opens its file through `fs.open`,** so the hook on `open` sees it. `createReadStream` and `createWriteStream` are not wrapped, and a test that replaces `fs.open` gets what it would without the recorder.
      - **The hooks use their own copies.** They keep Node's `process.hrtime.bigint`, `process.cwd` and `process.platform` from before any test, tell a URL by its shape, and read the run's root once. A test may mock each of these, or replace `process.env`. The environment they watch accepts every write that Node's does.
      - **Three more details of `native-read`.** `process.binding`, asked for `fs`, `fs_event_wrap`, `process_wrap` or `spawn_sync`, gives code Node's own functions, past every hook: detail `process.binding`. `module.register` starts a loader thread, whose own reads and choices no hook sees: detail `module.register`. A worker that starts without the preload, because `test.env` replaces `NODE_OPTIONS`, ran code before the hooks: detail `worker-start`.
      - **Why.** On 3.0.6, 4.1.11 and 5.1.0, `process.env.X = …` threw for a variable that existed. A write under fake timers, a mocked `process.cwd` or a mocked clock lost a read or changed what the test saw. A commit that added a folder a test had found missing changed no node of its record. A file that `cp` or an appending `writeFile` left in place was in no record. Each now has a test in `packages/vitest/test/test-code.test.ts`, run on each version.
  20. **Ordinary runs that lost their records, or were flagged without need (2026-12-25).** This amends items 7 and 8 and entry 64's flags.
      - **Snapshots.** `@vitest/snapshot` reads a `.snap` file and runs its text with `new Function`, a script with no URL. The worker asks V8 for the source of each such script that ran, and leaves out one that starts as a snapshot file does. The `read` of the file is logged. Any other script without a URL is still `unmapped-script`. *(2026-12-30, entry 68 item 3: no script without a URL is `unmapped-script`, and the worker no longer asks V8 for its source.)*
      - **A file that a plugin names by its absolute path.** Vite resolves such a path to itself, for an asset, `?raw` and `addWatchFile`. The static resolver does not take absolute paths, so the pair is judged as the relative path to the same file, when S holds it.
      - **Vitest's search for test files.** It lists every folder its patterns can reach, those git ignores among them: `dist/` after a build, or `.trommel/` after a first recording. Each such listing was an `untracked-read` on every record. The recorder marks the listings that a project's `globTestFiles` makes, with `by: 'runner'`, and one of a folder that git ignores and S lacks is left out. What the search finds there decides only which test files run, and such a file is flagged itself. A plugin's own listing is flagged as before. A plugin that asks Vitest for the files it found, and gives the tests what it learns about an ignored folder, is not seen.
      - **Type-checked files.** With `typecheck.enabled`, Vitest reports `*.test-d.ts` files beside the tests of the same project. Such an outcome is marked, and the file is listed as unrecorded, `typecheck`. A file that is both a test and type-checked gets no record. Vitest's own type checker is a child the main process may start, known by its arguments: `-p` with the `*.vitest-temp.json` that Vitest 3 writes, or `--tsBuildInfoFile` in Vitest's `dist` folder on 4 and 5. Its output decides type-checked files only. With `typecheck.build` it carries neither, and every record is flagged `subprocess`.
      - **The command.** `trommel record` refuses `vitest <options> run`, where the subcommand follows an option, and asks for it right after `vitest`. Only Vitest knows which options take a value, and `run` taken as a filter would record fewer tests than were asked for.
      - **Git's answers** have no size limit; the default one failed on a run with many paths below `node_modules`.
      - **Why.** Each of these is common in ordinary projects. A test with a snapshot file, an imported `.svg` or a `?raw` import could never be skipped, nor could any test of a project with a build folder on Vitest 4 or 5. A project with type checks got no records at all.
      - **Cost.** The tracked folders the search lists are in every record, so a commit that adds or removes a file in one of them changes every record of the project. That is for M4: the search does not decide what a test does, unless tests share a worker.
- **Evidence.**
  - The findings document and its probe, setup script, probe provider and preload, under `docs/research/2026-12-19-m2-recorder-spike/`.
  - Two checks committed beside them. `coverage-check.mjs`: in one binary-mode session, a function that runs again after a take is not reported again; in count mode it is; after a stop and a new start it is (Node 26.4.0 on Windows, 22.22.1 in WSL). `clock-check.mjs`: in three runs of 600 round trips to forked children on Windows, `performance.timeOrigin + performance.now()` fell 3.7 to 9.8 ms outside the parent's interval, and `process.hrtime` never did; thread workers on Windows, and both clocks in WSL, never did.
  - Sources: Vitest 3.0.6 `dist/chunks/resolveConfig.BbcK25zb.js`, lines 6750 to 6905 and 6938 to 7020 (`isolateWorkers` from the root's `poolOptions`; `singleFork` and `singleThread` per project); Vitest 4.1.11 `dist/chunks/base.B6Opl8PE.js`, lines 66 to 100 (the runner loaded while coverage starts; start and stop per task), and `dist/chunks/cli-api.CnMVyzaz.js`, lines 636 to 645 (its cache's key generators); Vitest 5.1.0 `dist/chunks/index.Di8au7q4.js`, lines 953 (`resolveId` skipped for a URL that starts with `/`) and 9239 (`fsModuleCache ??= true`), and `dist/chunks/cli-api.COfZo8lK.js`, lines 5971 and 6117 (a generator that returns `false` bails out); Vite 8.3.8 `dist/node/module-runner.js`, near line 1220 (relative dependencies resolved in the runner); Rollup 4.71.1 `dist/native.js`, line 21; Vite 6.2.0 `dist/node/chunks/dep-ByPKlqZ5.js`, line 10066, and Vite 8.3.8 `dist/node/chunks/node.js`, line 2471 (`net use`).
  - The spike changed no code; the recorder was then built from these choices.
  - Trommel's own suite, recorded on Vitest 5.1.0 ([bench/README.md](bench/README.md)): 91 records, 71 with no flag and 20 flagged `subprocess`; no miss against the 2,192 dependencies in Vitest's own store; and the same records with Vitest's module cache empty and filled.
  - The recorder's tests pass on 3.0.6, 4.1.11 and 5.1.0. `packages/vitest/test/gaps.test.ts` and `test-code.test.ts` hold a shape for each way found to lose a file, and each must be in the record or flagged.
- **Implication.** The plan's Tasks 3 to 7 build these choices, and the changed rows of its "What the spike decides" say which answer changed them. Plan 3 records excalidraw (Vitest 3.0), vuejs/core (4.1) and hono (5.0) with this recorder; of them, only excalidraw's records clear causes.

## 67. A project names the runner configs its tests run with, and an unreached glob escalates the files that moved (2026-12-30)

- **Context.** Trommel planned recent commits of five open-source projects that use Vitest: Lexical, Mermaid, Vercel Workflow, Prisma ORM and Formbricks. All 50 plans, ten each, ran every test. Two causes were Trommel's own:
  - **Unrelated runner configs.** Every test depends on every file that matches the runner-config patterns (entry 24). In Mermaid the docs site's `vite.config.ts` is uncertain, and in Lexical an example app's is, so every test was held by a config it never loads.
  - **Unreached globs.** Entry 29 gave an unreached glob to the root. Lexical's `scripts/bench-get-writable.mjs` names the repository root with `new URL('..', import.meta.url)`, which is a glob over every file (entry 26). No test imports the script, so any commit that added or deleted a file ran everything, a new test or changeset included.
- **Decision.**
  1. **`projects[].configs`** lists the config and setup files a project's runner loads, as literal paths from the repository root.
     - The project's tests depend on `package.json`, `.env*` and `inputs.global` as before, and on each listed file and what it imports.
     - They also depend on **which** runner configs exist: a node `g:names:<pattern>` for each default pattern, with no edge to the matches. Adding or removing any runner config still runs those tests, since a runner can pick up a new file in place of the listed one.
     - **A listed file that does not exist makes the tests uncertain**, so a typing error runs them.
     - An edit to a config that no project lists follows entry 29: if no test reaches it, it escalates its owning package.
     - A project without the key keeps the default, every runner config. Rules go by `root`, so a test below two projects' roots gets what both say. When no project has the key, the map is byte for byte what it was.
  2. **An unreached glob escalates the files that entered or left it.** The glob's hash covers which files match and nothing else, so those files are the change.
     - Each escalates its owning package, and `inputs.ignore` exempts it by its path, as for any unmapped input. A file that already escalated is not named twice.
     - **The packages of the scripts that lead to the glob escalate too:** every file from which the glob can be reached. A test may start such a script, most likely one in its own package. For a script of the root, only the root's own tests run (`testsOnly` in the plan), because every test reaches the root's `package.json`.
     - If no added or deleted file explains the change, the root escalates as before. `g:workspaces`, which has no patterns, is such a glob.
  - **The engine stays `trommel-static-6`** (entry 26's rule): no hash definition changes, and a map that holds a `g:names:` node comes only from a config with the new key. A changed config is an L3 anyway.
  - **Amends** entry 24 (which global inputs a project's tests have) and entry 29 (an unreached glob belongs to the root and cannot be ignored).
- **Rejected.**
  - **Guessing a test's config from its folder.** A config can live in `config/`, or be named with `--config` from another package. A wrong guess skips tests.
  - **Reading which project a config belongs to from the config.** Entry 49 rejected reading runner configs for aliases, for reasons that hold here.
  - **No escalation for an unreached glob.** An added file that a glob matches is exempt from L1 because the glob reports it (entry 26), so nothing would report a new file in a folder that a script lists.
  - **Only the package of the script.** For a script of the root that is everything again, and it says nothing about the package the file is in.
- **Limits.**
  - The list is trusted, like `aliases`. A runner file that is loaded and not listed is unseen by the tests. A record holds the config, its imports and the setup files that the runner reported (entry 64), so a later check can compare the two.
  - A test that starts a script of **another** package, or of the root from inside a member, is not run when a file enters or leaves a glob of that script. The same test is already missed when the script itself changes (entry 29). Before this entry the glob's root escalation ran it.
- **Evidence.**
  - **The real CLI on the last 16 first-parent commits** (up to `487a61484` and `881615236`). Before, each of the ten newest in each project ran everything.

    | Project | Test files | Would run, per commit | Median | Of all possible runs |
    |---|---|---|---|---|
    | Lexical | 1,139 to 1,147 | 91 to 1,146 | 771 | 12,148 of 18,304 (66%) |
    | Mermaid | 2,161 to 2,165 | 676 to 1,214 | 679 | 12,171 of 34,622 (35%) |

    - Six of Lexical's 16 still run everything: four dependency bumps (§10 item 18 in HANDOFF) and two that edit `vitest.setup.list-item-blocks.skips.json`, which no listed file imports.
    - 676 of Mermaid's tests always run, most of them because `packages/conformance/src/corpus.ts` names the repository root and reaches every file.
    - No plan would skip a test file that the commit changed. The tests were not run. A search of the would-skipped tests for changed files finds tests that read them through `fs`, a known limit: Lexical's `MarkSuggestions.test.ts` reads `lexical-y/src/internal/Binding.ts`, which `487a61484` changed.
  - **This repository's last 70 non-merge commits** up to `e7a4b66`, against `main`'s CLI: the same map bytes and the same selections on all 70, 1,787 of 7,247 test-file runs. `tools/golden check` exits 0 on all six, with no summary changed.
  - **16 hand mutants, all caught**, among them: deleted files not counted, no fallback to the root, ignored files escalated, scripts not followed, a root script escalating everything, a names node with edges to its matches, a missing config accepted, and glob characters in a path taken as a pattern.

## 68. Gaps 1, 2 and 3 are closed for records, and what the open-source recordings found (2026-12-30)

- **Context.** Three gaps where a runner's or a tool's config decides what loads were suspended to M2 (HANDOFF §10 item 19, from entries 45, 48 and 49). M2's third plan ([docs/superpowers/plans/2026-12-28-m2-open-source-runs.md](docs/superpowers/plans/2026-12-28-m2-open-source-runs.md)) decides each, and records the suites of excalidraw, vuejs/core, hono and Trommel to look for more.
- **Decision.**
  1. **No skip that rests on a record can miss one of the three gaps.** The record holds what decided the load, or it carries a flag. A plan that rests on the static map alone never enforces, and keeps all three as limits (HANDOFF §11).

     | Gap | What the record holds | Shown by |
     |---|---|---|
     | 1. A package requires a workspace name it does not declare | the file, and what chose it (item 2) | the gap 1 cases of `packages/vitest/test/gaps.test.ts`. None of the four recordings has a case of it |
     | 2. A stylesheet's load path or alias | the partial, and the places looked at before it. Without `css`, a stylesheet cannot change a result | `gap-stylesheet`, and the real Sass 1.51.0 of excalidraw with two load paths: the record holds the partial and the path that is looked at first |
     | 3. An undeclared alias | `resolution-mismatch`, with the alias kept for M3 | `gap-alias`, and vuejs/core with its aliases named only in the Vitest config: 182 of 184 records are flagged, and the two others are of tests that use none (item 4 checked them) |

  2. **What chose a file that a package loads by name.** This amends entry 64 item 6.
     - **The rule.** When a package or Node's own loader reads a file of the repository that Node can load as code, the record also holds the listing and the `package.json` of every folder above that file. It also holds each `package.json` and symlink of the repository that leads out of its own folder. The rule applies whoever else imports the file.
     - **Failures.** A `require` or an `import()` that finds nothing brings what would have made it succeed: the listings and `package.json` files on the way, or those of the workspace member of that name. The name may be the member's own or the one that the lockfile links it under. A `require.resolve` with `paths` is judged from each of those paths.
     - **An `import()` that finds nothing counts whoever asked,** a repository file too. It may come from code made from a string (item 3). Node then names the file that made the code, or none, and the static map has no edge for it. A `#name` brings the folders and `package.json` files of the package that asked.
     - **A file that Node finds and cannot load.** An `import()` of a member whose entry is a `.tsx` file fails after Node has found the file, and `import.meta.resolve` loads nothing at all. The hook of entry 66 item 4 shows both, and the record holds the file and what chose it.
     - **A path that never ran.** A package may ask from `createRequire(process.cwd() + '/noop.js')`. What was found hangs from that path, so the record holds the path too, even when there is no such file.
     - **A `main` that names no file.** Node then falls back to `index.js`. The record also holds what would fill the `main`: the listings on its way.
     - **Why.** The record held the file, but a change to the member's `main` or `exports`, or a new file that Node tries first, left the record unchanged. A test could have been skipped wrongly.
     - **On Windows,** a package's `require('.\x')` that finds nothing is judged as the relative path that Node takes it for.
     - **Cost.** Small. From the same evidence, built with and without these rules, the median record holds 13 more nodes of 2,682 on hono, 43 more of 9,491 on excalidraw, and none on vuejs/core. On the 91 test files that Trommel had on 2026-12-25 the median went from 479 to 485, and no record gained a flag.
  3. **Code made from a string does not flag a record.** This replaces entry 66 item 20's rule for snapshots. `eval`, `new Function` and `node:vm` run scripts without a file. The read that gave the string is in the record, and so is each module such a script loads, with what chose it. The recorder leaves out a script whose URL is empty or `evalmachine.<anonymous>`. One that names itself is still `unmapped-script`, because it may be a file that the recorder failed to place.
  4. **The closure check.** `bench/record-closure-check.ts` looks for misses without a second source of truth. In a copy of the checkout it overwrites every tracked file that a record does not hold, then runs that test file alone. A test that then fails, and passes when the files are back, depended on a file its record lacks. It refuses a copy whose `node_modules` leads elsewhere, or where a workspace link has become a folder, because a test would then load files that the check does not overwrite. It replaces files and never writes into them, so a hard link to another checkout is safe.
     - **What it found.** Every unflagged record holds: 184 of vuejs/core, 139 of hono, 154 of excalidraw and 73 of Trommel.
     - **What it does not cover:** a file whose absence decides a result, a package, the environment, and records with a flag. It is also only as strong as the number of files it can overwrite. On vuejs/core the static map alone puts the same 585 of 704 tracked files in every closure, so 119 were overwritten; on excalidraw 433 of 1,342, on hono 518 of 585, and on Trommel 522 of 560.
  5. **What the recordings found.** Each was fixed with a test that failed first, on Vitest 3, 4 and 5. None of them lost a dependency. Item 7 has what they did not show.
     - **A suite that runs in jsdom, happy-dom or another browser-like environment** could not be recorded when Trommel is installed outside the project. Vitest serves such an environment as Vite's `client`, which loads no file outside the project, the recorder's among them. vuejs/core lost its whole `unit-jsdom` project. The recorder's provider is now in each project's `safeModulePaths`.
     - **An environment named by a relative path** (`./page.js`) is resolved from the project's root. It was `unexplained-load`.
     - **A script that jsdom runs from its document's text** has the document's address as its URL: `about:blank`, or `http://localhost:3000/` in Vitest's environment. It is code made from a string (item 3). An address that ends in a script file's name is still `unmapped-script`.
     - **An alias to a folder** (`@` to `./src`) makes Vite resolve twice: `@/deep/c`, then `<root>/src/deep/c`, which has no extension. The second pair is judged as the relative specifier it stands for, with its probes. This extends entry 66 item 20 and amends entry 64 item 7. The first pair is judged as before, so an alias that no `tsconfig.json` and no `aliases` entry names is still a `resolution-mismatch`.
     - **Vite's own answer for a Node module.** In a browser-like environment Vite looks for an installed package called `util`, and only then answers with an empty module of its own, `__vite-browser-external:util`. Such a pair agrees when the static resolver finds no such package either, and the record holds that there is none. A `browser` field's answer is still flagged.
     - **A computed import** (``import(`./lang/${lang}.js`)``) makes Vite add an import of its helper to the file. That import is left out, and the helper's code is Vite's own. The static map holds the folder's listing.
     - **A member's link to the repository's root** is an empty path in a pnpm or Yarn model, and a script of the root package's published copy was `unmapped-script`. It maps through the link now, as for any other member.
     - **Time.** Every record went through every file event of the main process: 128,917 in vuejs/core's run, 3,862 of them different. A repeat that no write separates from the first is now dropped once per run. The closure step took 282 s there, and takes 11 s with the same bytes as its result.
  6. **What stays flagged or uncertain, and waits for M4.** Each costs a test run and hides nothing.
     - **An uncertain file that a record holds keeps it from supporting a skip,** even when the test never ran it. A closure holds what the static map reaches as well as what ran, and a `u:` node counts as changed in every plan. No record of vuejs/core could support a skip, 3 of excalidraw's 154 could, and 132 of hono's 146. One file, `subset/woff2/woff2-bindings.ts`, holds back 151 of excalidraw's. This is the largest cost the recordings show.
     - **Vitest 4 and 5 clear no cause** (entry 66 item 1), so the same holds for a computed import that ran there.
     - **Children:** four of hono's tests start Node, esbuild or workerd.
     - **The pools `vmThreads` and `vmForks`** flag every record on Vitest 5.1.0, as `unmapped-script`: Vitest runs a script of its own there, `virtual:vitest-capture-context-keys.js`. The dependencies themselves are in the record. Neither pool is a default, and none of the four suites uses one.
     - **A JSX runtime that only the runner's config names** (`oxc.jsx.importSource`): two of hono's tests.
     - **A script of a name that is both linked and installed** counts as either (entry 64 item 6): one of hono's tests, where a package brings the published hono along.
     - **An alias that neither `tsconfig.json` nor `aliases` names** flags each test that uses it. One that only `aliases` names flags nothing, but the static map still marks its importers as uncertain, because no installed package has the name. Their records cannot support a skip.
     - **A module outside the repository that a test imports through Vite,** such as one it writes into the temp folder, is a `resolution-mismatch`. Vite looks for `/tmp/x.mjs` below its root first, so the repository can decide that import.
  7. **What the recordings did not show.** The branch was also reviewed with small repositories in which one edit changes a test's result, so that its record must change or carry a flag. These were missed, and each now has a test that failed first:
     - the `import()` cases, the path that never ran, the `main` that names no file and the member under another name (item 2);
     - **a project's own `resolve.extensions`.** On Vitest 4 and 5 Vite looks for a file inside Rolldown, where no event shows the names it tried first. A new `c.web.js` beside `c.js` left the record unchanged. The run now reports a list that has an extension Vite does not try by default, and the record holds the absent files that would have won.

     Three things were flagged for no reason. Node was given the absolute path of a file outside the repository, such as a module that a test writes into the temp folder: nothing in the repository chooses that file, so the pair is left out. An absolute path into a folder whose name starts with a dot (`.storybook/preview`) was judged as a package's name. On Linux, Vitest 3 asks the disk for an id such as `/@fs/repo/setup.js` as if it were a path. Nothing is there, and the record of a file loaded from `globalSetup` was flagged `modified-read`.
- **Alternatives.**
  - *Flag a record when a package loads a file of the repository by name.* It is as safe and simpler, but no such test could ever be skipped, and the nodes that decide the load are known.
  - *Keep the flag on code made from a string.* jsdom's selector engine compiles its selectors with `Function(…)`, and vuejs/core compiles templates with it, so ordinary DOM tests would always run.
- **Evidence.**
  - `packages/vitest/test/gaps.test.ts`, `hooks.test.ts` and `test-code.test.ts` hold a case for each gap, failure and fix above, run on Vitest 3.0.6, 4.1.11 and 5.1.0. `packages/core/test/record/` holds the rules without a runner.
  - The recordings are in [bench/README.md](bench/README.md), and how to repeat them is in [bench/RECORDING.md](bench/RECORDING.md). In all four suites every test has the outcome of the plain run.
- **Implication.**
  - HANDOFF §10 item 19 is decided. M3 may rest a skip on a record without a flag and without a `u:` node.
  - "Every unmapped script flagged" in M2's criteria means a script that came from a file. Code made from a string, and the modules that Vite makes for itself, have none.
  - **Still open for the static map.** It takes a name like `events` for the Node module. In a browser-like environment an installed package of that name wins, and only a record sees it, as a `resolution-mismatch`. A static plan never enforces, so no test is skipped because of it.

## 69. T7: what recording costs (2026-12-30)

- **Context.** T7 asks for at most 25% more wall time in a recorded run than in a plain one ([bench/TARGETS.md](bench/TARGETS.md)). Its rules were written down on 2026-12-28, before the first number.
- **Result. T7 is missed.** One of the four suites meets it.

  | Suite | Vitest | Plain | Recorded, binary | Recorded, exact counts | Closure step |
  |---|---|---|---|---|---|
  | hono, coverage off | 5.0.1 | 10.6 s | 17.5 s, **+65.2%** | 17.5 s, +65.0% | 6.4 s |
  | vuejs/core | 4.1.11 | 14.3 s | 22.1 s, **+54.5%** | 22.3 s, +55.9% | 10.1 s |
  | excalidraw | 3.0.6 | 103.0 s | 143.8 s, **+39.6%** | 157.0 s, +52.4% | 22.3 s |
  | Trommel | 5.1.0 | 94.6 s | 99.0 s, **+4.6%** | not measured: a fuzz test runs into its time limit | 3.0 s |

  Medians of five timed rounds after a warm-up, in WSL on Node 24.21.0. The percentages are against the plain run.
- **Where the time goes,** studied on hono, the worst suite:
  - Of the 6.6 s that recording adds there, 4.9 s are there with the hooks logging nothing and V8's coverage off.
  - The largest single part is loading the recorder. Each of the 146 workers loads it as TypeScript, whose types Node strips again every time. A copy of the recorder in plain JavaScript gives the same closures and adds 40.1% instead of 66.3%.
  - Vitest's module cache, which a recorded run turns off, costs nothing that can be measured on Trommel.
  - excalidraw adds 40.8 s for about as many workers as hono, so its cost is mostly elsewhere. Which part it is was not measured.
- **Decision.**
  1. **The default does not change.** Binary function coverage stays. Exact counts say nothing more for a record, cost 13 points more on excalidraw, and slow a test of Trommel past its limit.
  2. **No cheaper capture mode replaces it.** V8's best-effort coverage saves 0.3 s of 6.6 on hono and flags 23 of vuejs/core's 184 records. `Debugger.scriptParsed` is slower than what it would replace. Neither lost a dependency.
  3. **The target stays at 25%,** and stays missed until a later measurement by the same rules says otherwise.
  4. **The next step is a recorder in plain JavaScript.** Entry 3 already plans it: the published CLI is bundled into JavaScript. Its bundle must also hold the recorder's preload and provider, which run in the test processes. That alone does not reach 25% on hono.
- **Why it does not hold up M3.** M2 asks for T7 to be measured, and recording is for trusted lanes only (architecture §8, risk 5): pushes to the default branch, schedules and the merge queue (ADR-0012). Its cost falls on those runs and not on each pull request's.
- **Evidence.** `bench/record-overhead.ts`, the section on T7 in [bench/README.md](bench/README.md), and the raw output in `bench/results/2026-12-30-record-overhead-*-linux.json`. In every run of every mode the tests had the same outcomes; otherwise the script gives no number.
