# Trommel threat model and adversarial review

- **Status:** approved 2026-11-11. §1.3 and the table in §2.1 were corrected on 2026-11-13 after the [foundation review](research/2026-11-foundation-review.md), together with ADR-0012, ADR-0014 and ADR-0021.
- **Related:**
  - [architecture.md](architecture.md) (§3 algorithms, §7 verification);
  - ADRs [0011](adr/0011-tenancy-rls.md) (tenancy), [0012](adr/0012-ci-auth-and-trust-lanes.md) (CI auth and trust lanes), [0010](adr/0010-hashing.md) (hashing).

---

## 1. Security model

### 1.1 Tenancy ([ADR-0011](adr/0011-tenancy-rls.md))
- Shared schema with `ENABLE` and **`FORCE ROW LEVEL SECURITY`** on every tenant table. Owners otherwise bypass RLS, and superusers and BYPASSRLS roles always do (verified, PostgreSQL docs).
- Policy `tenant_id = current_setting('trommel.tenant_id')::uuid`.
- The app role has no BYPASSRLS; migrations run as the owner role.
- Every request and job runs in a transaction with `SET LOCAL`. With no policy, RLS defaults to deny (verified).
- **Covert channels:** unique, PK and FK checks bypass RLS (verified). So uniqueness is tenant-scoped everywhere, except the router-only `routing_installations` table, whose errors are uniform 404s.
- Object keys and in-memory caches are keyed by (tenant, repo, hash).
- **WebSocket:** authenticate on connect and authorize each subscription through an RLS-backed query. NOTIFY carries ids only, and the gateway re-reads each event under the subscriber's tenant.

### 1.2 Authentication and secrets
- **UI login:** GitHub OAuth (App user-to-server), plus a local admin (scrypt via node:crypto) for air-gapped installs. Sessions use HttpOnly Secure SameSite=Lax cookies with CSRF tokens.
- **CI:**
  - GitHub Actions OIDC JWT, verified via JWKS with an audience bound to the server. Claims include repository_id, repository_owner_id, ref, event_name and job_workflow_ref (verified as present). Matched against `oidc_trust` rules.
  - Alternatively repo-scoped API tokens, hashed at rest, with an identifiable prefix for secret scanning.
- **At rest:** the App private key, webhook secret and OAuth secret come from env or secret files. Stored tokens use AES-256-GCM envelope encryption with a KEK from env. Installation tokens (1 h) live in memory only.
- **Audit log** records logins, token creation and revocation, settings, quarantine overrides, forced runs, manual skips and exports.

### 1.3 Trust lanes and map poisoning ([ADR-0012](adr/0012-ci-auth-and-trust-lanes.md))
- **Three lanes**, set from a run's verified claims (`event_name`, `ref`, `job_workflow_ref`) and never from what the client reports:
  - **evidence:** runs of reviewed code, which are pushes and schedules on the default branch, `workflow_dispatch` on the default branch, and `merge_group`;
  - **pull request:** any pull-request run that can authenticate, whoever its author is;
  - **untrusted:** fork PRs and unknown actors, which cannot authenticate.
- **Only evidence-lane runs change shared state:** records, static graph segments, the extraction cache and flake state. Otherwise a fork could fabricate passes to force future skips, or flips to get a test quarantined and its real failure ignored.
- **A pull-request run is evidence for its own pull request only**, even from an owner or member. Its code and its workflow are unreviewed: a branch that narrows its test command, or breaks the recorder, would otherwise produce passing records that everyone else's plans rely on.
- **Flake observations** from a pull request count toward shared state only when the test's inputs are inputs the default branch has had, or together with a flaky failure from the default branch or a second pull request ([ADR-0014](adr/0014-flake-decisions-sprt.md)). No single pull request can quarantine a test.
- **Lite mode** gets the same split from GitHub's cache scopes: only trusted triggers on the default branch can write its scope, and a pull request's cache is readable by that pull request alone ([ADR-0021](adr/0021-lite-mode-actions-cache.md)).
- **Fork PR flow:**
  - Fork runs get a read-only token, no secrets, and no OIDC token, which needs `id-token: write` (verified; [architecture.md](architecture.md) §8.3 item 7). A private repository can choose to send write tokens to forks.
  - On opted-in public repos they may run an anonymous read-only plan (rate-limited); otherwise they run everything.
  - Results go to an artifact. The App's `workflow_run` handler, which is privileged by design (verified), downloads it into the untrusted lane.
  - The fork's code never runs in a privileged context.

