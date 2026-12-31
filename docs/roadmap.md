# Trommel roadmap

- **Status:** approved 2026-11-11.
- **Plan:** selection-first, 10 milestones in order. A milestone has a scope and exit criteria, and no dates or commit budget: it is done when its exit criteria are met (DECISIONS 31).
- **Progress:** M1 is done (DECISIONS 62, [#49](https://github.com/trommelci/trommel/pull/49), 2026-12-12), and so is M2 (DECISIONS 68 and 69). M3 is next. M1's first ten steps (§4) are done. Resolution hubs are built (DECISIONS 32), and so is SMAP v0, which is the map on disk (DECISIONS 33 and 34). pnpm and yarn lockfiles are parsed and planned (DECISIONS 36 and 37), and their corpus check ran on six cloned repositories (DECISIONS 40). `trommel explain` is built (DECISIONS 38). The golden-graph tooling is built (six repositories pinned and checked against TypeScript, DECISIONS 43), the six first-pass reviews are signed off, `.github/workflows/golden.yml` runs the check in CI (`#38`), and seven lexer/resolver/glob fixes (`DECISIONS` 51–57, including `require` as a value, collision-free `g:glob:<digest>` keys under `trommel-static-5`, object `browser`, `${configDir}`, symlink following, and glob dialect normalization) have landed. Every fix that [HANDOFF.md](../HANDOFF.md) §8 lists has landed too (DECISIONS 44–50, engine `trommel-static-6`). T6 is met on the golden-graph repositories (DECISIONS 58): prettier, at 9,806 files, builds in 1.4 s cold and 1.4 s incremental, which is a full rebuild while extraction is not cached. The six reviews' final passes, the triage of the golden-graphs plan's deferred notes and the plan's close are done (DECISIONS 62). Merging that pull request, #49, signed the reviews off on 2026-12-12, which met M1's last exit criterion. M2's first plan, the record contract and core, merged as [#51](https://github.com/trommelci/trommel/pull/51) on 2026-12-17 (DECISIONS 64). Its second plan, the recorder, merged as [#54](https://github.com/trommelci/trommel/pull/54) on 2026-12-27 (DECISIONS 66). Its third plan, which recorded the three open-source suites and measured T7, merged as [#62](https://github.com/trommelci/trommel/pull/62) on 2026-12-30 (DECISIONS 68 and 69). M2's exit criteria, and what meets each: per-file dependencies on Trommel's own repository and three open-source ones (DECISIONS 68 and [bench/README.md](../bench/README.md)); a merge that is the same for every order of the shards (six orders each on Trommel and vuejs/core); every unmapped script flagged, where a script made from a string or by Vite itself is not one (DECISIONS 68 items 3 and 5); and T7 measured (DECISIONS 69). T7, the cost of recording, is missed: +5% on Trommel, +40% on excalidraw, +54% on vuejs/core and +65% on hono, against a target of 25% (DECISIONS 69). M3–M10 have not started.
- **Related:** [architecture.md](architecture.md), [../bench/TARGETS.md](../bench/TARGETS.md), [adr/](adr/README.md).

## 1. Milestones
| # | Milestone | Exit criteria |
|---|---|---|
| M1 | **Snapshots + static graph engine.** `core/git` (`ls-tree -z`, object format, dir OIDs, Merkle descent); node model; TS/JS import lexer (state machine); resolver (relative, extension, index, tsconfig paths and extends, exports and imports, workspaces, probes); npm, pnpm and yarn lockfile → `p:` nodes; SMAP v0; `trommel graph/diff/explain`; walking skeleton; **corpus collector live first** | Golden graphs for 6 repos reviewed; 10k-file graph <30 s cold, <3 s incremental; P10 green; byte-identical SMAP across OSes |
| M2 | **Dynamic recording.** Vitest custom coverage provider (per-file V8 via `onAfterSuiteRun`) + worker fs hooks + a start-up preload + subprocess detection; script-URL → node mapper (repo, `p:`, virtual flagged); shard-order-independent record merge; `trommel record`; overhead study (binary vs count mode); cross-check against `recordDependencies`. Vitest only, from 3.0: Jest's reporter (`TestResult.v8Coverage`) and setup hooks move after K1 ([DECISIONS.md](../DECISIONS.md) entry 63) | Per-file deps on Trommel's own repo + 3 OSS repos; merge deterministic under shard permutations; every unmapped script flagged; T7 measured |
| M3 | **Safe selector + GitHub + Lite mode.** Union assembly, map validity, reverse BFS + why-paths, escalation L0–L3, lanes, audit sampling, ratio-rule ordering, LPT, proofs + independent verifier, `plan/run/gate/verify/explain`, plan-file filtering in plugins, Action + reusable workflow, `actions/cache` map store, shadow summaries | P1–P8 green; ≥10k mutants with 0 unsafe skips; dogfood PRs run shadow mode; local plan p95 <1 s at 10k files |
| M4 | **Replay harness + kill gate.** Containerized re-execution, mutant seeding, rerun flake labels, all baselines, HTML report, `TARGETS.md` committed first | Report on ≥5 (goal 8) repos × ≥200 commits. **Decision gate (K1) at the end of M4**: continue, or pivot (§2) |
| M5 | **Server core.** Schema + migrations with RLS/FORCE from day 1; queue (SKIP LOCKED, outbox, supersede, stride fairness, visibility timeout); blob store + CAS + map-build + GC; select protocol v1; uploads with idempotency; OIDC/JWKS + tokens; CLI degraded mode; compose; OTel basics | Compose up → dogfood selects against the server; chaos v0 (killing the server mid-select gives run-all, exit 0); RLS lint in CI; queue crash-injection tests |
| M6 | **Ingest + GitHub App.** Own streaming XML tokenizer + JUnit dialect fixtures (Vitest, jest-junit, Playwright, pytest xunit1/2) + Vitest/Jest JSON; identity + rename links; daily partitions + COPY + rollups; App manifest flow, webhooks (HMAC, dedup, out-of-order), check runs (≤3 writes), job summaries, `workflow_run` fork pull-ingest, `merge_group`, reconciler | T4 met; P11 + chaos suite green; App live on Trommel's own repo; fork flow proven on a test fork |
| M7 | **Flake ledger + quarantine + durations + budget mode.** Classes v1 → v2 (closure fingerprint); SPRT episodes + decayed Beta + FSM; quarantine exit semantics; Suspect-only retry; CUSUM + attribution; p_i scoring; knapsack (exact DP, greedy fallback) + deferred sets; audit estimator; savings_daily | T3 met on JS rerun ground truth; P9 green; **enforcement turned on for dogfood after 4 clean shadow weeks** |
| M8 | **pytest + tenancy hardening.** `trommel-pytest` (sys.monitoring first-hit tracer with `DISABLE` and `restart_events` per test on 3.12+; coverage.py `ctrace` contexts fallback; audit-hook `open` tracking; conftest and plugin deps; OD-aware module units); Python lexer/resolver. Orgs, roles, GitHub login, local admin, audit log, isolation fuzzer, quotas, token encryption | pytest within targets on ≥2 Python replay repos; T5 met |
| M9 | **Real-time UI.** Live run view (WebSocket, LPT Gantt); impact explorer (Sigma.js + elkjs why-paths + animated reverse-BFS frontier, SeamCraft-style); proofs browser; flake heatmap + per-test SPRT LLR timeline; savings ledger with escape-rate bands; duration alarms; settings and onboarding | ≥2 of 3 non-author users complete install → selection → read a quarantine explanation unaided in ≤30 min; 10k nodes ≥30 FPS on a mid-range laptop; accessibility audit ≥90 |
| M10 | **Launch.** Public benchmark report vs `TARGETS.md` (passes and misses reported); docs site; upgrade and backup docs; opt-in telemetry; optional Helm; hosted invite-only beta (public repos); formal trademark clearance for Trommel (name chosen 2026-11-14 after a screen, DECISIONS 30); Show HN | All targets reported honestly; fresh-VM install <15 min |

Target IDs (T1–T8) and property IDs (P1–P11) are defined in [../bench/TARGETS.md](../bench/TARGETS.md) and [architecture.md](architecture.md) §7.1.

## 2. Cut list, contingency, pivot
- **Cut list, if scope has to shrink (in order):** Helm → hosted beta → sticky PR comments → budget mode → pytest (moves to post-launch).
- **Contingency:** if M4 shows barrel blowup costs ≥10 points of savings, symbol-level refinement ([architecture.md](architecture.md) §3.11) replaces M8's pytest work, and pytest moves after launch.
- **Pivot (M4 kill):** M5–M7 are re-planned as ingest + flake ledger + UI first. The CLI, GitHub integration and map store carry over.

## 3. Post-launch backlog
- M11 symbol-level precision.
- M12 own merge gate: speculative batches + binary-search bisection with flake posteriors; Uber SubmitQueue as prior art.
- GitLab CI native, then Forgejo/Gitea.
- Go package-level selection (`go list -json -deps -test`; Go's test cache already keys on files and env consulted).
- C++ via `deep` tree-sitter (SeamCraft).
- Playwright selection.
- ClickHouse `ExecutionStore` for hosted scale.

## 4. M1's first steps in detail

All ten steps are done ([HANDOFF.md](../HANDOFF.md) §1). The day numbers name the steps and their branches (`m1/d09-cli`); they are not a calendar.

| Day | Work | Done when |
|---|---|---|
| 0 | Repo docs written: architecture, threat model, roadmap, ADRs, targets, research copy. Dogfooding happens on Trommel's own repo. To dogfood the merge queue in M6, **you** move the repo into a GitHub org or create one (the merge queue needs org-owned repos; Claude can't create accounts or orgs). Done 2026-11-14: Ojas created the `trommelci` org, and both repositories moved into it (DECISIONS 30) | Docs committed on `main` |
| 1 | Monorepo skeleton: `packages/{core,cli,vitest,jest}`, `tools/{corpus,replay,toyrepo}`, `bench/`; tsconfig, vitest, eslint; `LICENSE` (Apache-2.0); CI workflow; `DECISIONS.md` log started | CI green on an empty test |
| 1–2 | **Corpus collector** (scheduled workflow in a public repo): daily snapshots of workflow runs, JUnit artifacts and check runs for the candidate repos ([architecture.md](architecture.md) §9, item 8); `bench/CORPUS.md` selection criteria | First daily manifest committed |
| 2–3 | `core/git`: streaming `ls-tree -r -z` parser, object-format detection, dir OIDs, merge-join diff + Merkle descent; P10 | Descent equals naive on 10k random trees |
| 3–4 | `core/lex/ts`: state-machine import/export/require/dynamic-import/glob extractor; golden fixtures (template literals, regex literals, comments, type-only imports) | 100% fixture pass; benchmark MB/s recorded |
| 5 | `core/graph`: interning, CSR, directed multi-source reverse BFS with parent pointers; P1/P3 | Properties green |
| 6–7 | `core/resolve/ts`: relative, extension order, index, tsconfig paths/extends, package exports/imports conditions, workspaces; probe → ⊥/`d:` nodes | Resolver fixture repos pass |
| 8 | `core/lockfile/npm` (v3) → `p:` nodes; pnpm/yarn stubs return "unparseable → L3" | Lockfile diff yields changed packages |
| 9 | CLI v0: zero-dep arg parser, config loader, `trommel graph`, `trommel diff`, `trommel plan --static --shadow --map` | Runs locally on Trommel's own repo and one corpus repo |
| 10 | **Walking skeleton in CI** on Trommel's own repo: plan job → matrix → shards (running all files in shadow) → gate; job summary with would-skip and why-paths; map via `actions/cache` | Green PR with shadow summary; run-all when the map is missing |

## 5. Walking skeleton (selection-first)
- **The slice:** `git ls-tree` listing → Merkle diff against the last default-branch snapshot (in `actions/cache`) → static import graph (lexer + basic resolver) → directed reverse BFS → plan JSON with why-paths → GitHub plan job → dynamic matrix → shards → aggregator gate → job summary.
- **Done** = it runs on every dogfood PR in shadow mode, is deterministic, and falls back to run-all with no map.
- Later milestones deepen each component (dynamic edges, proofs, server) without changing the slice's shape.

## 6. Work added by the 2026-11-13 ADR corrections
The [foundation review](research/2026-11-foundation-review.md) led to seven ADRs being corrected in place ([DECISIONS.md](../DECISIONS.md) entry 27). The milestone table in §1 is unchanged. This is what each milestone now also has to deliver.

| Milestone | From | Added work |
|---|---|---|
| M1, after the walking skeleton | ADR-0003, ADR-0005, ADR-0009 | L1 seeds every node of the owning package, and a changed node that no test reaches escalates (done, DECISIONS 29). Environment nodes leave the map, and a fixture map's hash is asserted on every CI OS (done, DECISIONS 28). Resolution hubs (`r:`, `c:`) hold the shared probes (done, DECISIONS 32). SMAP v0 is the map on disk: the container, the snapshot layer and the static layer (done, DECISIONS 33 and 34) |
| M2 | ADR-0005 | The record schema: closure as (node, hash) pairs, digest, environment, engine and recorder versions, completeness flags, time (done, DECISIONS 64). Three capture scopes (test file, worker, run) and the runner's reported effective configuration (done, DECISIONS 64 and 66). Resolution evidence for non-literal imports, which may also clear a lexer diagnostic or a file not lexed (done, DECISIONS 63 and 64; on Vitest 4 and 5 it clears nothing, DECISIONS 66 item 1) |
| M3 | ADR-0004, ADR-0005, ADR-0009, ADR-0012, ADR-0021 | `trommel run` runs every discovered test file the plan does not mention, and checks the shard's environment and tree against the plan. Several records per test, keyed by environment cell, in a record layer of SMAP. Base-free proofs and verifier. Lite mode: keys with format and cell, `cache-mode`, the origin check, and pull-request-scoped evidence |
| M5 | ADR-0009, ADR-0012 | Lanes set from verified OIDC claims; only evidence-lane runs change shared state. Map chunking with chunk-local ids |
| M7 | ADR-0014 | Flake observations scoped to inputs the default branch has had; no single pull request can quarantine a test; the burst guard; expected sample numbers restated for enforced selection |

**Recommended by the review and decided** ([DECISIONS.md](../DECISIONS.md) entry 63, 2026-12-12): Vitest recording comes before Jest's, since 13 of the 15 replay candidates use Vitest, and Jest's moves after K1. The replay container is not started in M2: it stays in M4, and M2 runs its three open-source suites locally in WSL.

**Recommended by the review and not yet decided** ([HANDOFF.md](../HANDOFF.md) §10): move ratio-rule ordering to M7 and proof signing to M5, out of M3; amend K1's wording and time the candidates' suites before M4.
