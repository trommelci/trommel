# Trommel

Trommel is an open-source CI test-intelligence project under early development: milestones M1, the static graph engine, and M2, dynamic recording, are done, and M3, the first that skips a test, is next. Across its 10-milestone roadmap, it is designed to become a self-hostable service that selects tests with machine-checkable proofs, quarantines flaky tests without reruns, and tracks test-minutes saved alongside a measured escape rate. Today, the zero-dependency static graph engine, the shadow-mode CLI and the Vitest recorder exist; every plan still runs every test.

> **Status:** Trommel is pre-release. **Milestone M1** is done (DECISIONS 62). **Milestone M2** is done (DECISIONS 68 and 69): `trommel record -- <command>` records what each test file of a Vitest run depends on, and has recorded Trommel's own suite and those of vuejs/core, hono and excalidraw. Every plan today still runs every test in **shadow mode**, because nothing selects by records before M3, so no skip can be proven safe. The Jest plugin (`packages/jest`), server, Postgres database, GitHub App, flake quarantine, and UI (M3–M10) are design only.

---

## Try it on your repository

Trommel can show which test files a commit could affect in your own JavaScript or TypeScript repository. These commands read git objects only: they run none of your code, send nothing over the network, and write only to `.trommel/`, which you can delete afterwards. You need Node.js 22.18 or later.

Clone Trommel next to your repository:

```bash
git clone https://github.com/trommelci/trommel
cd trommel
npm ci --omit=dev --ignore-scripts
```

Then, in your repository, build a map of the commit before the last one and plan the last one against it:

```bash
node ../trommel/packages/cli/src/main.ts graph --rev HEAD~1 --out .trommel/map/map.smap
node ../trommel/packages/cli/src/main.ts plan --mode shadow --static > .trommel/plan.json
```