### 1.4 Source never leaves the runner
- **Default.** The CLI computes static edges and coverage mapping locally and uploads paths, blob OIDs, edges, test names, outcomes and durations. **No file contents are ever uploaded.** Failure messages and stacks are truncated and pass through redaction regexes (tokens, keys) before upload.
- **Strict privacy mode.** Paths and test names are replaced by HMAC-SHA256(tenant salt, value). The server and UI show hashes, while the CLI, which has the source, renders human-readable why-paths and proofs into the job summary. The trade-off is server-side explainability for privacy, and both are documented.

### 1.5 Threat summary
| Threat | Mitigation |
|---|---|
| Spoofed webhooks or uploads | HMAC, OIDC audience binding, token scopes per repo |
| Map or ledger poisoning | Trust lanes; proofs name the record's lane |
| Cross-tenant read (API, DB, blob, cache, socket) | RLS + FORCE, tenant-scoped keys, per-subscription authorization, isolation fuzzer ([architecture.md](architecture.md) §7.4) |
| Repo transfer carrying data across tenants | Immutable forge ids; transfer detaches the repo |
| Secret leakage in failure output | Redaction, length caps, strict mode |
| Supply chain | Zero-dep CLI, npm provenance, signed image (cosign optional) |
| DoS via uploads | Size caps, streaming parse, per-tenant quotas, 503 + Retry-After (the CLI degrades to run-all) |

---

## 2. Adversarial review: attacking the draft and what changed

