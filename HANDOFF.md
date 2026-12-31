# Hand-off: Trommel, after milestone M2

- **Written:** 2026-11-11 (UTC), at `main` = `32306c3` plus this document.
- **Updated:** 2026-11-14, after the foundation review and seven ADR corrections. Read §1.1 before anything else: it says where the documents now run ahead of the code. Items 1 to 3 of its worklist are done: the selector backstops (DECISIONS 29), the environment out of the map (DECISIONS 28) and resolution hubs (DECISIONS 32). Updated again on 2026-11-14 for the rename to Trommel (DECISIONS 30), and once more when the roadmap dropped its dates and commit counts (DECISIONS 31): a milestone is done when its exit criteria are met. Updated on 2026-11-15 for SMAP v0 (DECISIONS 33 and 34): item 4 is done, and the map on disk is a SMAP file. Updated on 2026-11-16 for pnpm and yarn lockfiles (DECISIONS 36 and 37): they are parsed, and the engine is `trommel-static-4`. Updated on 2026-11-19 for `trommel explain` (DECISIONS 38), and for the corpus collector, whose backlog is cleared (§5.3). Updated on 2026-11-20 for the collector's artifact downloads, which now follow a moved repository's redirect (DECISIONS 39, §5.3), and for the lockfile corpus check on six cloned repositories, with its two fixes (DECISIONS 40). Updated on 2026-12-05 for the golden-graph tooling (DECISIONS 43), after #31 merged `createRequire` under any name (DECISIONS 41) and computed module-relative URLs (DECISIONS 42). Updated again on 2026-12-05 for the six first-pass golden-graph reviews: §8 lists every fix M1 waits for, and §11 the limits the reviews found. The golden-graph plan stops after its Task 11 (Ojas, 2026-12-05); Task 12 is next. Updated once more on 2026-12-05, when both golden-graph pull requests had merged, as #32 and #33: merging #33 signed off the six first-pass reviews. Updated on 2026-12-06 for corrections to those reviews, made in place and dated: excalidraw's Finding 4, a second nested-lockfile case, joins §8's item 8; §11 names every test input that the default `inputs.ignore` exempts; a dated line in DECISIONS 43 points its incomplete fix list at §8; hono's and excalidraw's claims of absence name their commands; and `tools/golden/REVIEW-TEMPLATE.md` fixes the layout of later passes. Updated on 2026-12-07 for the golden tooling: no git it runs sees the caller's `GIT_` variables; `causeClass` puts every reason in its class, which moved prettier's and typescript-eslint's summaries but not the engine id; and the plan's 25 deferred minor notes are in a committed checklist (§8). Updated on 2026-12-08 after `.github/workflows/golden.yml` (#38) and seven lexer/resolver/glob fixes (`agy/lex-resolve-fixes`, DECISIONS 51–57): `require` value uses (§8 item 6), collision-free `g:glob:<digest>` keys (§8 item 4, bumping the engine to `trommel-static-5`), and five triage fixes are in; seven §8 items and T6 remain for M1. Updated on 2026-12-11 for the combined branch `fix/handoff8-combined`: DECISIONS 45 to 50 merged together onto `main` after the JSX automatic runtime (DECISIONS 44, #43). All nine §8 items are done, the engine is `trommel-static-6`, one bump for all of them, and no golden repository has an `open` entry; T6 remains for M1. Updated again on 2026-12-11 for T6 on the six golden-graph repositories (DECISIONS 58, golden-graphs plan Task 13): prettier, the largest at 9,806 files, builds in 1.4 s cold and 1.4 s incremental, a full rebuild while extraction is not cached, so T6 is met. Only the final sign-off of the six reviews remains for M1. Updated once more on 2026-12-11 for Ojas's first rulings on DECISIONS 45 to 50 (DECISIONS 59): entry 47 is confirmed, and three gaps of entries 45, 48 and 49, where config decides what loads, are suspended to M2 (§10 item 19). Then entries 46 and 50 and ruling R10 were confirmed, and R9 and R11 superseded (DECISIONS 60). Last, the designs of 45, 48 and 49 were confirmed (DECISIONS 61), so no ruling on entries 45 to 50 is left. Updated on 2026-12-12 for M1's final sign-off (DECISIONS 62): the six reviews are final passes, the deferred notes of the golden-graphs plan are triaged, and the plan is closed. M1's criterion is met, and M1 is done, when that pull request merges. Updated again on 2026-12-12, after it merged as [#49](https://github.com/trommelci/trommel/pull/49): the merge signed off the six final reviews, so M1 is done, and M2 is next. Updated once more on 2026-12-12 for M2's design (DECISIONS 63): Vitest only, from 3.0, with Jest after K1; the open-source suites run locally in WSL; the recorder is a Vitest coverage provider with a start-up preload; and a record may clear a `u:` node's causes that say which imports a file has. M2's first plan, the record contract and core (DECISIONS 64), was built on its branch and reviewed (§1). Updated on 2026-12-18, after it merged as [#51](https://github.com/trommelci/trommel/pull/51) on 2026-12-17: the recorder's plan is next. Updated on 2026-12-19 for M2's second plan, the recorder, and the recorder's spike and choices (DECISIONS 66). Updated on 2026-12-27 for the Vitest recorder (DECISIONS 66), which merged as [#54](https://github.com/trommelci/trommel/pull/54) the same day: `trommel record -- <command>` records a Vitest run, and M2's third plan is next. Updated on 2026-12-30 for that plan: the open-source recordings, the three gaps (DECISIONS 68) and T7 (DECISIONS 69). M2 is done, and M3 is next. Updated on 2026-12-31, after [#61](https://github.com/trommelci/trommel/pull/61) (DECISIONS 67) and [#62](https://github.com/trommelci/trommel/pull/62) (M2's third plan) merged, with every statement here that had gone out of date. §1's dated entries, §6 and §7 are kept as they were written.
- **For:** whoever continues the implementation, person or agent.
- **Reading order:** this file, then [DECISIONS.md](DECISIONS.md), then the docs it points to.

## 1. Where things stand

**M1 and M2 are done, and M3 is next.** Days 1–10 of the M1 roadmap are done and merged, and so is the rest of M1 (§8). The last step, the sign-off of the six final golden-graph reviews, came when DECISIONS 62's pull request merged as [#49](https://github.com/trommelci/trommel/pull/49) on 2026-12-12. M2's design was approved the same day: [docs/superpowers/specs/2026-12-12-m2-vitest-recording-design.md](docs/superpowers/specs/2026-12-12-m2-vitest-recording-design.md), with its decisions in DECISIONS 63.

