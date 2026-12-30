# Pre-registered targets

**Registered 2026-11-11, before any measurement.**
- Targets are not edited after the first measurement. A change goes into the dated Amendments section below with its reason.
- Results are always reported against the original targets, including misses.

## Definitions
- **Flaky failure:** a failure that does not reproduce in at least one of 3 reruns at the same commit and environment.
- **Faulty change:** a commit or PR whose full suite has at least one non-flaky failure. Ground truth comes from re-executing the full suite and, to get enough faulty changes, from mutants seeded into changed functions.
- **Change-level miss rate:** the share of faulty changes where Trommel's selection includes none of the failing tests.
- **Test-level recall:** the share of failing tests that Trommel's selection includes.
- **Savings:** Σ duration of skipped test files ÷ Σ duration of all test files, per run. Reported as the median over runs, per repo and pooled.
- **Escape (production):** a skipped test that would have failed non-flakily. It is measured by shadow mode, audit sampling (Clopper–Pearson 95% upper bound) and nightly full runs. Definitions are in [../docs/architecture.md](../docs/architecture.md) §3.10.

## Targets
| ID | Metric | Target | Measured in | First milestone |
|---|---|---|---|---|
| T1 | Median test-minutes saved at ≤1% change-level miss rate (safe mode) | ≥ 50% | Replay corpus, per repo and pooled | M4 |
| T2 | Selection latency, CLI start to plan available in CI | p95 ≤ 5 s (server side ≤ 1.5 s at 10k files) | Dogfood + synthetic 1k/10k/100k-file repos | M3 (local), M5 (server) |
| T3 | Quarantine precision against rerun ground truth | ≥ 0.9 (recall reported) | JS corpus reruns; IDoFT/FlaPy Python after M8 | M7 |
| T4 | Ingest throughput on a laptop | ≥ 10k results/s sustained | Streaming parse + COPY benchmark | M6 |
| T5 | Cross-tenant access under isolation fuzzing | 0 leaks in ≥ 10⁵ generated requests per release | API, DB and WebSocket fuzzers | M8 |
| T6 | Static graph build, 10k-file TS repo | < 30 s cold, < 3 s incremental | Golden-graph repos | M1 |
| T7 | Record-mode overhead vs plain run (Vitest, Jest) | ≤ 25% wall time | Dogfood + 3 OSS repos | M2 |
| T8 | CI failures caused by Trommel itself under chaos (server down, timeouts, 5xx) | 0 | Chaos suite | M5 |

## Kill criterion
- **K1 (end of M4):** if replay shows less than 30% median savings at ≤1% change-level miss rate on at least 5 repos, Trommel pivots to a flake-ledger-first product. See [../docs/roadmap.md](../docs/roadmap.md) §2.

## Protocol
- **Corpus.**
  - At least 8 repos (at least 5 for the kill gate) with at least 200 historical commits or PRs each, re-executed in pinned containers.
  - Selection criteria go in `bench/CORPUS.md`.
  - Manifests are frozen and hashed; the engine is pinned (dist hash, `dirty` flag).
- **Baselines.**
  - run-all;
  - `vitest related`;
  - `vitest --changed` with `experimental.recordDependencies`;
  - `jest --findRelatedTests`;
  - a filename heuristic;
  - coverage-only plus "tracked files run all" (Datadog-like);
  - Trommel static-only, dynamic-only and union.
- **Refusal rules.** No number is reported if:
  - the corpus hash mismatches;
  - a sample is empty;
  - a stage is unattributed;
  - row counts don't match the expected files × commits.
- **Timing** runs separately from correctness.
- **Publication.** Every published claim links to a reproducible run (manifest, engine hash, raw results).

## Amendments

### 2026-12-11: T6's "incremental", before its first measurement

- **What it means.** T6's incremental build is the map of a commit one edit after a golden-graph pin, built in a fresh process while the pin's map exists. The edit appends one comment line to the lexed file, not uncertain, that the most tests reach.
- **What it is today.** Trommel does not cache extraction yet. Architecture §3.2 and DECISIONS 15 plan a cache keyed by blob OID and extractor version, but nothing has built it, so this build re-reads, re-lexes and re-resolves every file. In M1, "incremental" is a full rebuild.
- **Why measure it anyway.** T6 is an M1 target, and the build M1 runs after an edit is this one. When an extraction cache lands, incremental is measured again against the same target.
- **The target is unchanged:** under 3 s. Decided in the golden-graphs design (§11) and DECISIONS 43, refreshed in `docs/superpowers/specs/2026-12-11-t6-golden-graphs-design.md`.

### 2026-12-28: how T7 is measured, before its first measurement

- **What is compared.** The wall time of the Vitest command in a recorded run, in binary mode, with that of the same command run plainly. Building the records after the command is reported separately, as the closure step.
- **Runs.** For each repository, one warm-up round and five timed rounds. A round runs every mode once, and the order rotates by one each round. The median of the five counts.
- **Where.** All four repositories (Trommel, excalidraw, vuejs/core and hono) run on one machine, in WSL, with nothing else running.
- **Met or missed.** T7 is met when binary mode adds at most 25% on each of the four. Otherwise it is missed, and the table shows where.
- **The plain run** is the project's own command, with coverage off where its config turns it on. Only hono's does. A recorded run replaces the project's coverage, so this is the harder comparison, and hono's run as configured is reported beside it.
- **Refusal.** No number is reported for a repository when a test fails, or when the outcomes of any two runs differ.
- **The target is unchanged:** at most 25% wall time. Decided in the recording design (`docs/superpowers/specs/2026-12-12-m2-vitest-recording-design.md` §9.1).