### 2.1 Where could a skipped test hide a real regression?
| Hole | Mitigation now in the design |
|---|---|
| Transform-time inputs in the Vite server process (aliases, `import.meta.glob`, plugins, `?raw`) are invisible to worker coverage | Static extraction of glob/asset imports into `g:` and `f:` nodes; runner-exported aliases; runner config and its imports as global nodes |
| Resolution shadowing (a new `util.ts` next to `util.js`; a new `index.ts`) | Probe recording into ⊥ nodes plus `d:` listing nodes |
| Fixtures, snapshots, `readdir`, `existsSync` misses | Worker fs hooks to `f:`, `d:` and ⊥ nodes (Vitest's own recorder skips fs reads, verified) |
| Child processes and worker threads | A test that starts one gets a flagged record, which never supports a skip, so it always runs. Following Node children with the recorder's preload is a lever for M4 ([DECISIONS 63](../DECISIONS.md)) |
| Generated or untracked files (codegen, `dist/`) | `generated` rules map outputs to inputs; unmapped means the test always runs |
| Lockfile bumps | Per-package `p:` nodes: by install location for npm; for pnpm and yarn, by resolved entry, plus a lookup for each name a workspace package declares and a name node for the rest. Each node's hash covers its outgoing edges ([DECISIONS 37](../DECISIONS.md)). A pull request controls its lockfile, so a reader refuses what it cannot fully read, and returns a refusal rather than throwing. That includes YAML nesting past 64 levels and ids that would collide with other nodes. A changed lockfile that cannot be read means L3. Every entry also depends on one node for the whole lockfile, so a second-order hoisting move, a classic yarn peer and a phantom dependency reach every test that reaches a package ([DECISIONS 45](../DECISIONS.md)). One gap that can leave a test out of a static plan remains: a third-party package that loads a workspace member by a name it does not declare ([HANDOFF.md](../HANDOFF.md) §11). A record holds what was loaded ([DECISIONS 68](../DECISIONS.md)) |
| Global setup, `.env`, runner config | Global nodes hit all tests (L2). A project may name its own runner files in `configs`; a file it leaves out is then unseen by its tests, like an undeclared alias, until a plan compares the list with what a record says the runner loaded ([DECISIONS.md](../DECISIONS.md) entry 67) |
| Environment drift (Node version, OS, TZ, matrix cell, env vars) | Env fingerprint components; a mismatch means no proof |
| Test file itself changed, or a new test | In its own closure; new tests always run |
| Order dependence (`isolate: false`, pytest) | File or module units; OD tagging; warnings |
| Cached failure masquerading as pass | Only passing trusted records are evidence; known-failing tests always run |
| Record from an untrusted run | Lanes |
| Trommel bug (resolver, mapper, BFS) | Shadow mode for 4 clean weeks before enforcement; audit sampling; nightly full runs; independent naive verifier (P4); seeded-fault replay; incident workflow freezing the package |
| External services, network, time | Outside assumption A1 by definition. Documented; these tests show up in the flake ledger; nightly runs keep them exercised; a record older than the configured horizon is no longer evidence |
| Inputs read outside a test's own worker: transform and plugin configuration, global setup, files and packages the runner config names by a string | Three capture scopes (test file, worker, run), the runner's reported effective configuration, and escalation of any changed node that no test reaches ([ADR-0005](adr/0005-closure-equality-safety-criterion.md)) |
| A test file the runner would run and Trommel's own discovery does not find | The runner decides what a test is: `trommel run` also runs every discovered file the plan does not mention ([ADR-0004](adr/0004-test-file-selection-unit.md)) |
| An environment that differs between the plan job and the shard, or between matrix cells | Records are per environment, and equality is checked in the job that runs the test |
| A record made by unreviewed pull-request code, such as a narrowed test command | Only evidence-lane runs change shared state (§1.3); the runner's effective configuration is part of the environment |
| A module found only at run time that a new file would shadow | An uncertain file always counts as changed, unless the record carries resolution evidence for that importer |
| A quarantine caused by one pull request's own nondeterminism, or by an outage | No single pull request can quarantine a test; a burst of flips in one job is an environment incident ([ADR-0014](adr/0014-flake-decisions-sprt.md)) |
| A replaced Lite-mode map | Only trusted triggers on the default branch can write its cache scope, and the map names its origin ([ADR-0021](adr/0021-lite-mode-actions-cache.md)) |

The last seven rows were added on 2026-11-13. Two of them are built: inputs read outside a test's own worker (the escalation in M1, [DECISIONS.md](../DECISIONS.md) entry 29; the capture scopes and the reported configuration in M2, entries 64 and 66), and a module found only at run time (entries 23 and 64). The other five are decided and not yet built; [roadmap.md](roadmap.md) §6 says which milestone builds each.

### 2.2 Where could one tenant see another tenant's data?
| Vector | Mitigation |
|---|---|
| A new table without a policy | CI lint: every table has RLS enabled + forced + a policy, or the build fails |
| Pooled connection leaking tenant context | `SET LOCAL` per transaction only; no session-level `SET` anywhere (lint) |
| Owner or superuser bypass | App role without BYPASSRLS; FORCE RLS |
| Unique-constraint or FK covert channels | Tenant-scoped uniqueness; router table isolated |
| Workers processing many tenants | The job carries tenant_id; the worker sets context per job transaction; cross-tenant maintenance (GC, retention) uses a separate audited role |
| Blob dedup or cache confirmation attacks | No cross-tenant dedup; tenant-keyed caches |
| WebSocket topic guessing | Server-side topic resolution plus per-subscription authorization |
| Repo transfer or rename | Forge immutable ids; transfer detaches |
| Error messages revealing existence | Uniform 404 |
| OIDC token from repo A used for repo B | Claim match on repository_id plus owner_id against `oidc_trust` |
| Logs and traces with tenant data | Tenant ids hashed in telemetry; no payloads in spans |

### 2.3 What breaks at 10× scale (Anthropic's guidance: design v0 for 10–20× perceived load)
| Breaks | Mitigation |
|---|---|
| Execution volume | Online sufficient statistics (Beta, SPRT, CUSUM state are O(1) per test), so no history scans. Daily partitions with drop-based retention; rollups; an `ExecutionStore` interface keeps a ClickHouse adapter open for hosted scale only |
| Monorepo maps (100k files, 20k tests) | CSR plus per-package chunking and dedup; reverse BFS from Δ instead of closure enumeration; map LRU; selector in worker threads |
| Webhook storms from agent PR bursts (overnight and weekend spikes) | Fast acknowledge, queue, supersede per PR, coalesce check updates |
| GitHub secondary limits (500 writes/h) | ≤3 writes per run; job summaries |
| Hot tenant starving others | Stride-scheduling fairness and per-tenant quotas |
| Queue bloat or vacuum | Short rows, payload references to blobs, periodic partition rotation of `jobs` if needed |
| WebSocket fan-out | ids-only NOTIFY per API node; Redis pub/sub swap behind an interface if LISTEN saturates |
| Record overhead on huge suites | Record only what trusted lanes already run; nightly full record; function-level (not block-level) coverage |
| GC mark phase | Per-repo bounded GC, two-phase deletes |

### 2.4 The cheapest slice with real value in M1, given selection-first
- Per the sequencing decision, M1 has no ingest or UI. Its value is:
  - the **corpus collector**, started first, an asset that decays at 90 days;
  - the **walking skeleton** ([roadmap.md](roadmap.md) §5): shadow-mode `trommel plan` with why-paths in job summaries on the dogfood repo.
- Once M3 is done, **Lite mode** gives enforced selection in CI with no server.
- Accepted trade-off: flake value (the fastest-to-value feature) arrives only in M7. If the M4 kill gate fails, the pivot keeps the CLI, the GitHub integration and the map store.