| Roadmap day | What it delivered | PR | Its "done when" |
|---|---|---|---|
| 1 | Monorepo skeleton, Apache-2.0 `LICENSE`, CI, `CONTRIBUTING.md` with the DCO, `DECISIONS.md` | [#1](https://github.com/trommelci/trommel/pull/1) | Met: CI green |
| 1–2 | Corpus collector (`tools/corpus`), the [trommelci/trommel-corpus](https://github.com/trommelci/trommel-corpus) data repo, [bench/CORPUS.md](bench/CORPUS.md) | [#2](https://github.com/trommelci/trommel/pull/2) | Met: the first manifest was published on 2026-11-11 (§5.3) |
| 2–3 | `core/git`: streaming `ls-tree -z` parser, object format, Merkle descent, naive diff, P10 | [#3](https://github.com/trommelci/trommel/pull/3) | Met: P10 passes on 10,000 random trees |
| 3–4 | `core/lex/ts`: state-machine import lexer, 19 golden fixtures, MB/s benchmark | [#4](https://github.com/trommelci/trommel/pull/4) | Met |
| 5 | `core/graph`: interning, CSR, reverse BFS, why-paths, P1 and P3 | [#5](https://github.com/trommelci/trommel/pull/5) | Met |
| 6–7 | `core/resolve`: resolver with recorded probes, JSONC, YAML subset, globs | [#6](https://github.com/trommelci/trommel/pull/6) | Met: 5 fixture repos pass |
| 8 | `core/lockfile/npm`: `p:` nodes, lookup, diff; other formats reported as L3 | [#7](https://github.com/trommelci/trommel/pull/7) | Met |
| 9 | CLI v0: `trommel graph`, `trommel diff`, `trommel plan --static --shadow --map` | [#11](https://github.com/trommelci/trommel/pull/11) | Met: runs on this repository and on honojs/hono (§6) |
| 10 | Walking skeleton in CI on this repo: `.github/workflows/trommel.yml` | [#13](https://github.com/trommelci/trommel/pull/13) | Met: run-all fallback on #13, map cached from `main`, shadow summary with why-paths on [#14](https://github.com/trommelci/trommel/pull/14) (§7, DECISIONS 25) |

**Health at hand-off.**
- **Tests:** 239 in 18 files, all passing on Windows 11 with Node 26.4.
- **CI:** green on `main` (`32306c3`): static checks; Ubuntu on Node 22, 24 and 26; Windows on Node 22. The DCO job runs on pull requests only.
- **Static checks:** lint, typecheck and the zero-dependency check are clean.
- **Day 9 update (2026-11-12, branch `m1/d09-cli`):** `trommel graph`, `trommel diff` and `trommel plan --mode shadow --static --map` run from source with `node packages/cli/src/main.ts`. 395 tests pass in 28 files, with main merged in after #10. See §6 and DECISIONS 23–24.
- **Day 10 update (2026-11-13, branch `m1/d10-skeleton`):**
  - [#12](https://github.com/trommelci/trommel/pull/12) raised Vitest's `testTimeout` to 20 s. The Windows job on `main` had timed out on a git-heavy corpus test after #11 merged.
  - `.github/workflows/trommel.yml` runs plan → shards → `trommel-gate` on every PR in shadow mode, and builds the map on pushes to `main`.
  - 416 tests pass in 29 files. See §7 and DECISIONS 25.
- **Environment out of the map (2026-11-14, [#16](https://github.com/trommelci/trommel/pull/16), merged):**
  - The map and the static plan hold nothing about any machine. The engine id is `trommel-static-2`, and `packages/core/test/graph/golden.test.ts` pins a fixture map's SHA-256 on every CI OS.
  - 449 tests pass in 31 files. See §1.1 and DECISIONS 28.
  - **Expect one run-all plan** wherever a cached `trommel-static-1` map meets the new planner, this change's own PR included. The summary gives the engine mismatch as the cause.
- **Selector backstops (2026-11-14, [#17](https://github.com/trommelci/trommel/pull/17), merged):**
  - An unmapped input (a changed file that is not a node, or a changed node that no test reaches) makes every node of its owning package changed, so the escalation follows the graph across packages. The owning package is the deepest workspace member, else the root. Every `u:` node seeds the plan, and `parseMap` checks causes and nodes both ways.
  - `trommel.config.json` adds `inputs.ignore` for benchmarks, the CI guards' entry points and the lint config. So #17's own plan ran all 31 test files once, as expected: the config changed (L3), in run [43560947907](https://github.com/trommelci/trommel/actions/runs/43560947907). The merge's push run [43561166703](https://github.com/trommelci/trommel/actions/runs/43561166703) cached `trommel-map-ab408f9…` (1,466 nodes, 2,790 edges).
  - 473 tests pass in 31 files. See §1.1 and DECISIONS 29.
- **Renamed Trommel (2026-11-14, DECISIONS 30):**
  - Every identifier changed with the name: the `trommel` command, `@trommel/*` packages, `trommel.config.json`, `.trommel/map`, `TROMMEL_*` variables, `trommel.yml` with its `trommel-gate` job, and the engine id `trommel-static-2`. The golden hash moved with the engine id and nothing else. DECISIONS 30 maps every old name to the new one.
  - The repositories move to the `trommelci` organisation as `trommelci/trommel` and `trommelci/trommel-corpus`. Ojas renames and transfers both, and then the two rename PRs merge. The corpus repository calls this repository's reusable workflow by its new path.
  - **Expect one run-all plan** on each branch until a push to `main` caches a `trommel-map-*` map. Maps cached under the old key are not restored.
- **Resolution hubs (2026-11-14, branch `m1/resolution-hubs`, DECISIONS 32):**
  - Probes shared by every importer of one path (`r:`) or one directory's config chain (`c:`) are one hub node each, whose hash covers which candidates exist. An absent candidate is no node at all. A plan recomputes the hubs at the head when a listing changed.
  - At 10,000 files the map goes from 106,388 nodes, 683,501 edges and 26.7 MB to 20,107, 145,041 and 7.1 MB. On this repository's last 70 commits the selections are identical to `main`'s.
  - The review's finding L3 is fixed with it: the package-root lookup is now recorded evidence.
  - The engine is `trommel-static-3`, so **expect one run-all plan** wherever a cached `trommel-static-2` map meets the new planner, this change's own PR included.
  - 500 tests pass in 31 files.
- **The SMAP v0 codec (2026-11-15, DECISIONS 33):**
  - `packages/core/src/smap/` reads and writes the binary container of ADR-0009: the snapshot layer and the static layer. [docs/smap-format.md](docs/smap-format.md) specifies the bytes.
  - It is a serialization of the map the builder already gives. A map decodes to the same canonical JSON, and a file that decodes re-encodes to the same bytes.
  - It landed with no caller, so on its own it changed no plan. The engine stays `trommel-static-3`.
  - ADR-0009 gained two corrections in place: hubs store a hash, and an unpaired surrogate in a key is three bytes.
  - 717 tests pass in 36 files.
- **The cut-over to SMAP (2026-11-15, DECISIONS 34):**
  - `trommel graph --out` writes `.trommel/map/map.smap`, and `trommel plan --map` reads it and takes the decoded graph. Without `--out`, `trommel graph` still prints the same map as canonical JSON. `trommel.yml` builds and caches the SMAP file.
  - The JSON reader `parseMap` is gone. A directory that holds only a `map.json` has no map.
  - On the last 70 commits of this repository the tests that would run, their why-paths and the escalations are identical to those of the CLI on `main`: 640 of 1,973 possible test-file runs.
  - At 10,000 files the map is 1.11 MB where the JSON was 7.07 MB, and a plan for an edit takes 0.09 s where it took 0.18 s.
  - **Expect one run-all plan** on each branch until a push to `main` caches a SMAP map. The summary gives the cause: no map at `.trommel/map/map.smap`.
  - 712 tests pass in 36 files: the 14 tests of the JSON reader went with it.
- **pnpm and yarn lockfile readers (2026-11-15, branch `m1/lockfile-readers`, DECISIONS 36):**
  - `packages/core/src/lockfile/` reads pnpm 9.0, yarn Berry 8 and 10, and classic yarn into one resolved model, with a strict YAML subset of its own. Each reader gives a model or an `unparseable`, and none throws: a fuzz test checks 2,000 mutations per reader.
  - **It landed with no caller,** so on its own it changed no plan. The engine stayed `trommel-static-3` and both golden hashes were as they were.
  - The five real samples read with no refusal: hono 1,075 entries, zod 1,276 (5 unresolved), prettier 1,027 (1), es-toolkit 1,647 and excalidraw 1,331, each in under 16 ms. See [bench/README.md](bench/README.md).
  - 890 tests pass in 42 files.
- **The lockfile cut-over (2026-11-16, branch `m1/lockfile-cutover`, DECISIONS 37):**
  - The builder, the planner and `trommel diff` read every lockfile through one `Lockfile` interface. A pnpm or yarn bump now selects the tests that reach the changed packages, where any change to those lockfiles used to run everything (L3). npm's nodes and edges are unchanged.
  - The engine is `trommel-static-4`, and both golden hashes moved with the engine id alone. SMAP's `META` has lockfile kinds 3 to 5 for pnpm, yarn Berry and classic yarn.
  - A soundness property plans 2,800 generated installs in four layouts against an oracle that walks the install as Node does. Its only tolerated misses were the two hoisting cases of §11, under rulings R9 to R11. Since DECISIONS 45 it tolerates none; R9 and R11 are superseded, and Ojas confirmed R10 (DECISIONS 60).
  - On the last 70 commits of this repository the tests that would run, their why-paths and the escalations are identical to those of the CLI on `main`: 728 of 2,337 possible test-file runs.
  - **Not done:** the corpus check of the design's §9.4, which needs Ojas's approval to clone `honojs/hono` and `excalidraw/excalidraw` (§10).
  - **Expect one run-all plan** on each branch until a push to `main` caches a `trommel-static-4` map. The summary gives the engine mismatch as the cause.
  - 937 tests pass in 44 files.
- **`trommel explain` (2026-11-19, branch `m1/explain`, DECISIONS 38):**
  - `trommel explain <test>` says what the static plan decides for one test file, and why: every changed or uncertain node it reaches, each with a shortest path; the reason a forced test runs; or how many nodes a would-skip depends on. `--to <file|node>` gives the test's path to one node, or says the map has none, and `--json` prints the explanation as canonical JSON. Without `--map` it reads `.trommel/map` at the repository root, from any directory.
  - It loads the head and the map with `plan`'s own code, calls `selectStatic` and takes the verdict from the plan, so the two cannot disagree. The paths come from `forwardTree`, a forward search from the test, and the seed the plan names keeps the plan's own path.
  - Nothing the planner reads changed: the engine stays `trommel-static-4`, no golden hash moved, and no run-all plan is expected.
  - 1,001 tests pass in 46 files.
- **The lockfile corpus check (2026-11-20, branch `m1/lockfile-corpus-check`, DECISIONS 40):**
  - With Ojas's approval, six corpus repositories are cloned at `~/Projects/trommel-clones` (§12): honojs/hono, excalidraw/excalidraw, vuejs/core, toss/es-toolkit, prettier/prettier and typescript-eslint/typescript-eslint. They are also the proposed golden-graph repositories (§8).
  - `bench/lockfile-corpus.ts` reads every root lockfile of a year of first-parent history and plans every lockfile-only commit, and every dependency commit (lockfiles and `package.json` files only), as CI would. On the six, before the fixes below: 888 of 979 lockfile versions read, and all 548 plans ran every test.
  - **Two fixes it led to:**
    - A root lockfile is no longer an unreached input when a script names a directory above it with `new URL(…, import.meta.url)` (DECISIONS 26): the p: nodes carry what the install reads. vuejs/core's `rollup.config.js`, typescript-eslint's `eslint.config.mjs` and six of prettier's scripts name the root.
    - Yarn Berry lockfiles of `__metadata` versions 6 and 9 are read: 49 versions of typescript-eslint's, before its move to pnpm, and 22 of prettier's.
  - **After them:** 959 of 979 versions read; only hono's 20 bun lockfiles, before its move to pnpm on 2026-09-24, are refused, by design. 8 of the 548 plans are L3, all on hono's bun lockfile, and 546 still run every test. 520 escalate the root because a bumped package that no test reaches is an unmapped input (DECISIONS 29), which nearly every real bump contains. This is the open decision of §10 item 18.
  - Where a change reached tests through a package, the why-paths name the changed package every time.
  - On the last 70 commits of this repository the plans are identical to those of the CLI on `main`: 555 of 2,821 possible test-file runs. The engine stays `trommel-static-4`, and no golden hash moved.
  - 1,016 tests pass in 46 files.
- **Golden graphs, the tooling (2026-12-05, branch `m1/golden-graphs`, DECISIONS 43):**
  - The golden-graph plan's Task 1 merged first, as [#31](https://github.com/trommelci/trommel/pull/31): calls through a `createRequire` result give records (DECISIONS 41), and `new URL(<computed>, import.meta.url)` is a non-literal record (DECISIONS 42). The engine stays `trommel-static-4`.
  - `tools/golden` pins the six clones at their HEADs of 2026-11-20, adds a golden config to each, and commits a summary of each map. Its oracle, TypeScript 6.0.3's parser and resolver over git objects, checks every import against the lexer and the map.
  - `node tools/golden/src/main.ts check` exits 0 on all six, with one `open` entry: prettier's `scripts/release/run.js`, which Trommel resolves to the repository's own `package.json` while Node loads the installed copy (M6, probe 6). M1 cannot close while it remains. DECISIONS 46 closed it.
  - Not built then: the golden CI workflow (plan Task 12, since built as #38) and T6 on the six (plan Task 13, measured on 2026-12-11, DECISIONS 58). See §8.
- **Golden graphs, the six first-pass reviews (written 2026-11-24 to 2026-12-05, branch `m1/golden-reviews`):**
  - Each repository has a `tools/golden/repos/<owner>__<name>/REVIEW.md` (spec §10, plan Task 11), written by the builder. In each, all 100 sampled edges are right.
  - They found 16 `open` findings, and a correction on 2026-12-06 added a 17th, excalidraw 4. §8's list of fixes M1 waits for names each of them once, and §11 lists the by-design would-skips. No code, config, summary or `accepted.json` changed.
  - Ojas signed them off by merging them, as [#33](https://github.com/trommelci/trommel/pull/33), on 2026-12-05.
  - No engine change: no golden hash moved, and no run-all plan is expected.
  - 1,258 tests pass in 60 files.
- **Golden CI workflow and tooling hardening (2026-12-07, [#38](https://github.com/trommelci/trommel/pull/38), [#40](https://github.com/trommelci/trommel/pull/40)):**
  - `.github/workflows/golden.yml` runs `fetch` and `check` across the six golden clones on Ubuntu (Node 26) and Windows (Node 22) for pull requests, pushes to `main` and merge groups.
  - `tools/golden` drops caller `GIT_` variables and pins encoding in `commit-tree`, `causeClass` groups reasons cleanly, and the 25 deferred minor notes live in [`docs/superpowers/plans/2026-11-21-golden-graphs-deferred.md`](docs/superpowers/plans/2026-11-21-golden-graphs-deferred.md).
- **Seven lexer, resolver and glob fixes (2026-12-08, branch `agy/lex-resolve-fixes`, DECISIONS 51–57):**
  - Integrated seven fixes closing two §8 items (`require` used as a value, item 6; collision-free `g:glob:<digest>` keys, item 4) alongside five 2026-12-06 triage fixes: lexer `<T>`/`?.`/ASI/`require.resolve`/mock calls and `caseSensitive: false` globs (51); `require` value uses (52); postfix `!` / `}` / ASI regex state and `ambiguous-slash` (53); workspace root mocks, object `browser`, `${configDir}`, and multi-package `imports` (54); in-repo file symlink following, unfollowable symlink uncertainty, and root `index` probing (55); `import.meta.glob` dialect normalization (`base: '/…'`, nested/wildcard braces, `[!…]`, 56); and `globKey(patterns)` (57).
  - The engine is `trommel-static-5` (DECISIONS 57); both fixture golden hashes and all six `tools/golden` summaries are updated and verified, and the 70-commit planner replay stays identical at `541 / 4,037`.
  - **Expect one run-all plan** wherever a cached `trommel-static-4` map meets the new planner.
  - 1,349 tests pass across 61 files on Windows (`1,348 passed, 1 skipped` off Windows; `1,336` in 60 files when excluding `tools/corpus/test/publish.test.ts` on hosts with `safe.bareRepository=explicit`).
- **Six §8 fixes, combined (2026-12-11, branch `fix/handoff8-combined`, DECISIONS 45–50; the JSX automatic runtime, DECISIONS 44, merged first as #43):**
  - Phantom dependencies (45): each lockfile has one node that every entry depends on, so any change to the resolved lockfile reruns every test that reaches a package. A bare import of a workspace or root name also gets the edge of the lockfile's lookup (46), so a nearer installed copy can no longer change unseen; the root claim stays a superset.
  - Nested project lockfiles (47): below a directory that holds a lockfile and is neither the root nor a workspace member, a bare import makes its file uncertain, and so does a root-lockfile package that an import the engine adds or follows links (the JSX runtime's, a stylesheet's, an alias's).
  - A file that an import loads and the engine does not lex (48) is followed (a stylesheet), a dependency by its bytes (data), or uncertain with a `u:` node of its own. Runner aliases (49) come from `trommel.config.json`'s `aliases`. `file:`, `link:` and `portal:` dependencies (50) are followed to their directory.
  - **The engine is `trommel-static-6`,** one bump for entries 45 and 46; both fixture pins moved. **Expect one run-all plan** per cache until a push to `main` caches a `trommel-static-6` map.
  - `tools/golden`: `update` then `check` exit 0 on all six, with no disagreement and no `open` entry. Against `main`, uncertain files grew in excalidraw (20 → 21), prettier (647 → 661), es-toolkit (19 → 34) and vuejs/core (45 → 50); no count of tests that reach an uncertain file moved.
  - The 70-commit replay up to `3703641` is identical to `main`'s CLI: 678 of 4,256 test-file runs. 1,507 tests pass in 63 files.
- **T6 on the six golden-graph repositories (2026-12-11, DECISIONS 58; design `docs/superpowers/specs/2026-12-11-t6-golden-graphs-design.md`, plan `docs/superpowers/plans/2026-12-11-t6-golden-graphs.md`):**
  - `bench/golden-graph.ts` times three fresh `trommel` processes per run in each golden tree's cache: `graph` of the golden commit (cold), `graph` one edit later (incremental), and `plan` from the golden map to the edit. It reads `.trommel/golden` only and never fetches.
  - `bench/TARGETS.md` has its first amendment, committed before any number: "incremental" is a full rebuild while extraction is not cached.
  - **T6 is met.** Medians of 5: prettier (9,806 files) 1,397 ms cold, 1,395 ms incremental and 500 ms to plan. The other five build in 0.55 to 1.02 s. See [bench/README.md](bench/README.md).
  - The edited file is reached by every test in all six, through the global inputs, so each plan selects every test: its worst case.
  - `tools/golden/src/t6.ts` picks the file and makes the edit commit, with 19 tests. 1,526 tests pass in 64 files. No engine change, so no golden summary moved.
- **Ojas's rulings on DECISIONS 45 to 50 (2026-12-11, DECISIONS 59):**
  - Entry 47 is confirmed as built. Its alternative, which keeps the file's edge to the nested project's lockfiles and drops the uncertainty, is left to M4's precision work.
  - Three gaps are suspended to M2, because a runner's or a tool's config decides what loads (§10 item 19). They are entry 45's third-party package that requires an undeclared workspace name, entry 48's Sass and Less load paths, and entry 49's undeclared aliases.
  - Then, in DECISIONS 60: entries 46 and 50 are confirmed as built, and so is ruling R10; rulings R9 and R11 are superseded by DECISIONS 45, which left the lockfile soundness property no miss to tolerate. That property can no longer catch a lookup that points a file at the wrong package (§11).
  - Last, in DECISIONS 61: the designs of entries 45, 48 and 49 are confirmed as built, each with the alternatives weighed. No ruling on entries 45 to 50 is left.

- **M1's final sign-off (2026-12-12, [#49](https://github.com/trommelci/trommel/pull/49), merged, DECISIONS 62):**
  - Each `tools/golden/repos/<owner>__<name>/REVIEW.md` is a final pass in `tools/golden/REVIEW-TEMPLATE.md`'s layout, from the `trommel-static-6` summary and the source at the pin. Each finding has its final status: 26 of the 33 are fixed, each with its commit, and 7 are by design (spec §2). Each review names the limits that still apply, the three gaps of §10 item 19 among them, and its precision costs for M4. All 100 sampled edges are right in each.
  - No finding can skip a test outside what spec §2 calls by design. The final pass found one more by-design case, vuejs/core's Finding 6.
  - [The deferred notes](docs/superpowers/plans/2026-11-21-golden-graphs-deferred.md) are settled: five fixed (four in `09b3ee8`, one already in `29bf929`), four deferred to M4, and the rest decided with a reason each. The [golden-graphs plan](docs/superpowers/plans/2026-11-21-golden-graphs.md) is closed.
  - No engine change: no golden summary or fixture pin moved, and `check` exits 0 on all six. 1,528 tests pass in 64 files.

- **M2 plan 1, the record contract and core (2026-12-17, [#51](https://github.com/trommelci/trommel/pull/51), merged; DECISIONS 63 and 64):**
  - `packages/core/src/record/` turns synthetic recorder evidence into `trommel-records-1` files: `buildRecords` (scopes, observation, resolution judgement, clearing, closure), `mergeRecords`, and the file's reader and writer. `trommel record merge <file…> --out <file>` merges shard files, and `trommel record -- <command>` came with the recorder (plan 2). No Vitest is involved in this part.
  - The static builder gained `analyzeStatic` (the map plus each uncertainty cause's kind) and `PairResolver` (the map's resolution of one observed pair). No engine change: `ENGINE` is still `trommel-static-6`, and no golden hash moved.
  - 1,821 tests pass in 76 files.

- **M2 plan 2, the recorder (2026-12-27, [#54](https://github.com/trommelci/trommel/pull/54), merged; DECISIONS 66, with amendments to 64):**
  - `packages/vitest/` is the recorder: a Vitest coverage provider, and a preload that hooks every process from its first line. `trommel record -- <command>` runs a Vitest command with both, reads what they saw and writes a `trommel-records-1` file and a report. It is built for Vitest 3 to 5 and tested on 3.0.6, 4.1.11 and 5.1.0.
  - Trommel's own suite is recorded ([bench/README.md](bench/README.md)): 91 records, 71 with no flag. The other 20 start a child process. Vitest's own dependency store names 2,192 dependencies, and no record lacks one.
  - No engine change: `ENGINE` is still `trommel-static-6`. Nothing selects by records yet; that is M3.
  - 2,158 tests pass in 91 files.

- **Two precision fixes from planning other projects (2026-12-30, [#61](https://github.com/trommelci/trommel/pull/61), merged; DECISIONS 67):**
  - A project can name its own runner configs in `configs`, so another project's unresolvable config no longer runs its tests. An unreached glob escalates the files that entered or left it, not the root.
  - On 16 recent commits each, Lexical would run 66% of its test-file runs and Mermaid 35%. Before, every plan ran everything. Both need a `trommel.config.json` with `configs`.
  - Two other causes found then are open: a tsconfig that `extends` a package is uncertain, which holds most tests of Vercel Workflow, Prisma ORM and Formbricks, and a `pnpm-lock.yaml` with a `|-` block scalar does not parse (Formbricks).
  - No engine change: no golden hash moved, and the 70-commit replay is identical to `main`'s CLI. 2,181 tests pass and 7 are skipped, in 91 files.

- **M2 plan 3, the open-source runs, the gaps and T7 (2026-12-30, [#62](https://github.com/trommelci/trommel/pull/62), merged; DECISIONS 68 and 69, with notes on 64 and 66):**
  - The suites of vuejs/core, hono and excalidraw are recorded in WSL, beside Trommel's own on Windows and Linux ([bench/README.md](bench/README.md)). Unflagged: 184 of 184 records, 139 of 146, 154 of 154, and 73 of 96 on Trommel. Every test had the outcome of its plain run.
  - `bench/record-closure-check.ts` runs each unflagged record's test with every file overwritten that the record lacks. All 550 of them hold.
  - The three gaps of §10 item 19 are closed for records. What could miss a dependency was found and fixed on the way (DECISIONS 68 items 2 and 7): what chose a file that a package loads by name, a `require` or an `import()` that finds nothing, an `import()` of a file that Node cannot load, a `main` that names no file, and a project's own `resolve.extensions`.
  - **T7 is missed on three of the four suites** (DECISIONS 69): a recorded run takes 4.6% longer on Trommel, 39.6% on excalidraw, 54.5% on vuejs/core and 65.2% on hono, where the target is 25%. On hono three quarters of the cost is there before anything is recorded, and about half of that comes from each worker loading the recorder as TypeScript: as plain JavaScript it adds 40.1%. The published bundle (DECISIONS 3) has to hold it as JavaScript. Binary coverage stays the default.
  - No engine change: `ENGINE` is still `trommel-static-6`, and no golden hash moved.
  - With DECISIONS 67 merged in, 2,306 tests pass in 96 files on Windows, and 2,298 in WSL on Node 24. The recorder's tests also pass there on Vitest 3.0.6 and 4.1.11.

**First three things to do (next session):**
1. Plan M3 (roadmap §1), the first milestone that skips a test: selection by records, `trommel run` with discovery reconciliation, and the environment and tree check in the job that runs the test. What M2 hands over:
   - **When a record can support a skip:** it has no flag and no `u:` node, and every hash in it is the same at the head (ADR-0005, DECISIONS 68).
   - **How often that is so today:** 132 of hono's 146 records, 3 of excalidraw's 154 and none of vuejs/core's 184. An uncertain file that a test never ran is what holds most of them back (DECISIONS 68 item 6). M4 has that work, but M3 saves nothing on such a repository without it.
   - **How to record a suite** outside this repository: [bench/RECORDING.md](bench/RECORDING.md). The set-up is still in WSL (§12).

   §10 item 8, whether v1 supports a test matrix or one environment cell, stays open: a record names its environment either way (design §4.2).
2. Keep what M1 and M2 left open where it is named: the precision costs for M4 (DECISIONS 68 item 6, and each review's "Precision costs for M4", items 1, 2, 4 and 5 of the deferred notes, and DECISIONS 59's alternative to entry 47).
3. Check that the daily collector runs still succeed (§5.3) and take the open decisions in §10 to Ojas. Every PR shows Trommel's shadow summary: read it, and record any would-skip that should have run (`trommel explain <test> --to <file>`).

### 1.1 The foundation review (2026-11-13)

**What happened.** Before M2 writes its first record, the whole design and the merged code were reviewed. The report is [docs/research/2026-11-foundation-review.md](docs/research/2026-11-foundation-review.md), and [DECISIONS.md](DECISIONS.md) entry 27 is its summary.
- **Verdict:** the foundation is sound enough to build M2 on, if seven contracts are corrected before records exist.
- **Ojas approved seven ADR corrections,** and they are merged: ADR-0003, 0004, 0005, 0009, 0012, 0014 and 0021. [docs/architecture.md](docs/architecture.md) and [docs/threat-model.md](docs/threat-model.md) are updated to match, and [docs/roadmap.md](docs/roadmap.md) §6 lists the work each milestone gained.
- **No code changed.** Every plan is still shadow-only and every would-skip unproven, so nothing below is a live fault.

**What the corrected ADRs now require**, in one line each:

| ADR | Now requires |
|---|---|
| 0003 | The static graph is a function of the tree, the config and the engine only: no environment nodes. Shared probes sit behind hub nodes (`r:`, `c:`) |
| 0004 | The runner decides what a test file is. `trommel run` also runs every file the runner discovers that the plan does not mention |
| 0005 | A record stores its own closure, environment, versions, flags and time. A skip needs every recorded hash to match at the head, and the environment to match in the job that runs the test. Uncertain files and unmapped inputs override any record |
| 0009 | SMAP is a container with a snapshot layer, a static layer and, from M3, a record layer. Provenance is one byte per edge |
| 0012 | Only runs of reviewed code (default-branch pushes and schedules, `merge_group`) change shared state. A pull-request run is evidence for its own pull request only |
| 0014 | No single pull request can quarantine a test |
| 0021 | Lite mode's trust model is written down. Keys carry the format and the environment cell; only the map job may write the cache |

**Where the code lags, and the order to fix it in.** The first four are M1 work and come before SMAP v0, because each changes what a map contains.

1. ~~**Selector backstops** (`core/select/plan.ts`).~~ Done on 2026-11-14 (DECISIONS 29). An unmapped input makes every node of its owning package changed, and a changed node that no test reaches is one. The owning package is the deepest workspace member, not the nearest `package.json`, which closed a hole: a fixture repository with its own `package.json` had been a package with no tests. `inputs.ignore` covers both kinds, and the summary lists what it exempted. On this repository's last 70 commits the rule fired on 3, each within one package.
2. ~~**Environment out of the map** (`core/graph/static.ts`).~~ Done on 2026-11-14 (DECISIONS 28). The `e:` nodes are gone from the map and from static selection, the engine id is `trommel-static-2`, and `golden.test.ts` pins a fixture map's SHA-256 on every CI OS. When a later item changes that hash, it must also say whether the engine id changes.
3. ~~**Resolution hubs** (`core/resolve`, `core/graph/static.ts`).~~ Done on 2026-11-14 (DECISIONS 32). `r:<path>` and `c:<dir>` hubs hold the probes every importer shares, so nodes fall 81% and edges 79% at 10,000 files, and selections on this repository's last 70 commits are unchanged. The review's finding L3 is fixed with it. The engine is `trommel-static-3`, and the golden hash moved with it.
4. ~~**SMAP v0:** the container, the snapshot layer and the static layer only.~~ Done on 2026-11-15 (DECISIONS 33 and 34). The record layer is a new section in M3.
   - The codec (DECISIONS 33): `encodeSmap` and `decodeSmap` in `packages/core/src/smap/`, the specification in [docs/smap-format.md](docs/smap-format.md), three golden vectors and a fuzzer. Hub nodes are ordinary nodes to it: a key and a stored hash.
   - The cut-over (DECISIONS 34): `trommel graph --out` writes SMAP, `trommel plan --map` reads `map.smap` and takes the decoded graph, `trommel.yml` and `bench/static-graph.ts` follow, and `parseMap` is gone. The last 70 commits select the same tests as with the CLI on `main`.
5. ~~**M2:** the record schema of ADR-0005, three capture scopes, the runner's reported configuration, and resolution evidence for non-literal imports.~~ Done on 2026-12-30 (DECISIONS 64, 66 and 68).
6. **M3:** `trommel run` with discovery reconciliation and the per-shard environment and tree check; base-free proofs; the Lite-mode key layout, `cache-mode` and origin check.

**Findings that were only recommendations then** (review §2, DECISIONS 27). Each needs Ojas's decision or a small fix, unless it is struck:
- ~~four dependencies the static extractor drops without flagging them (M6).~~ Ojas decided on 2026-11-21 that M1 fixes all four, whether or not the golden-graph repositories exercise them (DECISIONS 43, golden-graphs spec §8.1). All are fixed: `createRequire` (DECISIONS 41), a shadowed workspace package (46), file kinds that are not lexed (48) and `file:` links (50);
- K1's wording, and the logs the collector does not keep (M7);
- `generated` rules, which decide the savings on most of the corpus (M8);
- four low-severity items (L4–L7). L1, the `u:` seeds, is fixed (DECISIONS 29), and so are L2, glob keys that collide (DECISIONS 57), and L3, the unrecorded package-root lookup (DECISIONS 32).

**One number to distrust.** The review measured `main` at `b5d5a54`. Day 10 and the fix of DECISIONS 26 merged after it, so its counts for this repository (1,461 nodes, 2,777 edges, 28 tests) are a day old. Its line citations were refreshed to `main` at `6206cec`.

## 2. Ground rules that carry over

They come from the kickoff brief and [CONTRIBUTING.md](CONTRIBUTING.md).

- **Ask Ojas first** before:
  - the first push of a session;
  - creating a repo or org;
  - adding a secret;
  - downloading anything, including `git clone` of corpus repos and `npm install` of a new package;
  - merging to `main`.

  Never force-push, and never rewrite `main`. It was rewritten once, on 2026-12-18 ([DECISIONS 65](DECISIONS.md)). A branch cut before then is rebased with `git rebase --onto origin/main 235ecaf <branch>` before it is merged.
- **Branches.**
  - One short-lived branch and PR per piece of work, named for it, like `m2/open-source-runs`.
  - If a merge is pending, the next branch builds on the unmerged one.
  - Merge in order with merge commits, not squash, so the small signed-off commits survive.
  - Retarget the next PR to `main` before merging it.
- **Commits.**
  - Small, conventional (`feat`, `fix`, `test`, `docs`, `chore`, `ci`), signed off with `git commit -s`; CI checks every PR commit.
  - Commits carry no `Co-Authored-By:` trailer, and pull request descriptions no generated-by line.
- **Decisions already made aren't reopened.** If you think one is wrong, write the evidence and propose a new ADR. ADRs were corrected in place until 2026-11-16; since then, a changed decision is a new ADR. Non-obvious implementation calls go in `DECISIONS.md` as context, decision and evidence.
- **Engineering rules.**
  - Write tests first for core algorithms. Property tests are seeded: `TROMMEL_FC_SEED` overrides the default `20261116`.
  - After writing a test file, mutate the code by hand to prove the tests can fail. Every module so far was checked this way.
  - **Same input, same bytes out:** canonical JSON, explicit tie-breaks, no timestamps or randomness in outputs.
  - **Uncertainty means run:** nothing unresolvable is ever dropped. It becomes `specifier: null`, `unresolved`, a diagnostic or `uncertain`.
  - Paths are POSIX, repo-relative and case-sensitive. File hashes come from git (blob ids), never from working-tree bytes.
  - Zero runtime dependencies in `packages/{core,cli,vitest,jest}`. `npm run check:deps` enforces this.
  - Timing lives in `bench/`, separate from tests. Record numbers under `bench/results/` and [bench/README.md](bench/README.md).
- **Out of scope until its milestone** ([roadmap §1](docs/roadmap.md)): proofs and `trommel verify` (M3), the server, Postgres and the queue (M5), the GitHub App (M6), the flake ledger and budget mode (M7), pytest (M8) and the UI (M9). tree-sitter waits until after launch, and anything LLM stays out.

## 3. Setting up and verifying

Development needs Node 22.18 or later. Repository scripts run TypeScript directly through Node's type stripping, and CI also tests Node 22, 24 and 26.

```bash
npm ci
```

```bash
npm test
```

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm run check:deps
```

Expect `2306 passed` and `8 skipped` in 96 files from `npm test` on Windows, in about three minutes (on hosts with global git `safe.bareRepository=explicit`, `tools/corpus/test/publish.test.ts` fails 8 bare-repo checks; `--exclude` leaves it out), and no output from lint or typecheck. The skipped tests need a package that only another Vitest version installs, or another platform. To run the recorder's tests against another Vitest, set `TROMMEL_VITEST_BIN` to its `vitest.mjs` (§12) and run `npx vitest run packages/vitest/test packages/cli/test/record.test.ts packages/cli/test/record-command.test.ts`. To reproduce the recorded benchmarks (§9), run `node bench/ls-tree.ts`, `node bench/lex.ts`, `node bench/graph.ts` and `node bench/static-graph.ts`.

To check the golden graphs (§8, DECISIONS 43) from the clones of §12, with no network:

```bash
node tools/golden/src/main.ts fetch --from ~/Projects/trommel-clones
```

```bash
node tools/golden/src/main.ts check
```

Expect exit 0 from both, and no `open` entry: DECISIONS 46 closed prettier's. `update` rewrites the summaries; run it only when the graph or its diagnostics change ([CONTRIBUTING.md](CONTRIBUTING.md); `.github/workflows/golden.yml` also runs `fetch` and `check` in CI).

To try the CLI on this repository:

```bash
node packages/cli/src/main.ts graph --out .trommel/map/map.smap
```

```bash
node packages/cli/src/main.ts plan --mode shadow --static --map .trommel/map
```

```bash
node packages/cli/src/main.ts explain packages/cli/test/report.test.ts --to packages/cli/src/report.ts
```

## 4. Repository map

| Path | What it is | Public entry points | Tests |
|---|---|---|---|
| `packages/core/src/canonical-json.ts` | Canonical JSON: sorted keys (UTF-16 order), `-0`→`0`; throws on NaN, `undefined` array elements, cycles and non-plain objects | `canonicalJson`, `canonicalJsonPretty` | `test/canonical-json.test.ts` (21) |
| `packages/core/src/git/ls-tree.ts` | Streaming parser for `git ls-tree -z`, SHA-1 and SHA-256. Non-UTF-8 paths are flagged `undecodable`, never dropped | `LsTreeParser`, `parseLsTree` | `test/git/ls-tree.test.ts` (12) |
| `packages/core/src/git/diff.ts` | `TreeIndex`; Merkle descent `merkleDiff`; oracle `naiveDiff`. Files added, deleted or modified (mode changes count), plus changed directory listings | `TreeIndex.build`, `merkleDiff`, `naiveDiff` | `test/git/diff.test.ts` (10, includes P10) |
| `packages/core/src/git/git.ts` | Runs git: `lsTree` (`ls-tree -r -t -z --full-tree`) and `readObjectFormat` | `lsTree(cwd, rev)`, `readObjectFormat(cwd)` | `test/git/git.test.ts` (9, differential against `git diff-tree`) |
| `packages/core/src/lex/ts.ts` | Import lexer for `.ts`, `.tsx` and JS: 12 record kinds, `typeOnly` and `inlineTypeOnly`, non-literal specifiers as `null`, `<T>`/`?.`/ASI/`vitest`/`require.resolve` call forms, `require` as a value, `import.meta.glob` `caseSensitive: false`, `createRequire` under any name, computed `new URL(…, import.meta.url)`, postfix `!` / `}` / ASI regex state, diagnostics (`ambiguous-slash`, etc.) that mark a file uncertain | `lexImports(source, dialect)`, `lexImportsFromBytes`, `dialectOf(path)` | `test/lex/golden.test.ts` (21), `test/lex/lexer.test.ts` (60); fixtures in `test/fixtures/lex/` |
| `packages/core/src/lex/css.ts`, `graph/loaded.ts` | What a loaded file that is not lexed brings (DECISIONS 48): a scanner for the import forms of CSS, Sass, Less, CSS modules and Tailwind and for `url()`; the kinds of a loaded file (stylesheet, data or code) and every candidate a preprocessor may pick | `scanStylesheet`, `styleDialectOf`, `isStylesheet`, `loadedKind`, `stylesheetImports` | `test/lex/css.test.ts`; the builder's cases in `test/graph/static.test.ts` and `test/select/plan.test.ts` |
| `packages/core/src/graph/graph.ts` | CSR graph: nodes numbered in sorted-name order; `STATIC`/`DYNAMIC`/`DECLARED` provenance bits; multi-source reverse BFS; forward reach; a forward tree from one node, with the reverse search's tie-break (DECISIONS 38); why-paths | `GraphBuilder.addNode/addEdge/build`, `reverseReach`, `forwardReach`, `forwardTree`, `whyPath` | `test/graph/graph.test.ts` (P1, P3, forward reach, forward trees, why-paths, determinism) |
| `packages/core/src/resolve/resolver.ts` | Resolution over a `Vfs`, the git view of a snapshot. Probes the union of TypeScript, Vite and Jest candidate orders, and records targets, absent paths, `d:` directories, configs and `g:glob:<digest>` sets (`globKey`). Covers tsconfig `paths`/`baseUrl`/`extends`/`${configDir}`, object `browser` fields, `exports`/`imports` (including multi-package targets), workspaces, `__mocks__` (including root mocks on workspace mocks), symlink following and uncertainty, root `index` probing, and `import.meta.glob` dialect normalization. Evidence that depends on one path or one directory is an `r:` or `c:` hub, worked out once and shared (DECISIONS 32); a `Resolution` lists everything plus its `hubs` and its `direct` part | `Resolver.resolve({from, specifier, kind, patterns?, base?})`, `Resolver.hub(key)`, `Resolver.fileConfigs()`, `Resolver.workspaces()`, `Resolver.ownerDir()` (nearest `package.json`, for resolution), `Resolver.packageOf()` (deepest workspace member, for escalations), `globKey`, `MemoryVfs`, `exportsTargets`, `joinPath`, `dirname` | `test/resolve/resolver.test.ts` (113: fixtures, hubs, `fileConfigs`, `packageOf`, properties); fixtures in `test/fixtures/resolve/` |
| `packages/core/src/resolve/{jsonc,yaml,glob}.ts` | JSONC (tsconfig), the pnpm-workspace YAML subset, globs | `parseJsonc`, `parsePnpmWorkspace`, `globToRegExp`, `escapeGlob` | `test/resolve/formats.test.ts` (34) |
| `packages/core/src/lockfile/npm.ts` | package-lock v2/v3 → `p:npm:<install location>`, with Node-style `locate` and package-to-package dependencies, adapted to the `Lockfile` interface by `npmLockfile` (DECISIONS 37). Lockfile detection at the root: npm, pnpm and yarn are read; bun, npm v1 and more than one lockfile are `unparseable` (L3) | `parseNpmLockfile`, `npmLockfile`, `detectLockfile`, `LOCKFILE_PATHS` | `test/lockfile/npm.test.ts` |
| `packages/core/src/lockfile/{yaml,lockfile,model,pnpm,yarn-berry,yarn-classic}.ts` | The pnpm and yarn readers (DECISIONS 36), which the builder and the planner use (DECISIONS 37). Berry `__metadata` 6, 8, 9 and 10 are read; version 6 writes npm ranges without their protocol (DECISIONS 40). `yaml.ts` is a strict YAML subset; `model.ts` is the resolved model, `lockfileFromModel` (`p:pnpm:` and `p:yarn:` entries, lookups, name nodes `<name>@*`, `p:pnpm:#env`) and `modelProblem`; `lockfile.ts` is the `Lockfile` interface every format offers, and `diffLockfiles` | `parsePnpmLockfile`, `parseYarnBerryLockfile`, `parseYarnClassicLockfile`, `lockfileFromModel`, `parseYamlSubset`, `diffLockfiles` | `test/lockfile/{yaml,model,pnpm,yarn-berry,yarn-classic,fuzz,lockfile}.test.ts` |
| `packages/core/src/index.ts` | The package's public exports. Workspace packages export `./src/*.ts` directly (DECISIONS 3) | — | — |
| `packages/core/src/git/{cat-file,vfs}.ts` | `git cat-file --batch` parser; `GitVfs`, the resolver's `Vfs` over a `TreeIndex` with blobs from git | `readBlobs(cwd, oids)`, `CatFileParser`, `GitVfs.load`, `repoRoot` | `test/git/cat-file.test.ts`, `test/git/vfs.test.ts`, `test/git/git.test.ts` |
| `packages/core/src/graph/{static,map}.ts` | The static graph builder and the map as the planner holds it (`TrommelMap`; on disk it is SMAP, and `trommel graph` prints it as canonical JSON): node keys and hashes, edges, `u:` nodes (DECISIONS 23), `r:` and `c:` hubs (DECISIONS 32). A function of the tree, the config and the engine only (DECISIONS 28). `readLockfile` reads any of the four lockfile kinds, with classic yarn's workspace from the members' `package.json` files; the engine is `trommel-static-6` (DECISIONS 45 and 46) | `buildStaticMap`, `ENGINE`, `hubHash`, `isHub`, `mapGraph`, `mapIndex`, `MapError`, `readLockfile`, `isModule`/`isLexed` | `test/graph/static.test.ts` (137), `test/graph/map.test.ts`, `test/graph/golden.test.ts` (the pinned fixture hash) |
| `packages/core/src/graph/static.ts` (`analyzeStatic`, `PairResolver`) | M2's additions beside the map, which they leave byte for byte as it was: `analyzeStatic` returns the map and, parallel to each `map.uncertain[key]`, the kind of every cause (`CauseKind`, `CLEARABLE` names the three a record can clear; DECISIONS 63); `PairResolver` resolves one observed (importer, specifier) pair with the map's own resolver, aliases and lockfile, and returns its targets, packages, probes and the causes that make it uncertain | `analyzeStatic`, `CLEARABLE`, `PairResolver.resolve` | `test/graph/cause-kinds.test.ts` (`analyzeStatic`), `test/graph/static.test.ts`, `test/graph/pair.test.ts` |
| `packages/core/src/record/` | M2's record core (DECISIONS 64), from plain-data evidence and the snapshot S: `types.ts`, `file.ts` (`trommel-records-1`: `encodeRecords`, `parseRecords`, `RecordsError`), `config.ts` (the `runner-config` digest), `path.ts` and `map-path.ts` (evidence paths to nodes), `evidence.ts` (what the recorder must send), `scope.ts` (test file, worker and run scopes, `EvidenceError`), `observe.ts` (file events and scripts to nodes and flags), `resolution.ts` (pairs agree or differ, causes cleared), `deciders.ts` (what chose a file that a package loads by name, DECISIONS 68), `closure.ts` (the closure and its sources), `build.ts` (`buildRecords`), `merge.ts` (`mergeRecords`). Nothing under `graph/`, `lex/`, `lockfile/`, `resolve/`, `select/` or `smap/` imports it (lint) | `buildRecords`, `mergeRecords`, `encodeRecords`, `parseRecords`, `runnerConfigDigest`, `EvidenceError` | `test/record/*.test.ts` (build 74, closure, config, deciders, file, map-path, merge, observe, path, resolution, scope); `test/record/run.ts` builds a fake run |
| `packages/core/src/smap/{bytes,container,smap}.ts` | SMAP v0 (ADR-0009, [docs/smap-format.md](docs/smap-format.md), DECISIONS 33): varints, strings and front coding; the container with its trailer and layer addresses; the snapshot and static layers to and from `TrommelMap`. `trommel graph --out` writes it, and `trommel plan` reads it (DECISIONS 34). Lockfile kinds 3 to 5 are pnpm, yarn Berry and classic yarn (DECISIONS 37) | `encodeSmap`, `decodeSmap` (map, graph, layer addresses), `SmapEncodeError` | `test/smap/{bytes,container,smap,golden,fuzz}.test.ts` (219); `test/fixtures/smap/golden.smap` |
| `packages/core/src/environment.ts` | Environment components for the M2 recorder: runtime, platform and tracked variables. `record/build.ts` calls `envHash` for the `runner` value; the recorder calls `environment` and `hashEnvironment` in each worker, and `test/record/run.ts` calls them for its fake run. Lint keeps it out of the graph and selection modules (DECISIONS 28) | `environment`, `envHash`, `hashEnvironment`, `DEFAULT_TRACKED` | `test/environment.test.ts` (9) |
| `packages/core/src/select/plan.ts` | Δ(S,H) from a map to a head snapshot, escalations L1/L3, reverse BFS with why-paths (DECISIONS 24). Unmapped inputs seed their owning package (DECISIONS 29), and for an unreached glob they are the files that entered or left it (DECISIONS 67). Hubs are recomputed at H when a listing changed (DECISIONS 32). Every `p:` node is recomputed from the head lockfile, whatever its format, and a change of lockfile kind or path is L3 (DECISIONS 37). The root lockfile is never an unreached input (DECISIONS 40) | `selectStatic`, `runAll` | `test/select/plan.test.ts` (examples plus the 2,000-run soundness property); `test/select/lockfile-soundness.test.ts` (the 2,800-run lockfile property), with its generator and oracle in `test/select/install-tree.ts` |
| `packages/core/src/select/explain.ts` | One test's decision in the static plan, for `trommel explain` (DECISIONS 38). The verdict, a forced test's reason and the plan's path come from the `Selection` alone. A forward tree from the test adds every seed it reaches with a shortest path (the plan's own for the seed the plan names), how many nodes it depends on, and the answer for one `--to` node | `explainTest` | `test/select/explain.test.ts` (12, with a 500-run property against `selectStatic`); the random repositories it shares with `plan.test.ts` are in `test/select/repos.ts` |
| `packages/cli/src/` | `trommel graph`, `diff`, `plan`, `explain`, `record` and `record merge`: `args.ts` (parseArgs, kickoff gap 1), `config.ts` (§5.1 validation, test discovery), `report.ts` (plan JSON, matrix, summary), `explain.ts` (paths from the current directory, the `--to` node, the text of an explanation), `cli.ts` (`headAt` and `planAt` load the head and the map for both `plan` and `explain`), `main.ts`. `bin: trommel` | `node packages/cli/src/main.ts --help` | `test/{args,config,report,explain,cli}.test.ts` (`cli.test.ts` is end to end) |
| `packages/core/src/record/{context,summary}.ts` | `context.ts` builds what `buildRecords` needs from a snapshot; `summary.ts` counts a records file: flags, closure sizes, causes cleared | `recordContext`, `summarizeRecords` | `test/record/{context,summary}.test.ts` |
| `packages/cli/src/record.ts` | `trommel record -- <command>`: sets the recorder's environment, runs the command, reads the evidence, checks it against the working tree, and writes the records and the report. `trommel record merge` joins shards | `node packages/cli/src/main.ts record --help` | `test/record.test.ts`, `test/record-command.test.ts` |
| `packages/vitest/src/` | The Vitest recorder (DECISIONS 66). `preload.ts` starts in every Node process and picks its role (`role.ts`); `hooks.ts` wraps `fs`, `child_process`, `worker_threads` and `process`, and finds each call's direct caller; `provider.ts` is the coverage provider, which writes the run's evidence; `worker.ts` takes one window per test file; `adapters/` reads Vitest's and Vite's internals per major; `report-config.ts` reports each project's options; `bundlers.ts` and `tsconfigs.ts` account for what esbuild and Rolldown read natively; `module-cache.ts` keeps Vitest's cache off | `@trommel/vitest/provider`, `@trommel/vitest/preload` | `packages/vitest/test/*`; `gaps.test.ts` holds a shape per way a file can be missed, `test-code.test.ts` one per thing a test may do to its files and its process |
| `packages/jest` | Placeholder for Jest's recording after K1 (DECISIONS 63) | — | — |
| `tools/corpus/` | The corpus collector (§5). `repos.json` lists the repositories; `corpus-repo/` is the template for the data repo | `node tools/corpus/src/main.ts …` | `tools/corpus/test/*` (58) |
| `tools/golden/` | Golden graphs (DECISIONS 43, [README](tools/golden/README.md)). `repos.json` pins six corpus repositories. `src/`: `pins.ts` reads the pins; `tree.ts` fetches a pinned tree into `.trommel/golden/` and makes the golden commit; `remove.ts` removes directories, retrying while Windows holds them; `build.ts`, `sample.ts`, `summary.ts` and `patterns.ts` build, sample and summarize the map; `oracle/` is TypeScript 6.0.3's parser and resolver over git objects; `check.ts` and `accepted.ts` are the five checks and the accepted list; `run.ts` and `main.ts` are the commands. Checked in CI by `.github/workflows/golden.yml` | `node tools/golden/src/main.ts fetch`, `update`, `check` | `tools/golden/test/*` (263) |
| `.github/workflows/golden.yml` | Golden-graph CI on Ubuntu (Node 26) and Windows (Node 22): caches `.trommel/golden`, runs `fetch` and `check` on PRs, `main` pushes and `merge_group` (#38) | — | — |
| `tools/golden/repos/<owner>__<name>/` | Per repository: `trommel.config.json`, the golden config; `summary.json`, written by `update` only; `accepted.json`, written by hand, empty for all six since DECISIONS 46 closed prettier's one `open` entry; `REVIEW.md`, the review, final and signed off since DECISIONS 62 (spec §10) | — | `check` holds each summary |
| `tools/replay`, `tools/toyrepo` | Placeholders for M4 and M3 | — | — |
| `scripts/` | CI guards: `check-zero-deps.ts`, `check-dco.ts` (logic in `scripts/lib/`). `lib/test-files.ts` turns a shard's `TROMMEL_TEST_FILES` list into Vitest's `include` (DECISIONS 25). `lib/closure-check.ts`, `lib/record-compare.ts` and `lib/overhead.ts` hold the logic of the three `bench/record-*.ts` scripts of those names | `npm run check:deps`, `npm run check:dco` | `scripts/test/*` (66) |
| `trommel.config.json` | Trommel's config for this repository: 3 shards, one declared input for the CLI end-to-end test, and `inputs.ignore` for benchmarks, CI guard entry points and the lint config (DECISIONS 29) | — | — |
| `.github/workflows/trommel.yml` | The walking skeleton: `plan`, `test` (one job per shard), `trommel-gate`, and `map` on pushes to `main` (DECISIONS 25) | — | — |
| `bench/` | `TARGETS.md` (pre-registered), `CORPUS.md` (selection criteria, first-pass vetting, lockfile formats), `README.md` (recorded numbers), `RECORDING.md` (how to record another repository's suite, and how the open-source ones are run), `results/*.json`, and the scripts `ls-tree.ts`, `lex.ts`, `graph.ts`, `static-graph.ts`, `golden-graph.ts` (T6 on the golden-graph repositories, DECISIONS 58), `lockfile.ts` and `lockfile-corpus.ts` (the corpus check of DECISIONS 40, run on a clone). For records (DECISIONS 68 and 69): `records-summary.ts` (counts), `record-crosscheck.ts` (against Vitest's own store), `record-closure-check.ts` (what a record lacks), `record-compare.ts` (two records files) and `record-overhead.ts` (T7) | — | — |
| `.github/ISSUE_TEMPLATE/`, `.github/pull_request_template.md`, `SECURITY.md` | What outside contributors see: the forms for a wrong would-skip and for other bugs, the pull request checklist, and how to report a vulnerability. [CONTRIBUTING.md](CONTRIBUTING.md) says where they start | — | — |
| `.github/workflows/ci.yml` | `static` (deps, lint, typecheck; Node 26), `test` (Ubuntu, Node 22/24/26), `windows` (Node 22), `recorder` (the recorder's tests on Vitest 3.0.6 and 4.1.11; Node 22), `dco` (PRs only) | — | — |

## 5. The corpus collector

### 5.1 What it is

GitHub deletes workflow runs, check runs and artifacts after at most 90 days. The collector archives, for 25 repositories:
- runs, with every attempt;
- jobs for each attempt;
- check runs;
- artifact listings;
- mirrored test-report artifacts.

The data is the flake ground truth (T3) and the durations for the replay corpus.
- **Data repository:** [trommelci/trommel-corpus](https://github.com/trommelci/trommel-corpus), public, created on 2026-11-11 with Ojas's approval.
- **Where the run lives:** in this repository, as the reusable workflow [.github/workflows/corpus-collect.yml](.github/workflows/corpus-collect.yml). trommel-corpus's own `collect.yml` is a stub that sets the schedule and calls it at `@main`; its source copy is `tools/corpus/corpus-repo/.github/workflows/collect.yml`, alongside the data repository's README. A `templates` job in each run fails if those two copies have drifted, without stopping collection.
- **Pinned code:** a run collects with the collector from the commit of the workflow file it is running (`job.workflow_sha`), and records it in the manifest. There is no `collector.ref` any more: merging to `main` here is what changes the next run (DECISIONS 22).
- **No secrets.** The workflow uses its own `GITHUB_TOKEN`. A probe showed that token can read other public repos' Actions data and download their artifacts, and `/rate_limit` reported 5,000 per hour (DECISIONS 9).
- **Schedule:** daily at 03:17 UTC, plus `workflow_dispatch` with a `max_minutes` input (default 320). The job timeout is 350 minutes.
- **Each run:**
  1. Collects the oldest uncollected days first, back to 89 days ago, tier 1 repositories first within each day. Then it re-collects the last 2 days for new attempts.
  2. Splits its requests fairly. Each repository may spend 1,000 (`--repo-share`) before any repository gets more; leftover time then goes to whatever is still open (DECISIONS 21).
  3. Publishes a release `corpus-YYYY-MM-DD-N`, as a draft until every asset is uploaded. Its assets are `raw-….tar.gz` (canonical NDJSON of the raw API objects), `artifacts-…-<owner>__<repo>.tar`, `SHA256SUMS-…`, and copies of the manifest and the collector state as a backup.
  4. Then commits `manifests/YYYY/YYYY-MM-DD-N.json` and `state/collector-state.json`, re-applying onto the latest `main` if something else landed there meanwhile. Both steps are `tools/corpus/src/publish.ts` (DECISIONS 22).
- **Design and evidence:** DECISIONS 9–11, 21 and 22. **Selection criteria and vetting:** [bench/CORPUS.md](bench/CORPUS.md).

### 5.2 Mirroring policy (a decision for Ojas)

- **Default rule.** Test-report archives are mirrored only from permissively licensed repositories (`mirror: true` in `tools/corpus/repos.json`).
- **Metadata only, until Ojas decides:**
  - baserow, luma.gl and AutoGPT report a NOASSERTION license;
  - mariadb-connector-nodejs is LGPL-2.1.
- **Why baserow matters.** It is the best JUnit source: Jest, pytest and Playwright shards with reruns.
- **To change the policy:** edit `repos.json` and merge it here. The next run picks it up.

### 5.3 Runs so far, and how to check progress

**First run.** [43026895799](https://github.com/trommelci/trommel-corpus/actions/runs/43026895799) succeeded on 2026-11-11, 13:11–18:32 UTC. It published release `corpus-2026-11-11-1` and `manifests/2026/2026-11-11-1.json`, which meets day 1–2's "done when". Its numbers, before the fix:
- 24,581 requests, 6,208 runs, 6,258 attempts, 83,523 jobs and no errors. That is 660 MB of raw NDJSON, 30 MB gzipped.
- It covered only Nov 4 (all repositories) and part of Nov 5. That was 1.7 of the 7 recent days it re-collected first, and no backfill at all.
- PostHog's `ci-frontend.yml` took 4,183 runs of one day, two-thirds of everything collected.
- Only 68 artifacts matched the test-report pattern, all from meshery.

**The fix**, in DECISIONS 21, has three parts: oldest days first, per-repository shares, and PostHog dropped. It takes effect on the first run that starts after it reached `main` here; check that run's manifest the same way.

**Scheduled runs.** The 03:17 UTC runs for 2026-11-12, 2026-11-13 and 2026-11-14 fired seven to eight hours late: 43207509015 at 11:15 UTC, still on the old collector, 43413524405 at 11:00 UTC and 43585418375 at 10:28 UTC. GitHub can delay or drop scheduled runs. If they go missing, start runs by hand with `gh workflow run collect.yml --repo trommelci/trommel-corpus`.

**Pushing to trommel-corpus during a run no longer loses it.**
- In the first two runs, the publish step committed and pushed without pulling first. A concurrent push (a `collector.ref` bump, for instance) would have made its push fail and lost that run's manifest and state, although the release assets would still have been published. Neither run was hit.
- The publish step now re-applies onto the latest `main` and retries, and fails loudly rather than quietly if it still cannot push (DECISIONS 22).
- Better still, normal operation no longer pushes there: the collector version follows `main` in this repository. The remaining reasons to push to trommel-corpus are updating the caller stub or the README from `tools/corpus/corpus-repo/`, which the `templates` job in each run will tell you about. Those are safe during a run, but check `gh run list --repo trommelci/trommel-corpus` first anyway if you want the run's log to stay easy to read.

```bash
gh run view 43026895799 --repo trommelci/trommel-corpus
```

```bash
gh release view corpus-2026-11-11-1 --repo trommelci/trommel-corpus
```

```bash
gh api repos/trommelci/trommel-corpus/contents/manifests/2026 --jq '.[].name'
```

**What to look at in the manifest:**
- `stoppedEarly`: expect the time budget on the first run.
- `pending`.
- `items[].status`: `complete`, `error`, `capped` (the share ran out and no time was left) or `stopped`, and per-item `error` text.
- `requestsByRepo`: what each repository cost.
- `coverage`: backfill days complete per repository, out of the 87 days between 89 and 3 days ago. Before the fix it re-collected 7 recent days, so the first two manifests count out of 82.

**Expected coverage.** This is an estimate, from the first run's counts:
- Without PostHog, the repositories produce roughly 1,300 runs a day, at about 3 requests per run: roughly 4,000 requests a day.
- One daily run can make about 25,000 requests.
- So each run should cover about 6 days of history, and the coverage should net about 5 days a day while the oldest day expires.
- Expect the backlog to clear within 2–3 weeks. The manifest's `coverage` makes those losses visible.

**Measured, to the 2026-11-14 manifest** (also in [bench/CORPUS.md](bench/CORPUS.md)). Collection is faster than the estimate:

| Run | Collector | Requests | Items done | Pending after | Repositories with all days |
|---|---|---|---|---|---|
| 1, 2026-11-11 (43026895799) | old | 24,581 | 44 | 2,270 | 0 of 26 |
| 2, 2026-11-12 (43207509015) | old | 25,086 | 117 | 2,197 | 0 of 26 |
| 3, 2026-11-12, by hand (43289738736) | fixed, `ac7a25f` | 26,079 | 1,142, plus 13 capped and 1 error | 1,082 | 8 of 25 |
| 4, 2026-11-13 (43413524405) | fixed, `ac7a25f` | 23,978 | 416, plus 7 capped | 703 | 11 of 25 |
| 5, 2026-11-14 (43585418375) | fixed, `f75e6ac` | 24,934 | 343, plus 6 capped | 407 | 12 of 25 |

- Every run spent its 320-minute budget and stopped one item partway through (`stoppedEarly`: time budget spent). Run 5's job took 320 of its 350 minutes, publishing included, and had no errors.
- **Run 5 was the first after the move to `trommelci`.** It called `trommelci/trommel/.github/workflows/corpus-collect.yml@main`, collected with `f75e6ac`, and its templates check passed.
- After run 5, 12 repositories have all 87 days; zod finished. The slowest six (AutoGPT, TanStack/query, baserow, lexical, prettier, luma.gl) have 48, then vuejs/core 49, vite 50, meshery 52, svelte 66, trpc 75, and babel and typescript-eslint 85.
- Run 5 added about 17 days to each of the slowest six, while one day a day expires. At that pace they need about three more daily runs, fewer once finished repositories free their share. That is an estimate, superseded by the run-10 check below: the backlog was clear by run 10, five daily runs later.
- Run 5 mirrored no test-report archives (run 4 mirrored 15). The corpus is almost all run, attempt and job metadata.
- Run 3's one error (`Unexpected end of JSON input`, es-toolkit, 2026-08-19) was collected again: es-toolkit has every day after run 4.

**The backlog is cleared (2026-11-19).** Checked with `gh` on 2026-11-19:
- Run 10, [44517265831](https://github.com/trommelci/trommel-corpus/actions/runs/44517265831), published manifest `manifests/2026/2026-11-19-10.json`. It ended with nothing pending and was not stopped early (`stoppedEarly: null`).
- 24 of the 25 repositories have all 87 days. facebook/lexical has 86: its `backfill` item for 2026-11-15 has status `error`, with the text "GET https://api.github.com/repos/facebook/lexical/actions/artifacts/14178703494/zip returned 301: expected a redirect to the archive". Every other lexical day is complete. Runs 8 and 9 had ended it the same way, so retrying does not help (below).
- Every daily run from 2026-11-15 succeeded: [43706429525](https://github.com/trommelci/trommel-corpus/actions/runs/43706429525) (2026-11-15), [43857086425](https://github.com/trommelci/trommel-corpus/actions/runs/43857086425) (2026-11-16), [44078135584](https://github.com/trommelci/trommel-corpus/actions/runs/44078135584) (2026-11-17), [44297378822](https://github.com/trommelci/trommel-corpus/actions/runs/44297378822) (2026-11-18) and run 10.
- The backlog was clear by run 10, eight days after the first run, faster than the 2–3 weeks estimated above. The table stops at run 5: runs 6 to 9 were not tabulated.

**lexical's artifact 301 (checked 2026-11-20, DECISIONS 39).** Runs 8, 9 and 10 (2026-11-17 to 2026-11-19) each ended that item with the same 301, so retrying does not help.
- The cause: the repository moved to `meta/lexical`. The API answers the old path with a 301 to `/repositories/318341089/…`, still the API. The collector took only a 302, to blob storage, as an artifact's redirect.
- The fix: an artifact download now follows a redirect within the API with the token, at most three, and takes the first one off the API as the archive. Any of 301, 302, 303, 307 and 308 counts. `repos.json` keeps `facebook/lexical`, because the API redirects every request.
- The artifact expires at 2026-11-22T20:23Z. If the fix is on `main` before that day's run, the day completes with its archive. After that the collector skips the archive as expired, and the day completes without it.
- No lexical day had mirrored an archive before, so without the fix every lexical test report would end its day in `error` until it expired.
- **The fix ran in time.** Run 11, [44729736107](https://github.com/trommelci/trommel-corpus/actions/runs/44729736107), on 2026-11-20 with collector `db47139`, completed the day with its archive.

**Complete since (checked 2026-12-31).** Every scheduled run from 2026-11-15 to 2026-12-30 succeeded. In every manifest from run 11 to run 50 (`manifests/2026/2026-12-30-50.json`), all 25 repositories have all 87 days and nothing is pending. One item failed in that time: baserow's re-collection of 2026-12-07 met a 502 from the API, and the next day's run completed it.

**If the run failed or published nothing:**
1. Read the log: `gh run view 43026895799 --repo trommelci/trommel-corpus --log-failed`.
2. Fix the collector on a branch in this repository and merge it (with approval).
3. Re-run with `gh workflow run collect.yml --repo trommelci/trommel-corpus`. It picks up `main` as it now stands; nothing needs pushing to trommel-corpus.

Watch for one risk: if publishing runs past the 350-minute job timeout, the whole run's output is lost. If that happens, lower `max_minutes`. The other risk noted on 2026-11-19, lexical's 301 recurring, came true and is fixed (DECISIONS 39).

### 5.4 Operating it locally

A metadata-only, request-capped run downloads no artifacts:

```bash
GH_TOKEN="$(gh auth token)" node tools/corpus/src/main.ts --config tools/corpus/repos.json --state /tmp/corpus/state.json --out /tmp/corpus/out --today 2026-11-12 --only vuejs/core --recent-days 1 --horizon-days 1 --max-requests 60 --metadata-only
```

**Flags:**
- `--only` (repeatable);
- `--recent-days` (default 2);
- `--repo-share` (default 1000);
- `--horizon-days` (default 89);
- `--max-minutes` (default 320);
- `--max-requests`;
- `--max-mirror-mb` (default 1500);
- `--metadata-only`;
- `--ref`.

**Known limits:**
- Once caught up, a day is collected a final time when it is 3 days old, so reruns started later than that are missed.
- Repository-wide artifact listings return 500 on large repos, so artifacts are listed per run.
- Records can repeat across runs; consumers deduplicate by id, or by (id, `run_attempt`) for runs.

## 6. Day 9, CLI v0

**Status (2026-11-12):** built on branch `m1/d09-cli`, following the plan below; DECISIONS 23 and 24 record where it chose or deviated. It runs on this repository and on honojs/hono (cloned with Ojas's approval; the results are in DECISIONS 24 and [bench/README.md](bench/README.md)). Two readings to confirm with Ojas: an unparseable lockfile escalates to L3 only when it changes (architecture §3.5), and every `u:` node is always changed (the recommendation in item 4.5). On 2026-11-13 the second became part of ADR-0005. The first is still open: the review recommends confirming it (§10).

**Done when:** it runs on this repository and on one corpus repository. Cloning a corpus repository is a download, so ask first.

### 6.1 Pieces still missing in `core`

1. **Reading blobs from git.**
   - Add `readBlobs(cwd, oids)` in `core/git`. Use one `git cat-file --batch` process: write oids to stdin and parse `<oid> <type> <size>\n<bytes>\n`.
   - Lex blob bytes with `lexImportsFromBytes`, never working-tree files, so CRLF can't matter (DECISIONS 12).
2. **A `GitVfs` that implements the resolver's `Vfs`.** Build it from a `TreeIndex`:
   - mode `100644`/`100755` → `file`;
   - `120000` → `symlink`, whose blob holds the target;
   - `160000` → `submodule`;
   - a tree → `dir`.

   `read()` goes through `readBlobs`. `files()` lists every non-tree path, sorted. Note that `TreeIndex` already exposes `children(dir)`.
3. **File-level config dependencies.** Each source file depends on its tsconfig chain and its nearest `package.json`, whose `type` field changes module semantics. The resolver computes the tsconfig chain internally (`findTsconfig`) but has no public method for it yet. Add one, e.g. `Resolver.fileConfigs(path)` → `{ configs, absent }`. It needs tests, including the evidence-completeness style of property.
4. **A static graph builder.** Suggested home: `core/graph/static.ts`.
   1. **Source files.** `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs`. Decide `.d.ts` explicitly; it is type-only at runtime.
   2. **Records.** Lex each file, skip `typeOnly` records, keep `inlineTypeOnly` ones, and resolve each.
   3. **Node keys and hashes:**
      - `f:<path>`: the blob oid; an absent path uses the same key with hash ⊥;
      - `d:<dir>`: SHA-256 of the sorted name and kind entries, the same listing semantics as `diff.ts`'s `kindOf`; ⊥ if missing;
      - `g:<key>`: SHA-256 of the sorted matches. That includes the synthetic `workspaces` node, whose matches are `name=dir`;
      - `p:npm:<location>`: the lockfile hash;
      - ~~`e:<component>`: Node major.minor, OS/arch, and the env vars listed in `trommel.config.json`.~~ Removed on 2026-11-14: the environment belongs to a record, not to the map (DECISIONS 28).
   4. **Edges, all `STATIC`.** From the importer to:
      - every resolution target, absent path, `d:` directory, config and `g:` node;
      - the file's own configs (item 3);
      - for a bare specifier, `p:` via `lockfile.locate(packageName, dirname(importer))`.

      Package-to-package edges come from `lockfile.dependencies(location)`. Each test file also gets edges to the `inputs.global` files from `trommel.config.json` (`DECLARED`).
   5. **Uncertainty.** A file with an unresolved or non-literal import, or a lexer diagnostic, or an external package missing from the lockfile, gets a `u:` node.
      - **Recommendation:** treat every `u:` node as always changed, i.e. always a seed. Any test reaching an uncertain importer then always runs.
      - Architecture §3.5's narrower rule (L1 only when the uncertain file changed) relies on dynamic coverage, which doesn't exist until M2/M3. Record whichever rule you pick in DECISIONS.
      - An unparseable lockfile, or more than one, is L3 (run all), per `detectLockfile`.
   6. **Test files.** Use the `projects` in `trommel.config.json` when present. Otherwise use Vitest's default include, `**/*.{test,spec}.?(c|m)[jt]s?(x)`, excluding `node_modules` and `**/fixtures/**`. For this repository that is `packages/*/test/**/*.test.ts`, `tools/*/test/**/*.test.ts` and `scripts/test/**/*.test.ts`.
   7. **Δ(S,H).** Use `merkleDiff` for files and listings, recompute the hashes of the `d:`, `g:` and `p:` nodes, and compare them with the map's.
   8. **Selection.** Run `reverseReach(graph, Δ ∪ u-nodes)`. The affected tests run; give each a `whyPath`.
5. **The map file.** Until SMAP v0 replaces it later in M1, it is canonical JSON: `version`, `objectFormat`, `rootTree`, sorted `nodes` (key → hash), sorted `edges` as `[from, to, provenance]`, `tests`, and the uncertain nodes. Store it at `.trommel/map/map.json`; `.trommel/` is already in `.gitignore`. **Since 2026-11-15 the file is SMAP, at `.trommel/map/map.smap` (DECISIONS 34).** `trommel graph` without `--out` still prints this JSON.

### 6.2 The CLI (`packages/cli`, zero runtime dependencies)

- **Argument parsing.** `node:util` `parseArgs` plus subcommand dispatch is enough. It is built into Node, so it adds no dependency.
- **`trommel.config.json` loader** with hand-written validation of the §5.1 schema.
- **Commands:**
  - `trommel graph [--rev HEAD] [--out <file>]` prints or writes the map.
  - `trommel diff <base> <head>` prints the canonical-JSON Δ: files, listings and packages.
  - `trommel plan --mode shadow --static --map <dir>` prints the plan.
    - The plan holds the run set, the would-skip set and why-paths for affected tests, plus any escalations with their causes.
    - When `GITHUB_OUTPUT` and `GITHUB_STEP_SUMMARY` are set, it writes the outputs `matrix` and `count`, and a markdown summary.
- **Kickoff gap 1** (DECISIONS 1) **must be handled here:**
  - With no records, a skip can't be safe under ADR-0005. Label would-skips as **unproven static reachability** everywhere, and make `--static` refuse `--mode safe`.
  - §5.1 spells the flag `--mode shadow`, while the roadmap says `--shadow`. Support both, with `--shadow` as an alias, add `--static`, and update architecture §5.1 in the same PR.
- **Run from source.** The CLI runs straight from source through type stripping: `node packages/cli/src/main.ts …` on Node 22.18 or later. In CI, `npm ci --omit=dev --ignore-scripts` installs only the workspace links, and that was verified. The published bundle comes later (DECISIONS 3).
- **Missing or unreadable map.** The plan must fall back to run-all, exit 0, and say so in the summary.

## 7. Day 10, the walking skeleton

**Status (2026-11-13):** built on branch `m1/d10-skeleton`, following the plan below; DECISIONS 25 records where it chose or deviated.
- Shards get their file lists through `TROMMEL_TEST_FILES`, which `vitest.config.ts` reads.
- `trommel.config.json` sets 3 shards and declares that the CLI end-to-end test depends on `packages/cli/src/**`.
- **Done when: met (2026-11-13).**
  1. #13's run [43435242836](https://github.com/trommelci/trommel/actions/runs/43435242836) found no map and ran all 29 files, saying why.
  2. The merge's push run [43435914996](https://github.com/trommelci/trommel/actions/runs/43435914996) cached `trommel-map-f065f80…`.
  3. #14's run [43479358998](https://github.com/trommelci/trommel/actions/runs/43479358998) restored it, and static reachability would run 11 of 29, with why-paths.

The spec is [roadmap §5](docs/roadmap.md) plus architecture §5.3 and §5.4. Build `.github/workflows/trommel.yml`:

- **`plan` job.**
  1. `actions/checkout@v7` (depth 1 is fine), then `actions/setup-node@v7` (Node 26).
  2. `npm ci --omit=dev --ignore-scripts`.
  3. `actions/cache/restore@v6` with `key: trommel-map-${{ github.sha }}` and `restore-keys: trommel-map-`.
  4. `node packages/cli/src/main.ts plan --mode shadow --static --map .trommel/map`, which outputs `matrix` and `count`.
- **`test` job.**
  - It runs when `needs.plan.outputs.count != '0'`, with `strategy.matrix: ${{ fromJSON(needs.plan.outputs.matrix) }}`.
  - Each shard runs **its exact file list**. There is no runner plugin until M3, and ADR-0004 forbids Vitest's positional substring filters. Instead, have this repository's `vitest.config.ts` read the list from an env var or a file and set `include` to it (escape any glob characters).
  - In shadow mode every file runs.
- **`trommel-gate` job.** `needs: [plan, test]` and `if: always()`; it fails unless every shard succeeded. Ask Ojas whether to make it the single required check.
- **On a push to `main`.** Build the map (`trommel graph --out .trommel/map/map.smap`, a SMAP file since DECISIONS 34) and run `actions/cache/save@v6` with key `trommel-map-${{ github.sha }}`.

**Done when** a PR shows the shadow summary with why-paths, and the fallback works. Demonstrating both needs three steps:
1. A first PR, made before any map exists, shows the run-all fallback.
2. Merge the workflow to `main` (with approval), so a push builds and caches the map.
3. A second PR shows the shadow summary.

PRs can restore caches saved on the base branch. Verifying the trust rules for `actions/cache` is M3 work (ADR-0021).

## 8. After day 10: the rest of M1

These come from the M1 row of [roadmap §1](docs/roadmap.md):
- ~~**pnpm and yarn lockfile parsers.**~~ Done (DECISIONS 36, 37 and 40), the corpus check included.
  - 24 of the 26 vetted repositories use them (19 pnpm, 5 yarn), so they gate the replay corpus in M4 ([bench/CORPUS.md](bench/CORPUS.md)).
  - pnpm 9.0, yarn Berry 6, 8, 9 and 10, and classic yarn are read into one model with a YAML subset of their own (`core/lockfile/`), and the builder, the planner and `trommel diff` use them. The cut-over moved the engine to `trommel-static-4` (since bumped to `trommel-static-5`, DECISIONS 57, and to `trommel-static-6` by the lockfile node, DECISIONS 45).
  - The corpus check of the design's §9.4 ran on all six clones (DECISIONS 40). The readers read every pnpm and yarn version of a year of history. Package-level selection works where it gets the chance, but under DECISIONS 29 nearly every real dependency bump still runs everything (§10 item 18).
- **The four M1 items of §1.1,** before SMAP: ~~selector backstops~~ (done, DECISIONS 29), ~~the environment out of the map~~ (done, DECISIONS 28), ~~resolution hubs~~ (done, DECISIONS 32), then ~~SMAP v0 itself~~ (done, DECISIONS 33 and 34).
- ~~**SMAP v0, byte-identical across OSes.**~~ Done (DECISIONS 33 and 34).
  - The codec is built, and `smap/golden.test.ts` pins the SMAP file of the golden repository on every CI OS: its length, its SHA-256 and the address of each layer. `graph/golden.test.ts` still pins the same map as canonical JSON, so a failure in one alone says which side moved.
  - The CLI and `trommel.yml` use it: the map on disk is `.trommel/map/map.smap`.
  - The provenance width is settled: one byte per edge, three bits defined (ADR-0009, DECISIONS 27).
  - v0 is the container, the snapshot layer and the static layer. The record layer comes in M3.
- ~~**`trommel explain`.**~~ Done (DECISIONS 38).
  - `trommel explain <test> [--to <file|node>] [--map <dir>] [--head <rev>] [--json]` explains what the static plan decides for one test file: every changed or uncertain node it reaches with a shortest path to each, a forced test's reason, or how many nodes a would-skip depends on. `--to` gives the test's path to one file or map node, or says the map has none.
  - It calls `selectStatic` as `plan` does and takes the verdict from the `Selection`, so the two cannot disagree. The planner did not change. Explaining a recorded plan or a plan id comes with proofs in M3.
- ~~**Golden graphs for 6 repositories.**~~ Done on 2026-12-12 (DECISIONS 62): merging its pull request, [#49](https://github.com/trommelci/trommel/pull/49), signed off the six final reviews. The tooling is built (DECISIONS 43), from the design `docs/superpowers/specs/2026-11-21-golden-graphs-design.md` and the plan `docs/superpowers/plans/2026-11-21-golden-graphs.md`, which is closed: all 14 tasks are done. `tools/golden` pins the six clones of §12 (hono, excalidraw, vuejs/core, es-toolkit, prettier and typescript-eslint), checks every import of each against TypeScript 6.0.3, and commits a summary of each map. `node tools/golden/src/main.ts check` exits 0 on all six, with no `open` entry: prettier's, `scripts/release/run.js` (M6, probe 6), was closed by DECISIONS 46.
  - **The reviews.** Each repository has a first-pass `tools/golden/repos/<owner>__<name>/REVIEW.md` (spec §10), written by the builder under eight headings: config, runner aliases, governing tsconfig, sampled edges, uncertain causes, known-gap patterns, precision costs for M4, findings. All 100 sampled edges are right in each. Ojas signed off this first pass by merging it, as [#33](https://github.com/trommelci/trommel/pull/33), on 2026-12-05. A correction found after that sign-off is made in the review itself and dated in its header (Ojas, 2026-12-06). The six keep their first-pass layouts; every later pass, the final one included, follows `tools/golden/REVIEW-TEMPLATE.md` (Ojas, 2026-12-06). The last step of spec §12, the final sign-off, is DECISIONS 62: each REVIEW.md is a final pass, and Ojas signed them off by merging its pull request, [#49](https://github.com/trommelci/trommel/pull/49), on 2026-12-12. In them 26 of the 33 findings are fixed and 7 are by design, and no finding can skip a test outside what spec §2 calls by design.
  - **What remains of the plan.** `.github/workflows/golden.yml` (Task 12) merged in [#38](https://github.com/trommelci/trommel/pull/38), and doc updates for `golden.yml` are complete. Remaining from the plan:
    1. ~~`.github/workflows/golden.yml` (spec §9, plan Task 12).~~ Done ([#38](https://github.com/trommelci/trommel/pull/38)).
    2. ~~T6 on the six (spec §11, plan Task 13).~~ Done on 2026-12-11 (DECISIONS 58): see the T6 bullet below and §9.
    3. ~~Finalize [docs/superpowers/plans/2026-11-21-golden-graphs-deferred.md](docs/superpowers/plans/2026-11-21-golden-graphs-deferred.md) in the plan's final review.~~ Done (DECISIONS 62): of the 25 notes, five are fixed, four (items 1, 2, 4 and 5, all precision costs of the `createRequire` escape) are deferred to M4, and the rest are decided, each with a reason. None can skip a test.
  - **The fixes M1 waits for.** Each is unsafe under spec §2, and each fix updates the summaries it moves and says whether the engine id changes. Originally 9 items closing the 17 `open` findings of the six reviews (each named once below as `<repository> <n>`, finding n of that repository's `REVIEW.md`). **All nine items are now done** (`DECISIONS` 44 to 50, 52 and 57), alongside five triage lexer, resolver and glob fixes (`DECISIONS` 51 and 53 to 56). Before them, only item 7's gap skipped a test on its pin (hono, until DECISIONS 44):
    1. ~~**File kinds that can import but are not lexed** (M6, probe 3; spec §8.1).~~ Done (DECISIONS 48). A loaded stylesheet is scanned and what it loads followed; a loaded data file is a dependency by its bytes; any other loaded file that is not lexed, `.vue`, `.svelte`, `.astro`, `.mdx` and a file with no extension included, gets a `u:` node of its own. It closes excalidraw 2, vuejs/core 2, es-toolkit 3, prettier 4 and typescript-eslint 2, and forces no test on the six. Confirmed by Ojas on 2026-12-11 (DECISIONS 61).
    2. ~~**`file:` links outside the workspace** (M6, probe 5). `fileLinks` is 0 on all six, so no finding.~~ Fixed by DECISIONS 50: a `file:`, `link:` or `portal:` dependency is followed to its directory on every format, a tarball in the repository is a target, and a path outside it is uncertain. Confirmed by Ojas on 2026-12-11 (DECISIONS 60).
    3. ~~**A workspace package shadowed by a nearer installed copy** (M6, probe 6). Findings: prettier 1, the `open` entry (Task 10's class D); hono 2, the root and member `hono`, also installed as `hono@4.13.9`; typescript-eslint 1, seven `@typescript-eslint/*` members, also installed at 8.72.0. The fix must also cover Trommel's unconditional root claim (`packages/core/src/resolve/resolver.ts:718-720`) for an importer outside the root's package scope, where Node does no self-reference.~~ Fixed by DECISIONS 46 (engine `trommel-static-6`): every bare import of a workspace or root name also gets the edge of the lockfile's lookup, and the root claim stays, a superset. The three findings are fixed, and prettier's `open` entry is gone. Since DECISIONS 47, prettier's instance, `scripts/release/run.js`, is also uncertain, because `scripts/release` has its own lockfile. Confirmed by Ojas on 2026-12-11 (DECISIONS 60).
    4. ~~**Glob keys that collide** (L2).~~ Done (DECISIONS 57): `import.meta.glob` and directory `new URL` glob nodes are keyed by `sha256(canonicalJson(patterns))` (`globKey`), bumping `ENGINE` to `trommel-static-5`. `globBars` is 0 on all six, so no finding.
    5. ~~**Phantom dependencies** (spec §8.2): one node per lockfile that every entry depends on, which changes the engine id. Finding: es-toolkit 2. Its `.yarnrc.yml` `packageExtensions` add 9 dependencies to six packages that `yarn.lock` does not record, and Plug'n'Play's default fallback lets a third-party package load the root's copy of a name it does not declare. No test reaches the six packages.~~ Done on 2026-12-07 (DECISIONS 45, branch `fix/phantom-deps`): the lockfile node `p:npm:#lockfile`, `p:pnpm:#lockfile` or `p:yarn:#lockfile`, and the engine is `trommel-static-6`. It covers both of es-toolkit 2's routes. An edit to `.yarnrc.yml` itself still escalates the root, before and after, as an unreached file. Confirmed by Ojas on 2026-12-11 (DECISIONS 61).
    6. ~~**`require` used as a value**~~ (found while building the oracle): `const r = require; r('./x')` or `foo(require)` gives no record and no uncertainty. ~~The fix is in the lexer.~~ **Done (DECISIONS 52).** Bare `require` value uses (including `load = require`, `cond ? require : f`, `require.apply`/`call`/`bind`, `{ require }`, `[require]`), `module.require` as a value, and `require.main.require` emit a non-literal `require` record, marking the file uncertain. Covers `vuejs/core` `packages/compiler-sfc/src/style/preprocessors.ts:25,85,118`, `es-toolkit` `.yarn/releases/yarn-4.12.0.cjs:4`, and `prettier` `.yarn/releases/yarn-4.18.1.cjs:4` (where `eval("require")` and computed `"require"` appear later).
    7. ~~**Imports that the JSX automatic runtime adds**~~ (found by Task 10's final review). Done (DECISIONS 44): every `.tsx` and `.jsx` file, and every `.js`, `.mjs` or `.cjs` file where the lexer saw JSX, imports `<source>/jsx-runtime` and `<source>/jsx-dev-runtime` for every `@jsxImportSource` pragma it may hold and, unless a leading pragma is certain, for its tsconfig chain's `jsxImportSource`, else `react`. A source that resolves to nothing makes the file uncertain. Findings closed: hono 1, where an edit to `src/jsx/jsx-dev-runtime.ts` skipped 19 pragma tests and now skips none; excalidraw 1, latent.
    8. ~~**Nested project lockfiles** (prettier 2 and excalidraw 4; a new M1 item, ruled during prettier's review under the bar of spec §2). Only the root lockfile is read, so a bare import in a nested project with its own lockfile takes the root's entry.~~ Done on 2026-12-07 (DECISIONS 47, branch `fix/nested-lockfiles`, on top of DECISIONS 45): below a directory that holds a lockfile and is neither the root nor a workspace member, every bare or `#` import that is no builtin makes its file uncertain, and the file depends on that lockfile. A member's own lockfile is ignored. No further engine change: it ships with `trommel-static-6`. Confirmed by Ojas on 2026-12-11 (DECISIONS 59); keeping the edge and dropping the uncertainty is left to M4.
       - In prettier's `scripts/release`, 24 imports in 14 files link the root's copies of five packages, while an install there loads `scripts/release/node_modules`. 20 of the imports are in the 11 files that are not uncertain; the other 4 are in 3 files that are uncertain for other reasons (prettier's review, Finding 2). Prettier's Jest runs install only the root.
       - In excalidraw's `dev-docs`, which is no workspace member, `src/components/Highlight.js` links the root's `react@19.0.0`, while `dev-docs/yarn.lock` installs 18.2.0. No test reaches it. `dev-docs/yarn.lock` is no node, so a change to it escalates the root (DECISIONS 29).
       - The fix is coarse and sound, with a design of its own. For example, a file inside a directory that holds its own lockfile resolves its bare specifiers through that lockfile, or its bare imports become uncertain.
       - The design must tell such a project apart from a workspace member's own lockfile, which the root's install ignores. excalidraw's `examples/with-nextjs/yarn.lock` is stale, and Yarn 1 installs that member from the root's `yarn.lock`, which is how Trommel links it (excalidraw 4).
    9. ~~**A runner alias that the graph gets wrong** (spec §8.1).~~ Done (DECISIONS 49, confirmed by Ojas on 2026-12-11, DECISIONS 61). `trommel.config.json` gains `aliases`, which the builder resolves on top of each record's own resolution; a glob pattern that needs an alias no config declares is uncertain by default. `tools/golden`'s vuejs/core config mirrors its 15 Vitest aliases, which closes vuejs/core 1. An alias that is not declared, on a specifier that also resolves without it, stays a limit until M2 (§11): Ojas suspended it to M2 on 2026-12-11 (DECISIONS 59), and a record made through one is flagged (DECISIONS 68, §10 item 19).

    M6's probe 7, `createRequire` under another name, is done (DECISIONS 41, #31). Lexer call forms (`<T>` type arguments on `import.meta.*` / `vi` / `vitest` / `jest` / `require` / `createRequire`, `vitest` receiver, `?.` optional calls, ASI block after literal/template `require`/`import`, `require.resolve` second argument on relative/`/`-rooted literals, `dontMock`/`deepUnmock`/`unstable_mockModule`) and `import.meta.glob(..., { caseSensitive: false })` are done (DECISIONS 51). `require` used as a value is done (DECISIONS 52). Postfix `!` regex state and ambiguous `/` after `}` or ASI declaration boundaries (`ambiguous-slash`) are done (DECISIONS 53). Four package-scope resolver and builder gaps from the 2026-12-06 triage (batch B2: `X1` workspace root mocks, `F4` object `browser` fields, `F5` `${configDir}` in tsconfig `baseUrl`/`paths`, and `F9` multi-package `imports` targets) are done (DECISIONS 54). Symlinked configs, workspaces, `__mocks__` files, unfollowable symlink uncertainty, and root `index` probing (triage batch B3: F6, F7, F13) are done (DECISIONS 55). The `import.meta.glob` dialect fixes for leading-slash `base`, nested/wildcard braces and `[!…]` character-class negation are done in `resolveGlob` (DECISIONS 56), and collision-free canonical-JSON SHA-256 `g:glob:<digest>` keys (`trommel-static-5`) are done (DECISIONS 57).
  - **M1's criterion is met** when all six reviews are signed off, CI shows no unaccepted disagreement and no `open` entry, and every unsafe finding is fixed, the phantom-dependency fix included (spec §10). **It is met** (2026-12-12, DECISIONS 62): merging [#49](https://github.com/trommelci/trommel/pull/49) signed off the six final reviews; `check` exits 0 on all six with no disagreement, no `open` entry and every `accepted.json` empty; and every unsafe finding is fixed, with three gaps suspended to M2 by Ojas's call (§10 item 19, DECISIONS 59), which records have closed since (DECISIONS 68).
- ~~**T6:** a 10,000-file graph in under 30 s cold and under 3 s incremental.~~ Met on 2026-12-11 (DECISIONS 58). `bench/golden-graph.ts` measured the six golden-graph repositories. Their largest, prettier at 9,806 files, took 1,397 ms cold, 1,395 ms incremental and 500 ms to plan, as medians of 5. `bench/TARGETS.md`'s first amendment, committed before the numbers, says that "incremental" is a full rebuild while extraction is not cached. It is measured again once extraction is cached (architecture §3.2).
- ~~**Measure the probe-edge volume.**~~ Done on 2026-11-13: 84% of edges at 10,000 files. The answer, hub nodes, is built (§1.1 item 3, DECISIONS 32).
- **The open items from the kickoff brief, §7:**
  - Time each candidate's suite offline in the pinned container (R2 in CORPUS.md); none are timed so yet. hono, vuejs/core and excalidraw ran in WSL for T7 (DECISIONS 69).
  - Read the licenses of date-fns, maplibre and every NOASSERTION repository.
  - ~~Note anything that bears on the minimum Vitest and Jest versions (M2).~~ Settled on 2026-12-12 (DECISIONS 63): Vitest 3.0 is the floor, since the clones run 3.0 to 5.1 and 3.0's source has the custom provider API. Jest's floor is chosen after K1.

## 9. Recorded numbers

| What | Result | Where |
|---|---|---|
| `git ls-tree -r -t -z` on 10,000 files (541 trees) | 31.5 ms on its own; 57.6 ms including spawn and parse; index 3.0 ms; diff 0.0 ms for 1 file, 0.4 ms for 100 | `bench/results/2026-11-11-ls-tree-win32.json` |
| Import lexer over `node_modules` (2,699 files, 43.7 MB) | 32–34 MB/s; 6,862 imports, 60 of them non-literal; **0 files falsely uncertain** | `bench/results/2026-11-11-lex-win32.json` |
| Graph at 100,000 nodes and 999,950 edges | Build 1.6 s; reverse BFS 7.6–8.5 ms with every node reached | `bench/results/2026-11-11-graph-win32.json` |
| P10, Merkle descent against the naive diff | 10,000 random tree pairs, all equal | `packages/core/test/git/diff.test.ts` |
| Lexer, generative | 2,000 programs plus 3,000 arbitrary inputs | `packages/core/test/lex/lexer.test.ts` |
| P1, P3 and why-paths | 2,000 / 2,000 / 1,000 random graphs | `packages/core/test/graph/graph.test.ts` |
| Resolver evidence completeness | 400 repositories × 13 specifiers | `packages/core/test/resolve/resolver.test.ts` |
| T6: `trommel graph` cold, synthetic 10,000-file TS monorepo (42 MB) | **1.8 s** with hubs (target 30 s); 20,107 nodes, 145,041 edges, 1.11 MB SMAP map (7.07 MB as JSON); plan from it 0.09 s, or 0.24 s when a file is added (0.18 s and 0.36 s from the JSON map). Before hubs, the same day: 2.5 s, 106,388 nodes, 683,501 edges, 26.7 MB, plan 0.84 s | `bench/results/2026-11-15-static-graph-smap-win32.json`, `2026-11-14-static-graph-win32.json`, `…-before-hubs-win32.json` |
| T6 on the six golden-graph repositories, `trommel-static-6`, medians of 5 | prettier (9,806 files, 14,895 nodes, 83,038 edges): **1,397 ms cold, 1,395 ms incremental** (a full rebuild, TARGETS.md amendment of 2026-12-11), plan 500 ms. typescript-eslint 1,019 / 1,012 / 511 ms; es-toolkit 957 / 952 / 399; excalidraw 743 / 739 / 348; vuejs/core 575 / 585 / 318; hono 549 / 546 / 343. Every plan selects every test | `bench/results/2026-12-11-golden-graph-win32.json`, DECISIONS 58 |
| `trommel graph` cold on this repository at `f75e6ac` | 0.37 s; 514 nodes, 1,044 edges, 142 KB (before hubs: 1,466, 2,790, 263 KB) | `bench/results/2026-11-14-static-graph-trommel-win32.json` |
| Hubs against `main`'s planner, this repository's last 70 commits | Identical selections on all 70: 592 of 1,753 test-file runs | DECISIONS 32 |
| The lockfile cut-over against `main`'s planner, this repository's last 70 commits | Identical selections, why-paths and escalations on all 70: 728 of 2,337 test-file runs; each map differs only by the engine id | DECISIONS 37 |
| Static selection soundness | 2,000 random repository pairs; 20 hand mutants caught | `packages/core/test/select/plan.test.ts` |
| Lockfile soundness | 2,800 generated installs (pnpm, Berry `node-modules`, Plug'n'Play, classic yarn), packages requiring names they do not declare included; no miss tolerated since the lockfile node (before it, the two hoisting residuals of §11 were) | `packages/core/test/select/lockfile-soundness.test.ts`, DECISIONS 37 and 45 |
| The lockfile corpus check, six clones, a year of history each | 959 of 979 lockfile versions read (888 before the fixes of DECISIONS 40); 548 lockfile-only and dependency commits planned, 546 of them run every test, 520 of those as L1 at the root for an unreached package bump | `bench/results/2026-11-20-lockfile-corpus-win32.json`, DECISIONS 40 |
| The corpus check's fixes against `main`'s planner, this repository's last 70 commits | Identical selections, why-paths and escalations on all 70: 555 of 2,821 test-file runs | DECISIONS 40 |
| Records of four suites | unflagged: vuejs/core 184 of 184, hono 139 of 146, excalidraw 154 of 154, Trommel 73 of 96; could support a skip: 0, 132, 3 and 68 | `bench/results/2026-12-30-records-*.json`, DECISIONS 68 |
| The closure check | 550 unflagged records run with every tracked file overwritten that they lack; no miss | [bench/README.md](bench/README.md), DECISIONS 68 item 4 |
| T7, the cost of recording | missed: hono +65.2%, vuejs/core +54.5%, excalidraw +39.6%, Trommel +4.6%, target 25% | `bench/results/2026-12-30-record-overhead-*-linux.json`, DECISIONS 69 |

Measured on Windows 11, Ryzen AI 7 350, Node 26.4 and git 2.55, except the last three rows: they are from WSL on the same computer, with Node 24.21.0.

## 10. Decisions waiting on Ojas

1. The mirroring policy for the NOASSERTION and LGPL corpus repositories (§5.2).
2. Whether `trommel-gate` becomes a required check on `main`, which is a branch-protection setting.
3. ~~Which corpus repository day 9 should run on.~~ Answered 2026-11-12: honojs/hono, cloned with approval.
4. ~~The GitHub org for merge-queue dogfooding (roadmap day 0, needed by M6), and whether the corpus repo should live under it.~~ Answered 2026-11-14: `trommelci`, and the corpus repository moves there too (DECISIONS 30).
5. When to make the CLI's would-skips enforceable. Not before plans select by records (M3) and 4 clean shadow weeks (M7).

The review recommends an answer to each of 1, 2, 4 and 5 in its §4. In short: mirror baserow's reports privately now; require `trommel-gate` alongside `ci.yml`, not in its place; move to the org before M5; and enforce on evidence (about 300 faulty changes with no escape), not on a date.

**Added by the foundation review (2026-11-13).** Its §6 gives the context for each.

6. Whether an unparseable lockfile escalates to L3 only when it changes (the open day-9 reading). The review says yes.
7. Whether a collaborator is inside the threat model. It decides how strict the server's lane rules are.
8. Whether v1 supports a test matrix or one environment cell. This repository's `ci.yml` runs four cells; `trommel.yml` covers one.
9. ~~Whether a change to a module that no test reaches escalates by default, or is only reported until shadow data is in.~~ Answered 2026-11-14: it escalates by default, and `inputs.ignore` can exempt it (DECISIONS 29).
10. Whether Lite mode may enforce skips on GitHub's cache scoping alone, or only with a verified attestation of the map.
11. Which reading of K1 is the pre-registered one. The review proposes the pooled median, with no miss among at least 300 faulty changes. `bench/TARGETS.md` allows a dated amendment before the first measurement.
12. Two downloads of data that expires: the logs of failed attempts for the collector, and baserow's test reports.
13. Cloning the 15 replay candidates to time their suites (R2). Without it the M4 compute budget is a guess. Six are cloned (item 15), and three of those have run in WSL (DECISIONS 69).
14. Which of the review's remaining findings (M6, M8, L1–L7) to fix, and when. Answered for M6 and L2 on 2026-11-21: M1 fixes them, whether or not the golden-graph repositories exercise them (golden-graphs spec §2 and §8.1, DECISIONS 43). L1, L2 and L3 are fixed (DECISIONS 29, 57 and 32), and so are all four of M6's: `createRequire` (DECISIONS 41), a shadowed workspace package (DECISIONS 46), file kinds that are not lexed (DECISIONS 48) and `file:` links (DECISIONS 50). M8 and L4–L7 are still open.

**Added by the lockfile cut-over (2026-11-16, DECISIONS 37).**

15. ~~Cloning `honojs/hono` and `excalidraw/excalidraw` for the corpus check of the lockfile design's §9.4.~~ Answered 2026-11-20: cloned, with vuejs/core, toss/es-toolkit, prettier/prettier and typescript-eslint/typescript-eslint, for the check and the golden graphs (§12). The check is DECISIONS 40.
16. ~~Confirming rulings R9, R10 and R11, which decide the misses the lockfile soundness property tolerates. DECISIONS 37 states each.~~ Answered 2026-12-11 (DECISIONS 60): Ojas confirmed R10, the hoister's rule for provided peers. R9 and R11 are superseded by DECISIONS 45, after which the property tolerates no miss.
17. ~~Whether phantom dependencies (§11) stay a known gap. The whole-branch review found the gap, and nobody has decided it yet.~~ Answered 2026-11-20 and 2026-11-21: no. A phantom dependency is unsafe and blocks M1, and the fix is coarse and sound: one node per lockfile that every entry depends on, with an edge to every name node and a hash that covers those edges, so any change to the resolved lockfile reaches every test that reaches a package (golden-graphs spec §8.2, DECISIONS 43). It changes the engine id and gets its own short design and pull request. Built on 2026-12-07 (DECISIONS 45): the engine is `trommel-static-6`.

**Added by the lockfile corpus check (2026-11-20, DECISIONS 40).**

18. **Whether a bumped package that no test reaches should keep escalating the root (DECISIONS 29).** On the six clones it does for 520 of 548 dependency and lockfile-only commits, so nearly every real dependency bump runs everything. The packages are mostly dev tools (eslint plugins, vite, vitest's coverage, knip, nx, the Angular compiler), and the escalations name 80 to 1,937 distinct package nodes per repository. So per-repository `inputs.ignore` lists, the design's plan for the replay, would be long. One option is to stop escalating for an unreached package, which drops the protection against something outside the graph loading it, such as a runner plugin named only in the runner's config. The other is to keep the rule and accept run-all for bumps until plans select by records (M3). Nothing is blocked on it now; M4's replay is.
    - **The lockfile node does not answer it (DECISIONS 45, 2026-12-07).** Golden-graphs spec §8.2 expected this root escalation to stop firing, because every test that reaches a package now reaches the bumped one. It still fires: the planner judges an unmapped input without following the lockfile node, so every escalation is the one `trommel-static-4` gave, and a test in `plan.test.ts` holds it. Following the node would have decided this item by the way. For pnpm and yarn it would also not have stopped a version bump of a package the root declares and nothing imports, such as eslint: its root lookup changes, and the lockfile node does not point at lookups.

**Added by Ojas's rulings on DECISIONS 45 to 50 (2026-12-11, DECISIONS 59).**

19. ~~**Suspended to M2: three gaps where a runner's or a tool's config decides what loads.**~~ Decided by DECISIONS 68: no skip that rests on a record can miss one, because the record holds what decided the load or carries a flag. In a static plan, which never enforces, each can still leave a test out:
    - a third-party package that requires a workspace package's name it does not declare (DECISIONS 45). The only coarse fix found links every workspace name to its member's files. All 64 of this repository's test files reach the lockfile node, so nearly any edit to a workspace package would run all 64;
    - a Sass or Less load path, or a bundler alias in a stylesheet, that wins over the relative candidates and the lockfile (DECISIONS 48);
    - an alias that `trommel.config.json` does not declare, on a specifier that also resolves without it (DECISIONS 49).

    Each has fixtures, `gap-workspace`, `gap-stylesheet` and `gap-alias` under `packages/vitest/test/fixtures/`, and the cases of `packages/vitest/test/gaps.test.ts`.

## 11. Known gaps and limits in the merged code

These are honest limits, not bugs. Most err towards running more tests; the lockfile gaps below, and the three gaps of §10 item 19, can leave one out of a static plan. Records close those three (DECISIONS 68). Every fix on §8's list is done.

- **Lexer.** `typeof import('x')` in a type position counts as a dynamic import. JSX detection is a heuristic based on where an expression can start (`?.` keeps `regexOk` false so `?.<T>()` is not misread as JSX; in `.ts`/`.tsx`, same-line postfix `!` keeps `regexOk` false while line-initial `!` after ASI stays prefix). A would-be regex that reaches the end of its line is reinterpreted as division. When a `/` right after `}` or on a new line after an ASI-ended non-expression statement (`type`, `import`, `export ... from` / `export as namespace`, `declare`, uninitialized/typed `let`/`var`/`const`, function overload signature, `break`/`continue`/`debugger`) lexes as a same-line regex whose body swallows `'`, `"`, `` ` ``, `\b(?:import|require)\b`, or closes directly into `/*`, the lexer raises `ambiguous-slash` (DECISIONS 53). If ASI precedes an unpunctuated regex literal directly after an expression statement (`x\n/"/`), JS/TS would parse `/` as division on a valid expression, so expression continuations keep division with no false positive on multi-line divisions (`x // comment\n  / 2`).
  - Flow's `declare export … from` and `import typeof … from` read as runtime imports. They add edges and never remove one: a precision cost, seen only between prettier's format fixtures, which no runtime loads.
  - `import.meta.glob` with `caseSensitive: false` (or any non-`true` `caseSensitive`) folds ASCII letters and expands flat `{...}` alternatives up to 64 combinations; nested braces, wildcards in `{...}`, cross-case character ranges, unclosed brackets, or glob metacharacters in `base` fall back to `patterns: null` (uncertain). `import.meta.resolve`'s second `parent` argument stays ignored (Node ignores it without `--experimental-import-meta-resolve`), and nested `new URL(..., new URL(..., import.meta.url))` remains unrecorded (DECISIONS 26, 51).
  - `require` used as a value (including `module.require` as a value and `require.main.require`) gives a non-literal `require` record (`specifier: null`, making the file uncertain) rather than resolving alias bindings or `require.main` paths (DECISIONS 52).
  - **The JSX automatic runtime** (DECISIONS 44). A source named only in a runner config (Vite's `esbuild.jsxImportSource` or `oxc.jsx.importSource`, plugin-react's, Babel's or SWC's `importSource`) is not read: where the pragma, the tsconfig or `react` resolves, the file links that one instead. A record holds the runtime that was loaded, and flags the difference (DECISIONS 68 item 6). A runner set to parse `.ts` as TSX is outside the lexer. A precision cost: a `.tsx` or `.jsx` file without JSX, or under `jsx: preserve` or `@jsxRuntime classic`, gets the imports too, and where `react` is not installed it is uncertain (4 hono tests on every plan).
- **Resolver.**
  - **Exact JS paths with a TypeScript twin.** An import of `./foo.js` (or `.jsx`/`.mjs`/`.cjs`) when both `foo.js` and `foo.ts` are committed picks `foo.js` intentionally (DECISIONS 17), as Vite, Jest's defaults and Node do. A TypeScript-first loader such as `tsx` or `ts-node`'s ESM loader can pick `foo.ts` instead (DECISIONS 51).
  - **tsconfig.** Only the nearest `tsconfig.json` governs a file: no `references`, no `tsconfig.app.json` variants, and no `include`/`files` check. `${configDir}` is expanded to the leaf `tsconfig.json` directory in `baseUrl` and `paths`, and left unexpanded in `extends`, `outDir`, `include` and `rootDir`.
  - **Object `browser` fields.** Object-valued `browser` maps in `package.json` (both bare package overrides in the importer's package and relative file remappings inside the owning package) add their string targets alongside the Node/SSR targets under union semantics; `false` entries add no extra target.
  - **Aliases from runner configs** (Vite `resolve.alias`, Jest `moduleNameMapper`) are read only as `trommel.config.json`'s `aliases` declares them (DECISIONS 49). Sound without a config: an aliased import whose specifier resolves nowhere comes out `unresolved`, and so runs, and a glob pattern that is neither relative nor root-relative is uncertain. Not sound without one: a specifier that also resolves without the alias can land on another file than the alias names (vuejs/core's `vue`, now declared in its golden config). A record made through an undeclared alias is flagged, so no skip can rest on it (DECISIONS 68, §10 item 19). A declared alias adds edges and never removes one, so a static target that the runner overrides costs precision only. A Vite `customResolver`, an alias inside a plugin, and Sass or Less load paths (DECISIONS 48) are not covered by `aliases`.
  - **Symlinks.** A path below a symlinked directory, or a file symlink whose chain leads below a symlinked directory, outside the repository, to a directory or submodule, into a cycle, or past depth 8 is `unresolved` and marks the resolution `uncertain` (DECISIONS 55); relative in-repo file symlinks at config, workspace and `__mocks__` paths are followed up to depth 8.
  - **Workspaces.** The root package counts as a workspace member in the `workspaces` name map, for self-reference. It does so for every importer, even outside the root's package scope, where Node does no self-reference. That is a precision cost, not a gap: since DECISIONS 46 every bare import of a workspace or root name also has the edge of the lockfile's lookup, so the installed copy that Node loads there, as for prettier's `scripts/release/run.js`, is in the map too. With no lockfile such an import is uncertain.
  - **Globs (`import.meta.glob`).** `resolveGlob` normalizes leading-slash `base` against the importer's package root, expands nested, wildcard or path-segment `{…}` braces up to 256 expansions per pattern (unbalanced or oversized brace groups become `unsupported glob` and mark the file uncertain), and rewrites `[!…]` negation (at least one character after `!`) to `[^/…]` after path joining. Extglobs (`!(…)`, `+(…)`, `@(…)`, `*(…)`, `?(…)`) keep matching nothing, matching Vite's `noextglob: true` (triage decision D5). Dotfiles are matched like any other name (over-approximation).
- **Graph.** The build merges edges through a `Map` (1.6 s at 1M edges). A plan does not pay for it: it decodes the map into the graph (DECISIONS 34).
- **Static selection (day 9, DECISIONS 23–24).**
  - Every would-skip is unproven: anything a test reads through `fs` (fixtures, snapshots) is invisible statically. An unmapped input escalates its owning package (L1), which covers most of it: the package's own tests, and every test elsewhere that reaches the package (DECISIONS 29).
  - A lockfile bump of a package that no test imports, such as eslint, runs everything: the package belongs to the root. `inputs.ignore` can name its install location (`node_modules/eslint`), which in pnpm and yarn also matches its lockfile entries and its name node. Since the lockfile node (DECISIONS 45) that only exempts the escalation: every test that reaches any package still runs, through the lockfile node. An unreached glob escalates the packages of the files that entered or left it, and of the scripts that lead to it (DECISIONS 67).
    - **On real repositories this decides almost every dependency bump** (DECISIONS 40, §10 item 18). Of 548 lockfile-only and dependency commits in a year of six corpus repositories, 520 escalate the root this way, and 546 run every test.
    - The root lockfile itself never escalates as an unreached input, even when a script that names the root directory makes it a file node (DECISIONS 40): the `p:` nodes carry what the install reads.
  - An added module is not in the map, so it never counts as unreached (entry 24's exemption). Whatever starts to use it shows up as a change of its own.
  - The review's DECLARED edge from every test to its runner's package node is not built. A runner package that no test reaches escalates when it changes; one that tests import is reached through them.
  - Every test that reaches an uncertain file always runs, whether or not anything changed.
  - Global inputs are found by conventional names (`vitest.setup.*`, `jest.setup.*` and runner configs). A setup file with another name must be listed in `inputs.global`, or in the project's `configs`.
  - A project's `configs` (DECISIONS 67) is trusted, as `aliases` is: a runner file that the tests load and the list leaves out is unseen by them. A record reports the config, its imports and the setup files the runner loaded, but nothing compares the two yet.
  - A test that starts a script by path is not connected to it. When a file enters or leaves a glob that such a script leads to, the tests of the script's own package run; a test of another package that starts it is missed, as it is when the script itself changes (DECISIONS 29 and 67).
  - Nothing compares environments. The map and the static plan hold nothing about any machine (DECISIONS 28), and the check in the job that runs the test arrives with `trommel run` (M3). Until then a would-skip says nothing about the Node version or the OS, one more reason it stays unproven.
  - `env.track` in `trommel.config.json` is read by the recorder only, for a record's environment (DECISIONS 64). No plan uses it yet.
  - The map is a SMAP file of about 0.11 KB per file (1.11 MB at 10,000 files), and a plan decodes it in 0.05 s (DECISIONS 34). The decoder still builds the node and edge objects of `TrommelMap`, which the planner reads; a leaner model can wait for M3, when records reshape the planner. Extraction is not cached, so incremental builds are as slow as cold ones.
  - The cache key in `trommel.yml` does not name the map format. A cache saved before the cut-over holds only `map.json`, which reads as "no map" and runs everything once. The key layout of ADR-0021 is M3 work.
  - When any directory listing changed, a plan recomputes every `r:` and `c:` hub at the head (0.19 s at 10,000 files). Hubs are not yet limited to the directories that changed.
  - A probed directory's listing is part of its hub's hash, as its `d:` node was, so a file added to `src/d/` reruns the importers of `./d` even when no candidate changed (DECISIONS 32).
  - **Lockfiles** (DECISIONS 37 and 45; [design](docs/superpowers/specs/2026-11-15-pnpm-yarn-lockfiles-design.md) §6.4 and §6.7). Every would-skip of a static plan is unproven. Records, which see the file a test loaded, can narrow the lockfile node's cost below once plans select by them (M3).
    - ~~**Second-order hoisting moves.**~~ Covered since DECISIONS 45 for every test that reaches a package. In a hoisted install a package can move between `node_modules` folders because of a change two or more steps away, so that a file importing a name its workspace package does not declare, or an unmet Berry peer (rulings R9 and R11, superseded by DECISIONS 45, DECISIONS 60), loads another copy while no `p:` node on its own path changes. Such a test now reaches every entry through the lockfile node, so it runs on any lockfile change. The lockfile soundness property no longer tolerates these misses; before, it counted 4 in 700 runs of Berry's `node-modules` layout and 1 in classic yarn.
    - **What the lockfile soundness property still catches** (DECISIONS 60). Every edit it generates changes the resolved lockfile, and since DECISIONS 45 any such change selects every test that reaches a package. So it no longer catches a lookup that points a file at the wrong package, only one that leaves the file with no package at all. `model.test.ts` and the planner's example tests still catch a wrong lookup. Its installs skip packages that provide each other's peers in a cycle (ruling R10, confirmed).
    - ~~**Classic yarn's peers.**~~ The lockfile still records no peers, so they are no edges, but since DECISIONS 45 a test that reaches a package reaches its peer through the lockfile node.
    - ~~**Phantom dependencies**~~ (found by the whole-branch review; §10 item 17). Fixed on 2026-12-07 (DECISIONS 45): each lockfile has one node, `p:npm:#lockfile`, `p:pnpm:#lockfile` or `p:yarn:#lockfile`, that every entry and every npm install location depends on, with an edge to every name node (npm: every install location). One case is left: a third-party package that requires a workspace package's name it does not declare loads repository files, and the name node of a workspace link has no edge to them; a record holds them (DECISIONS 68, §10 item 19). The planner does not follow the lockfile node to decide unmapped inputs, so §10 item 18 is unchanged.
    - **The lockfile node's precision cost** (DECISIONS 45). Any change to the resolved lockfile reruns every test that reaches any package, which on the six golden repositories is every test. Under DECISIONS 29 nearly every real bump already ran everything (§10 item 18), so little is lost now. It takes in the name node's own cost: a bump of a `@vitest/*` package reran the tests that import a root-declared vitest, and now reruns those that reach any package.
    - bun lockfiles, pnpm other than 9.0, Berry other than 6, 8, 9 and 10, and npm v1 are unparseable, so any change to them runs everything (L3). Only root lockfiles are read. Since DECISIONS 47 a bare or `#` import below a directory that holds its own lockfile and is no workspace member makes its file uncertain, and the file depends on that lockfile, whatever its format: prettier's `scripts/release` and excalidraw's `dev-docs` (§8, item 8). That is coarse: such a file's tests always run, even where the nested project installs nothing, as in prettier's `scripts/tools/eslint-plugin-prettier-internal-rules`. A member's own lockfile is ignored, as the root's install ignores it; pnpm's `shared-workspace-lockfile=false`, which would read it, is in `.npmrc`, which Trommel does not read.
    - In a Berry lockfile, a descriptor that `resolutions` rewrote is unresolved and takes the name node (design §6.5). typescript-eslint's version-6 lockfile has 74 such references of 4,502 (typescript, `@types/node` and four more it pins).
  - **`trommel explain`** (DECISIONS 38) explains the static plan from a map and a head, not a recorded plan. Its "does not reach" and "is not in the map" are static reachability, so they say nothing about what a test reads through `fs`. A `--to` value such as `c:foo`, a Windows drive-relative path, is read as a node key.
  - Precision costs seen on hono:
    - A version bump in the root `package.json` reruns every test, because each file depends on its whole nearest `package.json`. Hashing only the fields that change module semantics (`type`, `exports`, `imports`, `main`, dependencies) would fix it.
    - A self-import whose `exports` point at build output (`dist/`) is unresolved, so it is uncertain.
    - `bun:` specifiers count as unknown virtual modules.
  - Precision cost seen on vuejs/core (DECISIONS 40): 97 to 196 of its 195 to 197 test files reach an uncertain file, so they run on every plan whatever changed.
- **Walking skeleton (day 10, DECISIONS 25).**
  - Every test runs twice on a PR, once in `ci.yml` and once in the shards, until shadow mode gives way to real skips.
  - Shards are split round-robin, not by duration.
  - The map is rebuilt from scratch on every push to `main`.
  - ADR-0021 now states the cache trust model: a fork or an untrusted author cannot replace the map. Its key layout, `cache-mode` and origin check are M3 work; `trommel.yml` still saves `trommel-map-<sha>` and restores by prefix.
  - The shards run exactly the plan's list, which comes from Trommel's own discovery. A test that Vitest would run and Trommel does not find runs only in `ci.yml`. Keep `ci.yml` required until `trommel run` reconciles with the runner (ADR-0004).
  - A directory named by `new URL(…, import.meta.url)` depends on every file below it (DECISIONS 26). In a global input, a URL that names the repository root would select every test on any change, so this repository uses `import.meta.dirname`.
- **Collector.** See §5.4. The backlog has been clear since run 10 on 2026-11-19, and all 25 repositories have had all 87 days since run 11, the day after (§5.3).
- **Golden graphs** (DECISIONS 43, the six reviews).
  - **The oracle links every workspace member, and a linked root, for the whole repository,** a superset of what any install links. So the check cannot show a workspace or root name that a nearer installed copy shadows for some importer (M6, probe 6). The summary's `shadowedWorkspaces` counts the workspace and root names that the lockfile also installs as a copy: hono 1, prettier 1 and typescript-eslint 7. Since DECISIONS 46 that is no gap, because each bare import of such a name also has the edge of the lockfile's lookup: the count only says where a review looks.
  - **Would-skips that static analysis cannot see by design.** The reviews found tests that hand a repository path to a tool, read files through `fs`, a browser or a spawned process, or build and install a package at run time. None is an import kind the engine models. They did not block M1 (spec §2): each such skip is labelled unproven, and a record of the test holds what it read or is flagged.
    - Live today, because nothing forces these tests: hono's `runtime-tests/workerd/index.test.ts`, `adapters/cloudflare-workers/test/websocket.test.ts` and `build/jsx-types.test.ts`, which hand a path to wrangler or tsc; and es-toolkit's `tests/check-dist.spec.ts`, which builds, packs and installs the package.
    - Hidden today, because every test there reaches an uncertain file: excalidraw's reads of `vercel.json`, fixtures and snapshots; vuejs/core's 11 e2e tests, which load `dist/vue.global.js` and HTML pages; prettier's 1,510 format tests, which read their fixtures and snapshots, 54 integration tests that run the CLI, and `tests/dts/unit/run.js`, which runs TypeScript; typescript-eslint's 12 integration tests, which pack, install and lint the packages, its fixture and snapshot tests, typed linting over `tests/fixtures`, and `tools/scripts/native-preview-pin.test.mts`, which reads four files that pin one version (added 2026-12-06).
  - **The default `inputs.ignore` can exempt a test input** (corrected 2026-12-06). An exempt file escalates nothing, so DECISIONS 29's backstop does not catch an edit to it.
    - typescript-eslint: `**/*.md` exempts `packages/integration-tests/fixtures/markdown/Doc.md`, which `tests/markdown.test.ts` lints. `docs/**` exempts `docs/packages/Parser.mdx`, which `tools/scripts/native-preview-pin.test.mts` reads. Today only uncertainty runs these tests: `pack-packages.ts`'s for the integration tests, and the setup files' for the pin test.
    - Freeing the pin test from the setup files, as the typescript-eslint review's precision cost 1 suggests, makes its would-skip live. That covers an edit to `Parser.mdx`, and one to `packages/typescript-estree/src/native/checkNativeVersion.ts`, which 8 other tests reach.
    - prettier: `**/*.md` would exempt 315 format and CLI fixtures under `tests/`, but today every prettier test reaches every file, so the exemption never applies.
- **Files that an import loads and the engine does not lex** (DECISIONS 48). What stays a limit:
  - A file that only a URL names (`new URL(…)`, a stylesheet's `url()`) is data that the code reads: an edge, never uncertain. What the code then does with it is as invisible as any `fs` read.
  - Sass load paths, Less `paths` and bundler aliases in a stylesheet are runner config, like the runner aliases above: a bare-looking stylesheet specifier tries the relative candidates, then the lockfile, and a configured load path that would win is not seen by the static map. A record sees it (DECISIONS 68).
  - Tailwind's `@source` and v3's `content` globs read files as text to build CSS; they are not followed.
  - Precision costs: a `?raw` or `?url` import of a `.md`, `.html` or other code-kind file is uncertain, though Vite reads it as text (vuejs/core's playground has two). A `.wasm` file an import loads is uncertain, since the ES module integration resolves its imports.
- **Nested project lockfiles** (DECISIONS 47). A file below a nested project always runs its tests, even where the project installs nothing, and a tsconfig `paths` alias below one counts as bare. pnpm's `shared-workspace-lockfile=false`, set in `.npmrc`, which Trommel does not read, gives each member its own lockfile, which the rule ignores; a change to such a lockfile escalates the member's package (DECISIONS 29), since the planner exempts only the root's lockfile names. Ojas confirmed the rule on 2026-12-11 (DECISIONS 59). The candidate fix for M4 keeps the file's edge to the project's lockfiles and drops the uncertainty, so its tests run only when such a lockfile changes.
- **`file:`, `link:` and `portal:` dependencies** (DECISIONS 50). The links are a superset over importers: an importer that does not declare the name also follows the directory. The classic yarn reader still refuses a `file:` entry, so such a lockfile is unparseable (L3).
- **Found by the foundation review, all fixed now** (its M6; DECISIONS 27): L1 by DECISIONS 29, L2 by DECISIONS 57, L3 by DECISIONS 32, the `createRequire` part of M6 by DECISIONS 41, its file kinds that are not lexed by DECISIONS 48, its shadowed workspace package by DECISIONS 46 and its `file:` links by DECISIONS 50. Ojas decided on 2026-11-21 that M1 fixes each of them (DECISIONS 43, golden-graphs spec §8.1). What stays a limit of those fixes is in their own bullets of this section.
  - `createRequire` (M6) is closed for the shapes of DECISIONS 41, but approximate beyond them: a typed binding, a destructuring, a re-export or any other reference gives a non-literal record (the file is uncertain), and a base other than `import.meta.url`, `import.meta.filename` or `__filename` gives no literal. Names are file-wide. This coarse rule is a precision cost: any other use of the identifier `createRequire`, such as an object key, a property or a variable name, makes its file uncertain. It made no file uncertain on its own on the six (each review), and one in this repository, `tools/golden/src/patterns.ts`, until its field was renamed (DECISIONS 43).
- **Recorder** (DECISIONS 66). A flagged record is kept, and is never evidence for a skip, so a flag costs precision only.
  - **What flags a record:**
    - a test that starts a child process: `subprocess`;
    - a test or plugin that loads a native addon, `node:sqlite`, `node:wasi` or `node:ffi`, and a bundler build in the main process: `native-read` (item 17). Tailwind 4 and Lightning CSS flag every record that way;
    - a repository file that Node loads natively, unless something recorded explains it: `unexplained-load`. The recorder's own files are explained, and are in each of Trommel's own records (item 18);
    - a loader registered with `module.register`, Node's file functions taken from `process.binding`, and a worker whose environment replaces `NODE_OPTIONS`: `native-read` (item 19);
    - `typecheck.build`, whose checker cannot be told from another child: `subprocess`, on every record (item 20);
    - a run whose start-up preloads other code, with `--require`, a loader or `--env-file`: `preload-missing`, on every record;
    - under `--project`, a project left out that has a configuration file of its own: `native-read`, on every record.
  - **What puts every module in every record:** no `node_modules` at the configuration file or above it, as in a Yarn Plug'n'Play project. Vite then writes its bundled configuration beside the file, and after a write under the root no read of a module counts as the runner's own (DECISIONS 64 item 3).
  - **What makes a record change often:** Vitest's search for test files lists every folder its patterns reach, and those listings are in every record. Adding or removing a file in one changes them all (item 20; M4).
  - **What makes records large:** a plugin that reads many modules itself, `?raw` and inlined assets, and every `tsconfig.json` a run looked up, which is in all its records.
  - **What keeps an unflagged record from supporting a skip:** an uncertain file anywhere in its closure, even one the test never ran. No record of vuejs/core could support a skip, and 3 of excalidraw's 154 could (DECISIONS 68 item 6; M4).
  - **The pools `vmThreads` and `vmForks`** flag every record on Vitest 5.1.0, for a script of Vitest's own (DECISIONS 68 item 6; M4).
  - **Versions.** Tested on 3.0.6, 4.1.11 and 5.1.0, with Vite 6.2.0 and 8.3.8; hono's suite ran on 5.0.1. Records made on Vitest 4 and 5 clear no cause (item 1). A Vitest major above 5 is treated as 5, and a Vite major with no adapter neither wraps resolutions nor clears causes. A prerelease Vitest, and 4.0 before 4.0.11, get Vitest's module cache turned off only once the provider has started; neither was run.
  - **What it cannot see,** all in code that reaches into Vite or Vitest:
    - a plugin that follows a module node's `importers` or `importedModules` to another module's code;
    - a Vite server or a project added after the provider's `initialize`;
    - a module runner whose cache is cleared before the run ends;
    - a plugin that asks Vitest which test files it found, and uses what that says about a folder git ignores (item 20).
  - **An interrupted run** may leave its temporary folder behind.
  - **Not run:** a project with a real Vue, React or Svelte plugin, Yarn's Plug'n'Play, and a whole suite on macOS or on Node 22, where only the recorder's own tests run, in CI. The open-source suites ran on Node 24 in WSL, with pnpm and classic Yarn, and none of them uses such a plugin.
- **Docs that still owe updates:**
  - architecture §3.1 on `generated` files and §3.10 on the enforcement gate, and `bench/TARGETS.md` on K1. The review recommends changes (M7, M8), and they wait on Ojas (§10).

## 12. Environment notes (Windows host)

- **Shells.** PowerShell 5.1 is the default; it has no `&&`, and paths over 260 characters fail. Git Bash is available and handles both better.
  - In Git Bash, `python3` is the Microsoft Store stub and **hangs** waiting for input, so script with Node instead.
  - Long heredocs that mix quote styles can fail to parse in Git Bash. Write the script to a temporary `.cjs` file and run it with `node`.
- **TypeScript 6.0.3 is pinned.** `typescript@latest` is 7.0.2, but typescript-eslint 8.72 needs TypeScript below 6.1 (DECISIONS 2).
- **`erasableSyntaxOnly`.** No enums, namespaces or constructor parameter properties. Relative imports use `.ts` extensions, and types use `import type`.
- **`@types/node` 22.** Don't use Node APIs newer than 22, which is the CLI floor.
- **ESLint `--fix`** can leave a constant unused after rewriting a regex into `startsWith`. Re-run lint.
- **Fixtures.**
  - Fixtures live under `**/fixtures/**`. tsc and Vitest skip them, and ESLint ignores them.
  - Name byte-exact fixtures `*.crlf.*`, so `.gitattributes` keeps their CRLF bytes.
  - Resolver fixtures declare symlinks in `_symlinks.json` and expectations in `_expected.json`.
- **Line endings.** `* text=auto eol=lf` keeps the working tree LF even with `core.autocrlf=true`.
- **Git worktrees.** A worktree under `.claude/worktrees/` has no `node_modules` of its own, so `@trommel/core` resolves to the main checkout's sources, not the worktree's. Link the worktree's packages into its own `node_modules/@trommel/` (directory junctions, no download) and delete `node_modules/.vitest-cache`, or tests and the CLI run stale code. PowerShell's `New-Item -ItemType Junction` does it; `mklink` is awkward to quote from Git Bash.
- **Credentials.** `gh` is authenticated as `ojassug`.
- **Corpus clones** (approved 2026-11-20) are at `~/Projects/trommel-clones`, beside the main checkout, one folder per repository, `<owner>__<name>`. They are full clones with no checkout: Trommel reads git objects, never a working tree. HEADs at cloning: hono `75ff8e3e`, excalidraw `2c3dcc06`, vuejs/core `7de9e41b6`, es-toolkit `24e7a7b8`, prettier `ed0887e1b`, typescript-eslint `c4bddb15e`. Read them only through git and pass their paths as arguments; never run their scripts or install their dependencies. `results/` beside them holds the raw output of DECISIONS 40's corpus check.
- **Vitest versions for the recorder's tests** are at `~/Projects/trommel-spike`: `v3` holds Vitest 3.0.6 and `v4` 4.1.11, each with its own `node_modules`, and the repository itself has 5.1.0. The other folders hold the spike's probes and their output (`docs/research/2026-12-19-m2-recorder-spike.md`).
- **The open-source suites** of M2 are in WSL, in `~/trommel-m2`: Node 24.21.0, both versions of pnpm, the three checkouts with their dependencies, a checkout of Trommel, copies for the closure check and every recording. [bench/RECORDING.md](bench/RECORDING.md) says how it was made. `rm -rf ~/trommel-m2` removes all of it. Whether it stays for M3 is open.
- **Scratch scripts are not in the repo:** the vetting and survey scripts behind CORPUS.md, and the hand-mutation helper.
  - The method is described in CORPUS.md and in the PR descriptions of #2 and #4–#7.
  - Committing the vetting script as `tools/corpus/src/vet.ts` would make CORPUS.md reproducible.

## 13. Where decisions are recorded

[DECISIONS.md](DECISIONS.md):

| Entry | Topic |
|---|---|
| 1 | Kickoff, with the 7 doc gaps |
| 2 | TypeScript 6.0, not 7.0 |
| 3 | Source-first workspace packages |
| 4 | Placeholder names |
| 5 | Exact pins |
| 6 | Zero-dependency check scope |
| 7 | DCO scope |
| 8 | Seeded property tests |
| 9 | `GITHUB_TOKEN` for the collector |
| 10 | Collector design |
| 11 | Corpus storage |
| 12 | Snapshot diff semantics |
| 13 | ls-tree cost |
| 14 | The lexer |
| 15 | Lexer throughput |
| 16 | The graph, with the SMAP provenance question |
| 17 | Module resolution |
| 18 | npm lockfiles |
| 19 | The first session hand-over |
| 20 | This document |
| 21 | Collector budget |
| 22 | Race-proof corpus publishing |
| 23 | The static graph and the M1 map |
| 24 | Static selection and CLI v0 |
| 25 | The walking skeleton in CI |
| 26 | Directory URLs as dependencies |
| 27 | The foundation review and the seven ADR corrections |
| 28 | The environment out of the static map, engine `trommel-static-2`, the golden map |
| 29 | Unmapped inputs follow the graph; unreached changed nodes escalate; the owning package is a workspace member |
| 30 | The name is Trommel: every identifier renamed, the `trommelci` org, the trademark screen |
| 31 | The roadmap has no dates or commit budgets: a milestone is done when its exit criteria are met |
| 32 | Resolution hubs `r:` and `c:`, engine `trommel-static-3`; the package-root lookup recorded (review L3) |
| 33 | The SMAP v0 codec: container, snapshot layer and static layer; which hashes are stored; unpaired surrogates; the engine id stays |
| 34 | The cut-over: the map on disk is SMAP; the JSON reader removed; the 70-commit replay; SMAP numbers at 10,000 files |
| 35 | The external review of SMAP v0: the section count checked before use, two clarifications in the specification, lint ignores `.claude/` and `.superpowers/` |
| 36 | The pnpm and yarn lockfile readers: a strict YAML subset, the resolved model, three readers with no caller yet, 78 hand mutants |
| 37 | The lockfile cut-over: one `Lockfile` interface, SMAP kinds 3 to 5, engine `trommel-static-4`, the planner on every format, the soundness property and its residuals (rulings R9 to R11), the 70-commit replay, the corpus check still to run |
| 38 | `trommel explain`: the static plan's decision for one test, never recomputed; `forwardTree` paths with the plan's own for the seed it names; `--to`, with key-shaped values read as keys; the default map at the repository root; paths through short names and links; text by default, `--json` canonical; exit codes |
| 39 | Artifact downloads follow a moved repository's redirect: any redirect status, the token kept within the API's origin and never sent off it, at most three redirects within the API |
| 40 | The lockfile corpus check on six clones; the root lockfile no unreached input; Berry `__metadata` 6 and 9 read; the engine stays `trommel-static-4`; nearly every real dependency bump still runs everything under entry 29 |
| 41 | `createRequire` under any name gives records: chained calls, bound names, escapes as non-literal records, literals only for the file's own base; the engine stays `trommel-static-4` |
| 42 | A `new URL(…, import.meta.url)` with a computed path is a non-literal record; every comma at the call's depth is tried; the engine stays `trommel-static-4` |
| 43 | Golden graphs: the bar, item 17 answered (phantom dependencies fixed coarse and sound), the foundation review's known gaps fixed in M1, approach A, the spec's own calls, `tools/golden` (pins, golden commit, oracle, five checks, accepted classes, summaries, commands), the six summaries, Task 10's triage and its one `open` entry, the fixes M1 waits for |
| 44 | The imports that the JSX automatic runtime adds: which files, which sources (pragmas, tsconfig `jsxImportSource`, `react`), an unresolved source is uncertain, the engine stays `trommel-static-5` |
| 45 | Phantom dependencies: one lockfile node per lockfile, its key, edges and hash; the planner judges unmapped inputs without it, so §10 item 18 is unchanged (spec §8.2 corrected); `inputs.ignore` now only exempts escalations; the stricter soundness property; es-toolkit's Finding 2 fixed; engine `trommel-static-6` |
| 46 | A bare import of a workspace or root name also gets the edge of the lockfile's lookup; the root claim stays a superset; no lockfile is uncertain; engine `trommel-static-6`; prettier's `open` entry closed |
| 47 | Nested project lockfiles: below a directory that holds a lockfile and is neither the root nor a workspace member, a bare or `#` import that is no builtin makes its file uncertain and links that lockfile; a member's own lockfile is ignored; prettier's stale `open` entry removed; no engine change beyond entry 45 |
| 48 | A file that an import loads and the engine does not lex: data is a dependency by its bytes, a stylesheet is scanned and what it loads followed to every candidate, anything else gets a `u:` node of its own; no engine change of its own, and it ships under entries 45 and 46's `trommel-static-6` |
| 49 | Runner aliases that `trommel.config.json` declares (`aliases`: a prefix or a regex, to a repository path or a package): resolved on top of each record's own resolution; a glob pattern that needs an undeclared alias is uncertain; vuejs/core's golden config mirrors its 15 aliases; no engine change of its own, and it ships under entries 45 and 46's `trommel-static-6` |
| 50 | A `file:`, `link:` or `portal:` dependency is followed to its directory, from declarations and `Lockfile.links`; a tarball is a target; outside the repository is uncertain; the engine stays `trommel-static-6` |
| 51 | Lexer call forms (`<T>`, `vitest`, `?.`, ASI blocks, `require.resolve` 2nd arg, `dontMock`/`deepUnmock`/`unstable_mockModule`) and `import.meta.glob` `caseSensitive: false` |
| 52 | `require` used as a value (`const r = require`, `foo(require)`, `load = require`, `module.require`, `require.main.require`) emits a non-literal `require` record (closes §8 item 6) |
| 53 | Postfix `!` regex state in `.ts`/`.tsx` and `ambiguous-slash` across `}` and ASI declaration boundaries |
| 54 | Resolver package scope: `X1` workspace root mocks, `F4` object `browser` overrides, `F5` `${configDir}` in tsconfig `baseUrl`/`paths`, `F9` multi-package `imports` targets |
| 55 | Resolver symlinks (`followFile`, unfollowable uncertainty in `probe` & config/mocks) and root `index` probing (`joinPath`) |
| 56 | `import.meta.glob` dialect normalization in `resolveGlob`: leading-slash `base` against package root, nested/wildcard brace expansion, post-`joinPath` `[!…]` negation |
| 57 | Collision-free canonical-JSON SHA-256 `g:glob:<digest>` keys (`globKey`) across `resolveGlob` and `resolveUrl`, bumping `ENGINE` to `trommel-static-5` (closes L2 / §8 item 4) |
| 58 | T6 measured on the six golden-graph repositories: `bench/golden-graph.ts`, TARGETS.md's first amendment ("incremental" is a full rebuild while extraction is not cached), prettier 1.4 s cold and incremental; T6 met |
| 59 | Ojas's rulings of 2026-12-11: entry 47 confirmed, its edge-only alternative left to M4; three gaps where config decides what loads (entries 45, 48 and 49) suspended to M2 (§10 item 19) |
| 60 | Ojas's rulings of 2026-12-11, continued: entries 46 and 50 and ruling R10 confirmed, each with the alternatives weighed; rulings R9 and R11 superseded by entry 45; the lockfile soundness property no longer catches a lookup to the wrong package |
| 61 | Ojas's rulings of 2026-12-11, last: the designs of entries 45, 48 and 49 confirmed, each with the alternatives weighed; no ruling on entries 45 to 50 is left |
| 62 | M1's golden-graph criterion met, by the merge of its pull request ([#49](https://github.com/trommelci/trommel/pull/49), 2026-12-12): the six reviews' final passes, the deferred notes triaged (5 fixed, 4 to M4, the rest decided), the golden-graphs plan closed; every M1 exit criterion of roadmap §1 met |
| 63 | M2's design: Vitest only, from 3.0, with Jest after K1; the open-source suites run locally in WSL and the replay container stays in M4; the recorder is a Vitest custom coverage provider with a start-up preload in `NODE_OPTIONS`; a record may clear a `u:` node's causes that say which imports a file has, never those that say where an import resolves |
| 64 | The record contract: the records file `trommel-records-1`, environment components, scopes, the `runner-config` digest, evidence time, mapping (hashes from S, package files to install locations or name nodes, outputs, disagreements with S), resolution pairs and clearing, the closure and `sources`, flag details, the merge |
| 65 | `main` rewritten once with `git filter-repo`, to drop co-author trailers: trees, authors and dates unchanged, quoted hashes translated, old branches rebased `--onto`; `main` is not rewritten again |
| 66 | The Vitest recorder: the spike on Vitest 3.0.6, 4.1.11 and 5.1.0; isolation and clearing per major (clearing off on 4 and 5); Vitest's module cache off while recording; the wrapped `resolveId`; one coverage session per worker; where the hooks run and the preload first in `NODE_OPTIONS`; bookkeeping; the main-process stat rule, and no `.git` rule; allowed children; `t` from `process.hrtime` (amends entry 64) |
| 67 | `projects[].configs` names the runner files a project's tests run with; a project without it depends on every runner config, as before; an unreached glob escalates the packages of the files that entered or left it and of the scripts that lead to it, not the root (amends entries 24 and 29) |
| 68 | The three gaps of M1 (§10 item 19) closed for records; what chose a file that a package loads by name, or that an import did not find, is in the record; code made from a string flags nothing; the closure check; what the recordings of vuejs/core, hono, excalidraw and Trommel found, and what stays flagged for M4 (amends entries 64 and 66) |
| 69 | T7 is missed: recording adds 4.6% to 65.2%, against 25%; binary coverage stays the default, no cheaper capture mode replaces it, and the published bundle holds the recorder as JavaScript |

**Status of the kickoff doc gaps** (DECISIONS 1):

| Gap | Status |
|---|---|
| 1. No safe skips in M1; CLI flags differ | Resolved on day 9 (24): `--static` is shadow only, would-skips are labelled unproven, `--shadow` is an alias |
| 2. `import type` and missing import forms | Resolved by the lexer (14) |
| 3. Where the resolver probes | Resolved: git's view (17) |
| 4. Runners order candidates differently | Resolved: the union (17) |
| 5. Zero-dependency scope | Resolved (6) |
| 6. The §9.8 candidates aren't a replay set | First-pass vetting done; R2 timing **open** |
| 7. Stale hand-over note | Noted (1) |