On [hono](https://github.com/honojs/hono) at `75ff8e3e`, the plan prints:

```text
trommel plan: shadow mode runs all 161 test files; static reachability would run 41 and skip 120 (unproven)
```

`.trommel/plan.json` lists the files under `affected`, `forced` and `wouldSkip`. To see why a test file is where it is:

```bash
node ../trommel/packages/cli/src/main.ts explain path/to/some.test.ts
```

- **Test names.** Without a config, Trommel plans Vitest's default names, `*.test.*` and `*.spec.*`. For Jest's `__tests__` folders, commit a `trommel.config.json` that holds `{"version":1,"projects":[{"name":"default","runner":"jest"}]}`. Both commits you compare must have it.
- **Several runner configs.** Without a config, every test depends on every Vite, Vitest and Jest config in the repository, so one that Trommel cannot resolve, such as an example app's, runs everything. If `explain` shows that, name the config and setup files your tests load, from the repository root: `{"version":1,"projects":[{"name":"unit","runner":"vitest","configs":["vitest.config.ts","vitest.setup.ts"]}]}`. List every one: Trommel cannot check the list yet.
- **Known limits.** A plan does not yet see files that a test reads through `fs`, programs it starts, or aliases set only in a runner's config. That is why every would-skip is labelled unproven. A record of the test (`trommel record`) holds what it loaded or carries a flag, but no plan reads records before M3. The plan leaves out `import type` on purpose, because such an import loads nothing when the test runs.
- **Tell us what you find.** A test that Trommel would skip and that the commit does affect is the most useful thing you can report: [open an issue](https://github.com/trommelci/trommel/issues/new/choose).

---

## The core idea: uncertainty means the test runs

Instead of guessing from a commit diff, Trommel's target design ([ADR-0005](docs/adr/0005-closure-equality-safety-criterion.md)) will decide skips by **content-addressed closure equality**. Once plans select by test records (M3), a test is skipped only if every input it depends on — source files, directory listings, lockfile packages, configs, globs, and absent paths checked during module resolution — matches the content hash of a trusted passing record, under the same execution environment.

Anything Trommel cannot resolve or verify is never dropped silently. **Uncertainty always widens the run set**:

- **Uncertain files (`u:` nodes):** non-literal imports (`import(expr)`, computed `new URL(expr, import.meta.url)`), unresolved specifiers, lexer diagnostics, or unreadable configs mark a file with a `u:` node that is seeded in every plan, so any test reaching it runs.
- **Resolution probes (`r:`, `c:`, `d:`, absent `⊥`):** missing paths that module resolution probed and directory listings are part of the graph, so adding a shadowing file (`util.ts` next to `util.js`) invalidates the hub or listing node.
- **Package escalations (`L1`):** a changed non-ignored file outside the graph — or a changed node that no test in the map reaches — escalates to every node in its owning workspace package (or the repository root), following dependencies across packages.
- **Run-all escalations and fallbacks (`L3`):** changing `trommel.config.json`, switching lockfiles or changing one that Trommel cannot parse, encountering non-UTF-8 paths, or reading a missing, corrupt, or engine-mismatched map causes Trommel to plan every test and exit `0` so CI is never blocked.

```mermaid
flowchart LR
  subgraph S["Inputs checked against the map at HEAD"]
    D["Changed nodes Δ(S, H)<br/>files · dir listings · globs · packages"]
    U["Uncertain nodes (u:)<br/>non-literal or unresolved imports · lexer errors"]
    L1["Unmapped input<br/>changed non-ignored file outside graph, or unreached"]
    L3["Untrusted state (L3)<br/>config changed · unparseable lockfile · invalid map"]
  end

  D -->|"reverse BFS"| A["Affected tests<br/>would run + why-path"]
  U -->|"always seeded"| A
  L1 -->|"all nodes in owning package"| F["Forced tests<br/>L1 package scope"]
  L3 -->|"run-all fallback"| ALL["Every test runs<br/>exits 0"]
  N["Tests with no path to Δ, u:, or L1"] -.->|"M1 shadow mode:<br/>still executed today"| WS["Would skip<br/>unproven static reachability"]

  classDef warn fill:#b45309,stroke:#f59e0b,color:#ffffff
  classDef alert fill:#be123c,stroke:#fb7185,color:#ffffff
  classDef run fill:#15803d,stroke:#22c55e,color:#ffffff
  class D,L1 warn
  class U,L3 alert
  class A,F,ALL run
```
*How changes and uncertainty determine test selection: only tests with no path to `Δ(S, H)`, `u:` seeds, or `L1`/`L3` escalations appear as would-skips (all tests still run in M1 shadow mode).*

<img src="docs/assets/readme/uncertainty-runs.svg" alt="Animation showing an uncertain u: node seeding every plan even with zero modified files, and a modified unmapped JSON file triggering an L1 package escalation." width="820" />

*Two uncertainty paths observed in this repository: a computed `new URL(...)` creating a `u:` seed in [pnpm.test.ts](packages/core/test/lockfile/pnpm.test.ts), and a modified golden `summary.json` triggering an `L1` escalation scoped to `tools/golden` (commit `26791e1`).*

---

## How it works

### Works today (M1 — static graph and shadow mode, and M2 — recording)

The engine lives in [`packages/core`](packages/core/src/index.ts), the CLI in [`packages/cli`](packages/cli/src/main.ts) and the recorder in [`packages/vitest`](packages/vitest/README.md), written in erasable TypeScript with **zero runtime dependencies** and running directly on Node.js `>=22.18`. Maps and plans are built from git objects (never working-tree bytes), so they are deterministic across operating systems. The recorder runs your tests in the working tree, and flags a record wherever what a test read differs from the git snapshot.

```mermaid
flowchart LR
  GIT["Git objects at HEAD<br/>ls-tree -z · cat-file --batch"] --> LEX["TS/JS import lexer<br/>12 import kinds · u: diagnostics"]
  GIT --> DIFF["TreeIndex + Merkle diff<br/>changed files and dir listings"]
  GIT --> LOCK["Lockfile reader<br/>npm · pnpm · yarn"]
  LEX --> RES["Union resolver (GitVfs)<br/>probes + r: and c: hubs"]
  LOCK --> GRAPH["Static graph + SMAP v0<br/>engine trommel-static-6"]
  RES --> GRAPH
  DIFF --> SEL["selectStatic<br/>reverse BFS + L1 and L3"]
  GRAPH --> SEL
  SEL --> OUT["Shadow-mode outputs<br/>plan JSON · matrix · summary · explain"]

  classDef built fill:#0369a1,stroke:#38bdf8,color:#ffffff
  class GIT,LEX,DIFF,LOCK,RES,GRAPH,SEL,OUT built
```
*The M1 static pipeline implemented today: from git tree/blob objects to a deterministic SMAP v0 map, shadow-mode plan, and per-test explanation.*

<img src="docs/assets/readme/change-reach.svg" alt="Animation showing an edit to packages/core/src/lex/ts.ts propagating backward through packages/core/src/index.ts and packages/core/src/graph/static.ts to mark dependent tests as would run while leaving unrelated tests as would skip." width="820" />

*Reverse BFS in action on a real edit to [lex/ts.ts](packages/core/src/lex/ts.ts) (commit `a7f0562`): affected tests receive shortest `whyPath` chains, while unreached tests are reported as `would skip (unproven static reachability)`.*

What works in the repository at the current `main`:

- **Snapshot & Merkle diff (`packages/core/src/git`):** streams `git ls-tree -r -t -z --full-tree` and `git cat-file --batch` for SHA-1 and SHA-256 repositories, tracks mode changes and undecodable non-UTF-8 paths, and skips matching subtree OIDs in `merkleDiff`.
- **Import lexer (`packages/core/src/lex/ts.ts`):** hand-written zero-dependency state machine covering 12 runtime import/mock/URL/glob forms across `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs` (excluding `.d.ts` declaration files), ignoring statement-level `import type`/`export type` while keeping inline type-only specifiers (`import { type X }`), handling `<T>`/`?.`/ASI/`require.resolve` call forms, `import.meta.glob(..., { caseSensitive: false })`, `createRequire`, `require` used as a value, postfix `!` / `}` / ASI regex state, and raising diagnostics or `specifier: null` for uncertainty.
- **Module resolver (`packages/core/src/resolve`):** resolves over `GitVfs` using the union of TypeScript, Vite, and Jest candidate orders, `tsconfig.json` `paths`/`baseUrl`/`extends`/`${configDir}`, `package.json` `exports`/`imports`/object `browser`, npm/pnpm/yarn workspaces, `import.meta.glob` dialect normalization, directory `new URL(..., import.meta.url)`, `__mocks__` (including root mocks on workspace mocks), and in-repo file symlinks, consolidating shared probes and config chains into `r:<path>` and `c:<dir>` hubs with canonical-JSON SHA-256 `g:glob:<digest>` glob keys.
- **Lockfiles (`packages/core/src/lockfile`):** parses npm v2/v3, pnpm 9.0, yarn Berry (`__metadata` 6, 8, 9, 10), and classic yarn (`# yarn lockfile v1`) behind one `Lockfile` interface; unsupported formats (such as bun or npm v1) or multiple lockfile kinds report `unparseable` and escalate to `L3` when changed.
- **CSR graph & SMAP v0 (`packages/core/src/graph`, `packages/core/src/smap`):** builds a canonical sorted CSR graph (`trommel-static-6`) and serializes it into the binary SMAP v0 format (`\x89SMAP\r\n\x1a` + `SNAP` layer + 7 static sections + SHA-256 trailer; [docs/smap-format.md](docs/smap-format.md)) that is byte-identical across OSes.
- **Test records, M2's core (`packages/core/src/record`):** turns a recorder's evidence (what each test file read, listed, ran and wrote, and its environment) into `trommel-records-1` files: each passing test file's closure over the union graph as (node, hash) pairs, flagged wherever the run disagreed with the git snapshot. Shard files merge into one regardless of their order ([DECISIONS.md](DECISIONS.md) entry 64).
- **Vitest recorder ([`packages/vitest`](packages/vitest/README.md)):** a coverage provider and a start-up preload collect that evidence while the tests run as usual. It works with Vitest 3 to 5. A record that may miss a dependency is flagged, and a flagged record never supports a skip. It has recorded four suites on Vitest 3.0, 4.1, 5.0 and 5.1: Trommel's own (73 of 96 records unflagged), vuejs/core (184 of 184), hono (139 of 146) and excalidraw (154 of 154). In a check that overwrites every tracked file a record does not hold, each unflagged record's test still passed ([bench/README.md](bench/README.md); [DECISIONS.md](DECISIONS.md) entries 66, 68 and 69).
- **CLI (`packages/cli`):** provides `graph`, `diff`, `plan --mode shadow --static`, `explain`, `record -- <command>`, and `record merge`. `--mode safe` and `--mode budget` are refused with exit code `2` until selection by records (M3) and durations (M7) exist, and every would-skip is labelled **unproven static reachability**.
- **CI workflows & verification tools:**
  - [ci.yml](.github/workflows/ci.yml): zero-dependency check, ESLint, `tsc --noEmit`, unit/property tests (`2,306 passed, 8 skipped` on Windows; `2,298 passed, 16 skipped` on Linux), the recorder's tests on Vitest 3.0.6 and 4.1.11, and DCO sign-off enforcement on PRs.
  - [trommel.yml](.github/workflows/trommel.yml): shadow-mode walking skeleton (`plan` → sharded Vitest matrix via `TROMMEL_TEST_FILES` → `trommel-gate`, caching `map.smap` on pushes to `main`).
  - [golden.yml](.github/workflows/golden.yml) & [`tools/golden`](tools/golden/README.md): compares static graphs of 6 pinned OSS TypeScript repositories against TypeScript 6.0.3's parser and resolver on Ubuntu and Windows.
  - [corpus-collect.yml](.github/workflows/corpus-collect.yml) & `tools/corpus`: archives GitHub Actions metadata and permissive test-report artifacts for 25 repositories into [trommelci/trommel-corpus](https://github.com/trommelci/trommel-corpus).
- **Recorded M1 benchmarks ([bench/README.md](bench/README.md)):** on Windows 11 (Node 26.4), building a cold SMAP map for a synthetic 10,023-file TypeScript monorepo took `1.8 s` (`1.11 MB` map, vs `< 30 s` target T6; `2.55 s` in a later comparison run under the earlier `trommel-static-4` engine), and worst-case reverse BFS over `100,000` nodes / `999,950` edges took `7.6–8.5 ms`. On the six golden-graph repositories T6 is met (DECISIONS 58): prettier, at 9,806 files, builds in `1.4 s` cold and `1.4 s` incremental, which is a full rebuild while extraction is not cached. Graph builds on Linux and cached incremental rebuilds (`< 3 s` target) are not yet measured. What recording costs is measured too, and misses its target (T7, in the table below).

See [docs/architecture.md](docs/architecture.md) for the full algorithm specifications, data model, and verification strategy.

### Stubs and planned system (M3–M10 — design only, not yet built)

The following components do **not** exist yet — they are placeholders or design specifications only:

- **Empty workspace stubs:** [`packages/jest`](packages/jest/README.md), [`tools/toyrepo`](tools/toyrepo/README.md), and [`tools/replay`](tools/replay/README.md) currently contain `export {};`.
- **Unbuilt CLI commands:** `init`, `run`, `gate`, `upload`, `verify`, and `doctor` are planned for M3–M6 and do not exist in `packages/cli`.
- **Unbuilt backend & integrations (M5–M10):** there is no HTTP/WebSocket server, Postgres 18 schema/queue/RLS, blob store, GitHub App, OIDC trust-lane verification, SPRT flake quarantine, CUSUM duration detector, LPT/knapsack budget mode, pytest support, or React UI.
- **M1's close:** all nine static-graph fixes of [HANDOFF.md §8](HANDOFF.md#8-after-day-10-the-rest-of-m1) are done, and no golden repository has an `open` check disagreement. T6 is met on the 6 golden repositories (DECISIONS 58), and the six golden-graph reviews' final passes are signed off (DECISIONS 62). Three gaps where a runner's or a tool's config decides what loads stay limits of the static map. Records close them (DECISIONS 68).

```mermaid
flowchart LR
  subgraph CI["Planned: CI runner (M3)"]
    PLUG["Runner plugins<br/>plan files (M3) · pytest (M8) · Jest (after K1)"] --> CLI["trommel CLI<br/>run · gate · verify (M3)"]
  end
  subgraph SRV["Planned: Self-hosted service (M5–M7)"]
    API["API + Webhooks<br/>OIDC · Postgres RLS (M5)"] --> PG[("Postgres 18<br/>queue · ledger · partitions")]
    API --> CAS[("Blob store<br/>CAS · proofs")]
    WK["Workers (M5–M7)<br/>ingest · map · SPRT · CUSUM"] <--> PG
    WK <--> CAS
  end
  CLI -->|"2-round-trip select + uploads"| API
  GH["GitHub App (M6)<br/>checks · merge_group · forks"] <--> API
  UI["Real-time Web UI (M9)<br/>runs · why-paths · flakes"] --> API

  classDef planned fill:#334155,stroke:#64748b,color:#f8fafc
  class PLUG,CLI,API,PG,CAS,WK,GH,UI planned
```
*Planned target architecture (M3–M10 — design only: none of these components exists yet). The Vitest recorder and the CLI's `graph`, `diff`, `plan`, `explain` and `record` are built, and shown above.*

---

## Status per milestone

Milestones follow [docs/roadmap.md](docs/roadmap.md) and finish when their exit criteria are met rather than on fixed dates.

```mermaid
flowchart TB
  subgraph P1["Selection core (M1–M4)"]
    direction LR
    M1["M1: Static graph engine<br/>Done"] --> M2["M2: Dynamic recording<br/>Done"]
    M2 --> M3["M3: Safe selector + Lite<br/>Planned"]
    M3 --> M4["M4: Replay + K1 gate<br/>Planned"]
  end
  subgraph P2["Service and flake ledger (M5–M7)"]
    direction LR
    M5["M5: Server + Postgres RLS<br/>Planned"] --> M6["M6: Ingest + GitHub App<br/>Planned"]
    M6 --> M7["M7: Flake SPRT + CUSUM<br/>Planned"]
  end
  subgraph P3["Scale and launch (M8–M10)"]
    direction LR
    M8["M8: pytest + tenancy<br/>Planned"] --> M9["M9: Real-time UI<br/>Planned"]
    M9 --> M10["M10: Launch<br/>Planned"]
  end
  M4 --> M5
  M7 --> M8

  classDef done fill:#15803d,stroke:#22c55e,color:#ffffff
  classDef planned fill:#334155,stroke:#64748b,color:#f8fafc
  class M1,M2 done
  class M3,M4,M5,M6,M7,M8,M9,M10 planned
```
*Milestone progression across M1–M10: M1 and M2 are done, and M3–M10 have not started.*

| Milestone | Status | Built or remaining |
|---|---|---|
| **M1: Snapshots + static graph engine** | **Done** (DECISIONS 62) | **Built:** `core/git`, TS/JS lexer (with value-`require`, call-form, and regex-state fixes), union resolver (`r:`/`c:` hubs, object `browser`, `${configDir}`, symlinks, glob dialect normalization, `g:glob:<digest>` keys), npm/pnpm/yarn lockfile readers with a lockfile node for phantom dependencies, nested project lockfiles, `file:`/`link:`/`portal:` links, stylesheet scanning and `trommel.config.json` runner aliases, JSX automatic runtime imports, CSR graph (`trommel-static-6`) + `whyPath`, SMAP v0 codec, CLI (`graph`, `diff`, `plan`, `explain`), shadow CI skeleton, `tools/corpus` collector, `tools/golden` + CI.<br/>**Left open:** the precision costs for M4 ([HANDOFF.md](HANDOFF.md) §8). |
| **M2: Dynamic recording** | **Done** (DECISIONS 64, 66, 68 and 69) | **Built:** the record contract and core: `trommel-records-1` files from recorder evidence, shard-independent merge, `trommel record merge`; and the Vitest recorder: coverage provider, fs hooks, start-up preload, `trommel record -- <command>`.<br/>**Recorded:** Trommel, vuejs/core, hono and excalidraw. T7, the cost of recording, is missed: +5% on Trommel, +40% on excalidraw, +54% on vuejs/core and +65% on hono, against a target of 25% (DECISIONS 69).<br/>**Left open:** precision costs for M4 (DECISIONS 68 item 6). Jest recording moves after K1 (DECISIONS 63). |
| **M3: Safe selector + GitHub + Lite mode** | Not started (planned) | Union closure checks, `trommel run`/`gate`/`verify`, SMAP record layer, signed/unsigned proofs, Lite-mode cache trust, ≥10k-mutant seeded gate. |
| **M4: Replay harness + kill gate (K1)** | Not started (planned) | Containerized historical replay (`tools/replay` stub) across ≥5 repos × ≥200 commits; K1 kill/pivot check (T1). |
| **M5: Server core** | Not started (planned) | Postgres 18 schema + RLS + `SKIP LOCKED` job queue, CAS blob store, select API v1, OIDC/JWKS, degraded run-all fallback (T8). |
| **M6: Ingest + GitHub App** | Not started (planned) | Streaming JUnit/JSON parsers (T4), webhooks, check runs, fork `workflow_run` ingest, `merge_group`. |
| **M7: Flake ledger + quarantine + durations + budget** | Not started (planned) | Closure-fingerprint flake classes, SPRT quarantine FSM (T3), CUSUM duration alarms, knapsack budget mode, enforcement after 4 clean shadow weeks. |
| **M8: pytest + tenancy hardening** | Not started (planned) | `trommel-pytest` (`sys.monitoring` / `coverage.py` + `open` hook), Python lexer/resolver, orgs/roles/audit log/isolation fuzzer (T5). |
| **M9: Real-time UI** | Not started (planned) | Live run WebSocket view, impact explorer, proofs browser, flake heatmap, savings ledger, usability study (K3). |
| **M10: Launch** | Not started (planned) | Public benchmark report vs [bench/TARGETS.md](bench/TARGETS.md), docs site, Helm, invite-only beta, formal trademark clearance. |

---

## Quick start

Requires **Node.js 22.18 or later** (for built-in TypeScript type stripping) and `git`.

### 1. Install dev dependencies and run the test suite

```bash
npm ci
npm test
npm run lint
npm run typecheck
npm run check:deps
```

On Windows 11 with Node `v26.4.0`, `npm test` runs all 96 test files (`2,306 passed, 8 skipped`; on Linux, `2,298 passed, 16 skipped`, since some tests need one platform or another Vitest version), and `lint`, `typecheck`, and `check:deps` exit `0`.

### 2. Build a SMAP map and run a shadow plan at `HEAD`

```bash
node packages/cli/src/main.ts graph --out .trommel/map/map.smap
```

Observed output at commit `2053730` (written to stderr; the counts grow with the repository):

```text
trommel graph: 577 files, 350 lexed; 839 nodes, 2891 edges; 96 tests, 40 uncertain files; 77558 bytes of SMAP in 535 ms
```

Plan `HEAD` against that map in shadow mode (writes the full canonical JSON report to stdout; stderr prints the one-line summary):

```bash
node packages/cli/src/main.ts plan --mode shadow --static --map .trommel/map
```

Observed stderr output:

```text
trommel plan: shadow mode runs all 96 test files; static reachability would run 6 and skip 90 (unproven)
```

Notice why **6** tests would still run even with zero files changed between the map and `HEAD`: each reaches a `u:` node, its own or a helper's, from a non-literal `new URL(..., import.meta.url)`, `require(...)` or `require.resolve(...)`. You can inspect individual test decisions with `explain`:

```bash
node packages/cli/src/main.ts explain packages/core/test/lockfile/pnpm.test.ts
```

```text
packages/core/test/lockfile/pnpm.test.ts would run: it reaches 1 changed or uncertain node.
  packages/core/test/lockfile/pnpm.test.ts → uncertain: line 10: a url import with a non-literal specifier is unresolved (non-literal)
Shadow mode runs every test; this is what static selection would do.
```

```bash
node packages/cli/src/main.ts explain packages/cli/test/report.test.ts
```

```text
packages/cli/test/report.test.ts would be skipped (unproven static reachability): none of the 267 nodes it depends on changed.
Shadow mode runs every test; this is what static selection would do.
```

### 3. Diff two revisions and explain a historical change

Inspect snapshot and lockfile changes between two commits with `diff`:

```bash
node packages/cli/src/main.ts diff 0803599 3d14621
```

```json
{
  "base": {
    "rev": "0803599",
    "rootTree": "14aad2332130f67c07c528a1962d5e71a77310c5"
  },
  "files": [
    {
      "after": {
        "mode": "100644",
        "oid": "88c86aa8752fc20b2cff894a222a25c996d8b4e0"
      },
      "before": {
        "mode": "100644",
        "oid": "74eab8e4a97115cfca3227b61ab8a6f2b771da6a"
      },
      "kind": "modified",
      "path": "packages/cli/src/explain.ts"
    },
    {
      "after": {
        "mode": "100644",
        "oid": "ac0d77d08191295daf3e5538273c780a43fa1bf1"
      },
      "before": {
        "mode": "100644",
        "oid": "f04a7c5421850adb2d4b9f3e053355a7bfdcac7a"
      },
      "kind": "modified",
      "path": "packages/cli/test/cli.test.ts"
    },
    {
      "after": {
        "mode": "100644",
        "oid": "608c34a3622b93ea27f992d208b8cd88564de889"
      },
      "before": {
        "mode": "100644",
        "oid": "ea9ce840d4f26cf7cd601eadf53ec82d697f196c"
      },
      "kind": "modified",
      "path": "packages/cli/test/explain.test.ts"
    }
  ],
  "head": {
    "rev": "3d14621",
    "rootTree": "6827902e3f3883067ffd9ed44488e4cf208eeb30"
  },
  "listings": [],
  "packages": {
    "added": [],
    "after": "package-lock.json",
    "before": "package-lock.json",
    "changed": [],
    "removed": []
  }
}
```

Or replay commit `a7f0562` (editing [packages/core/src/lex/ts.ts](packages/core/src/lex/ts.ts)), with the output of the CLI at `2053730`:

```bash
node packages/cli/src/main.ts graph --rev a7f0562~1 --out .trommel/map/map.smap
```

```text
trommel graph: 299 files, 165 lexed; 569 nodes, 1714 edges; 46 tests, 23 uncertain files; 53537 bytes of SMAP in 533 ms
```

```bash
node packages/cli/src/main.ts plan --mode shadow --static --map .trommel/map --head a7f0562
```

Observed stderr output (full canonical JSON plan written to stdout):

```text
trommel plan: shadow mode runs all 46 test files; static reachability would run 20 and skip 26 (unproven)
```

```bash
node packages/cli/src/main.ts explain packages/cli/test/report.test.ts --map .trommel/map --head a7f0562 --to packages/core/src/lex/ts.ts
```

```text
packages/cli/test/report.test.ts would run: it reaches 1 changed or uncertain node.
  packages/cli/test/report.test.ts → packages/core/src/index.ts → packages/core/src/lex/ts.ts (changed)
Path to packages/core/src/lex/ts.ts: packages/cli/test/report.test.ts → packages/core/src/index.ts → packages/core/src/lex/ts.ts
Shadow mode runs every test; this is what static selection would do.
```

```bash
node packages/cli/src/main.ts explain packages/cli/test/args.test.ts --map .trommel/map --head a7f0562 --to packages/core/src/lex/ts.ts
```

```text
packages/cli/test/args.test.ts would be skipped (unproven static reachability): none of the 209 nodes it depends on changed.
packages/cli/test/args.test.ts does not reach packages/core/src/lex/ts.ts in the map. Static reachability cannot see what a test reads through fs.
Shadow mode runs every test; this is what static selection would do.
```

---

## Documents

To contribute, start with [CONTRIBUTING.md](CONTRIBUTING.md). To continue the milestone work, start with [HANDOFF.md](HANDOFF.md).

| Document | What it holds |
|---|---|
| [HANDOFF.md](HANDOFF.md) | Where implementation stands and what comes next (§1), recorded numbers (§9), open decisions (§10), and known limits (§11) |
| [DECISIONS.md](DECISIONS.md) | Numbered implementation decisions with evidence, and session hand-overs |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Where to start, setup, ground rules, golden-graph workflow, and the Developer Certificate of Origin |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability, and what counts as one |
| [docs/architecture.md](docs/architecture.md) | Product definition, planned system diagrams, algorithm specs, data model, interfaces, verification strategy, risks, research spike results |
| [docs/smap-format.md](docs/smap-format.md) | Normative byte specification for the SMAP v0 binary container, snapshot layer, and static layer |
| [docs/threat-model.md](docs/threat-model.md) | Security model (tenancy, auth, trust lanes, privacy) and the adversarial review |
| [docs/roadmap.md](docs/roadmap.md) | 10 milestones with their scope and exit criteria, M1's first steps, walking skeleton, cut list, pivot plan |
| [docs/adr/](docs/adr/README.md) | 21 architecture decision records; ten of them were corrected in place between 2026-11-13 and 2026-11-15, as the index lists |
| [docs/research/2026-11-foundation-review.md](docs/research/2026-11-foundation-review.md) | The 2026-11-13 review of the design and the M1 code: findings with evidence, the ADR corrections, and recommendations |
| [tools/golden/README.md](tools/golden/README.md) | Golden-graph checker comparing Trommel maps against TypeScript 6.0.3 across 6 pinned OSS repositories |
| [bench/TARGETS.md](bench/TARGETS.md) | Pre-registered benchmark targets (T1–T8) and the K1 kill criterion |
| [bench/CORPUS.md](bench/CORPUS.md) · [bench/README.md](bench/README.md) | Corpus selection criteria and vetting · recorded numbers: the M1 benchmarks, the recordings of four suites, and what recording costs |
| [bench/RECORDING.md](bench/RECORDING.md) | How to record another repository's test suite |
| [docs/research/RESEARCH_REPORT.md](docs/research/RESEARCH_REPORT.md) | The 2026-11-04 study that chose Trommel (a copy; only the project's name is updated) |

---

## Naming

A trommel is a rotating drum sieve that sorts gravel and ore at scale. Until 2026-11-14 the project was developed under the codename SIEVE, which was already taken by the npm package `sieve`, the NSDI'24 SIEVE cache-eviction algorithm, and RFC 5228 Sieve.

Trommel was screened against US, EU, UK, and international trademark registers with no live software mark found; formal trademark clearance stays on the launch milestone (M10). The repositories live under [trommelci](https://github.com/trommelci), and packages are planned under `@trommel` (currently `"private": true`; [DECISIONS.md](DECISIONS.md) entry 30).

## License

Apache-2.0 ([ADR-0018](docs/adr/0018-license-apache-2.md)); see [LICENSE](LICENSE). Contributions must be signed off under the Developer Certificate of Origin ([CONTRIBUTING.md](CONTRIBUTING.md)).
