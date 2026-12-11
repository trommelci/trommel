# T6 on the golden-graph repositories: design

- **Written:** 2026-12-11, at `main` = `35f3633` (#44 merged; engine `trommel-static-6`).
- **Status:** approved by Ojas on 2026-12-11. A short design: it refreshes [golden-graphs spec](2026-11-21-golden-graphs-design.md) §11 and its plan's Task 13 against today's `main`, and records the calls made since. The plan is [docs/superpowers/plans/2026-12-11-t6-golden-graphs.md](../plans/2026-12-11-t6-golden-graphs.md). Built on `claude/m1-task-13-planning-297ec0` (DECISIONS 58): T6 is met. The build made two calls this design did not: the edited file may be one that every test reaches through the global inputs, such as a runner config, as it is in all six; and `trommel.dirty` ignores untracked files.
- **Decided already, and not reopened here:** what T6 asks, and that it is measured on the six golden repositories (bench/TARGETS.md); "incremental" is the map of a commit one edit after the pin, a full rebuild while extraction is not cached, and the edit appends a comment line to the lexed file with the most dependents (spec §11, DECISIONS 43); timing runs apart from correctness (TARGETS.md protocol, architecture §7.3).

## Intent

T6 is a 10,000-file TypeScript repository's static graph in under 30 s cold and under 3 s incremental. M1 cannot close until it is measured on the golden-graph repositories. Apart from the final sign-off of the six reviews, it is the last open piece of M1 (HANDOFF §1, worklist item 2).

**Evidence before the build.** On 2026-12-11, with the default config rather than the golden one, a fresh `trommel graph --rev <pin> --out <file>` took 1.33 to 1.44 s of wall time on prettier (9,805 files, 6,057 lexed, 14,894 nodes, 82,935 edges, 1,515 tests) and 0.99 s on typescript-eslint (7,399 files). T6 is not at risk. "Incremental" passes only because a full rebuild is that fast, and the dated note in TARGETS.md says so plainly.

## Goals, non-goals, anti-goals

**Goals.**
1. `bench/golden-graph.ts` times, for each of the six, the cold map of the golden commit, the map one edit later, and the plan from the pin's map to the edit, each the median of five fresh processes.
2. The results are committed under `bench/results/`, with a row per repository in `bench/README.md`, reported against T6's original targets, misses included.
3. A dated amendment in `bench/TARGETS.md`, committed before the first numbers, defines "incremental" as above.
4. HANDOFF, DECISIONS, the golden-graphs spec's status line and the roadmap's progress line record T6 in the same pull request.

**Non-goals.**
- An extraction cache that would make "incremental" incremental. Architecture §3.2 and DECISIONS 15 cache extraction by (blob OID, extractor version), but nothing has built it yet, and M1 does not need it to meet T6.
- Timing in CI, or on Linux.
- Any change to `bench/static-graph.ts` and its synthetic 10,000-file repository.

**Anti-goals.**
- A bench that downloads anything, or writes to the clones at `~/Projects/trommel-clones`.
- A number reported for a tree that does not match its pin (TARGETS.md's refusal rules).
- An "incremental" edit that changes the graph's structure, so that the second build does different work than a file edit would.
- Editing TARGETS.md's targets. Only a dated amendment is allowed, before the measurement it governs.

## Approaches

| | Approach | Verdict |
|---|---|---|
| **A, picked** | **Spec §11 as written:** a bench script over the verified golden cache, three timed CLI processes per run | Meets the goal with what exists, and keeps timing apart from the check |
| B | Build an extraction cache first, so "incremental" re-lexes only changed blobs | A new cache, with its own soundness questions, that T6 does not need: a full rebuild is already under 3 s |
| C | Time T6 inside `golden.yml` | Breaks the rule that timing runs apart from correctness, and CI runners are too noisy for a pre-registered target |

## The design

1. **The command:** `node bench/golden-graph.ts [--cache <dir>] [--runs <n>]`, by default `.trommel/golden` and 5. It reads the pins from `tools/golden/repos.json` and each golden config from `tools/golden/repos/<owner>__<name>/trommel.config.json`.
2. **No downloads (my call).** It finds each tree with `verifyPin`, never `fetchPin`. A missing or unverified tree stops the run with exit status 2 and a message naming the repository and `node tools/golden/src/main.ts fetch --from ~/Projects/trommel-clones`. The cache is tool-owned; the bench adds objects to it (the golden commit, the edit commit), as `check` already does, and never touches a clone.
3. **The golden commit** comes from `goldenCommit`, so its id is the one `check` uses.
4. **The edit (my call on two details).** The edited file is the lexed file that is **not uncertain** and that the most **tests** reach by `reverseReach` on the golden map. Ties go to the path that sorts first under JavaScript's `<`, as `tools/golden/src/summary.ts` sorts. An uncertain file is skipped because appending to a file that ends inside an unterminated construct need not be a plain content change. The edit appends `\n// trommel-golden edit\n`, keeps the file's mode, and is committed on top of the golden commit with a fixed author, committer and date, so its id is the same on every machine.
5. **The structure check (my call).** The edit's map must have the same node keys and the same edges as the golden map, and so the same counts, else the run stops with exit status 2. Only node hashes may differ.
6. **The timings.** Each is a fresh `node packages/cli/src/main.ts` process, run in the cache repository, with no `GIT_` variables and no `GITHUB_OUTPUT` or `GITHUB_STEP_SUMMARY`:
   - **cold:** `graph --rev <golden> --out <tmp>`;
   - **incremental:** `graph --rev <edit> --out <tmp>`;
   - **plan:** `plan --mode shadow --static --map <dir holding the golden map.smap> --head <edit>`.
   A run is one of each, and the report gives the median of the runs for each.
7. **The output (my call).** Canonical JSON, as `bench/static-graph.ts` writes it: `benchmark`, `environment` (node, os, cpu, git), `engine` (`ENGINE` from `@trommel/core`), `trommel` (the `HEAD` commit of this repository and whether its tree is dirty), `runs`, and `repos`, keyed by repository name. Each repository keeps the plan's fields, `files`, `coldMs`, `incrementalMs`, `planMs` and `runs`, and adds `golden`, `edit`, `editedFile`, `lexedFiles`, `nodes`, `edges`, `tests`, `uncertainFiles`, `mapBytes`, the edited file's `testsReaching`, and the plan's `selected` test count.
8. **The documents** land in the same pull request: the TARGETS.md amendment in its own commit before the results; `bench/README.md`; HANDOFF's header, §1, its worklist, §8 and §9; the next free DECISIONS number after fetching `origin/main` (58 on 2026-12-11), with T6's evidence; the golden-graphs spec's status line; and the roadmap's progress line.

## Left to the builder

Argument parsing; how the golden map is loaded for the reverse reach (decoding the SMAP file the cold run wrote, or the CLI's JSON); how the edit's tree is written (a temporary index or nested `mktree`); the order of runs within a repository; and the README row's columns.
