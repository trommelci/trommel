# M2 recorder spike: Vitest 3.0.6, 4.1.11, and 5.1.0 (2026-12-19)

- **Repository base:** `03b92fb` on branch `m2/recorder`.
- **Host environment:** Windows 11, Node `v26.4.0` (Windows) and Node `v22.22.1` (WSL Ubuntu, for preload silence check and corepack extraction).
- **Artifacts committed:**
  - Probe project: [probe/](2026-12-19-m2-recorder-spike/probe/) (`probe.config.ts`, `probe.workspace.ts`, 19 test files, helper, setup, globalSetup, `packages/linked`).
  - Setup script: [setup-probe.mjs](2026-12-19-m2-recorder-spike/setup-probe.mjs) — creates `node_modules/{local-pkg,local-esm-pkg,linked}`, the `src/link-dir` link, the initial git repository, and a `git worktree` variant (`node_modules/` is ignored by the root `.gitignore`).
  - Probe provider and preload: [probe-provider.mjs](2026-12-19-m2-recorder-spike/probe-provider.mjs) and [probe-preload.mjs](2026-12-19-m2-recorder-spike/probe-preload.mjs).
- **Scratch installs and dumps (not committed, under `C:\Users\ojass\Projects\trommel-spike\`):**
  - `v3` (`vitest@3.0.6`, `vite@6.2.0`), `v4` (`vitest@4.1.11`, `vite@8.3.8`), `v5` (run from `C:\Users\ojass\Projects\trommel-agy\node_modules\vitest\vitest.mjs` with `--root C:\Users\ojass\Projects\trommel-spike\v5`), plus `*-wt` git worktree variants, `v3-iso-false`, `s7-no-ws`, `s13-pnpm`, and `s13-yarn`.
  - **External root note for 5.1.0:** `v5` ran from outside the probe's root (`--root C:\Users\ojass\Projects\trommel-spike\v5`) with no `vitest` installed inside `v5/node_modules`. That changed two details only: `probe.config.ts` avoids `import ... from 'vitest/config'` (which would not resolve from `v5`), and V8/preload paths for Vitest's own runtime files resolve under `C:\Users\ojass\Projects\sieve\node_modules\vitest\...` (through the `trommel-agy/node_modules` junction) instead of `<probe>/node_modules/vitest/...`. Nothing in the answers for the probe's own files, containers, or lifecycle depends on it.

---

## S1. Windows (`onAfterSuiteRun`)

| Question | Vitest 3.0.6 (Vite 6.2.0) | Vitest 4.1.11 (Vite 8.3.8) | Vitest 5.1.0 (Vite 8.3.8) |
|---|---|---|---|
| Calls per test file (`iso` / `shared` / `threads` / `env2`) | 19 / 6 / 4 / 3 (1 per file) | 19 / 6 / 4 / 3 (1 per file) | 19 / 6 / 4 / 3 (1 per file) |
| `testFiles` form | 1-element array relative to `project.root`, e.g. `["test/07-fs-ops.test.ts"]` | 1-element array relative to `project.root`, e.g. `["test/12-fail.test.ts"]` | 1-element array relative to `project.root`, e.g. `["test/12-fail.test.ts"]` |
| `projectName` | `"iso"`, `"shared"`, `"threads"`, `"env2"` | `"iso"`, `"shared"`, `"threads"`, `"env2"` | `"iso"`, `"shared"`, `"threads"`, `"env2"` |
| `meta.environment` | `undefined` (sends `transformMode: "ssr"` instead) | `"ssr"` | `"ssr"` |

- **Dumps:** `out-v3-plain/main-*.json`, `out-v4-plain/main-*.json`, `out-v5-plain/main-*.json`.
- Even with `poolOptions.forks.singleFork: true` on `env2` in Vitest 3.0.6 (`out-v3-iso-false/main-*.json`), `onAfterRunFiles` in the worker still called `onAfterSuiteRun` once per file (`3` calls, 1 file each), though Vitest's `runFiles` passes the file list together so a custom test runner could batch them.

---

## S2. Worker reuse

| `(pool, isolate)` | Vitest 3.0.6 | Vitest 4.1.11 | Vitest 5.1.0 |
|---|---|---|---|
| `forks, isolate: true` (`iso`, 19 files) | 19 unique `pid:0`, `maxEval=1` (with root default `isolate: true`); **2 workers, `maxEval=10` when root sets `poolOptions.forks.isolate: false`** | 19 unique `pid:0`, `maxEval=1` | 19 unique `pid:0`, `maxEval=1` |
| `threads, isolate: true` (`threads`, 4 files) | 4 unique `pid:threadId` (`tid` 1..4 in 1 process), `maxEval=1` | 4 unique `pid:threadId` (`tid` 1..4 in 1 process), `maxEval=1` | 4 unique `pid:threadId` (`tid` 1..4 in 1 process), `maxEval=1` |
| `forks, isolate: false` (`shared`, 6 files) | **6 unique `pid:0`, `maxEval=1`** when root leaves `poolOptions.forks.isolate` unset; 2 workers (`maxEval=3`) when root sets `poolOptions.forks.isolate: false` | 2 unique `pid:0`, `maxStart=5, maxEval=5, maxStop=4` (worker `7848:0` ran 5 files) | 2 unique `pid:0`, `maxStart=5, maxEval=5, maxStop=4` (worker `16240:0` ran 5 files) |
| `forks, isolate: false` (`env2`, 3 files) | 3 unique `pid:0`, `maxEval=1` (1 worker, `maxEval=3` under `singleFork: true`) | 2 unique `pid:0`, `maxStart=2, maxEval=2, maxStop=1` | 2 unique `pid:0`, `maxStart=2, maxEval=2, maxStop=1` |

- **Critical Vitest 3.0.6 findings:**
  1. In `v3/node_modules/vitest/dist/chunks/resolveConfig.BbcK25zb.js` (lines 6767 and 6954), `createForksPool` and `createThreadsPool` read `isolated` only from the **root** `ctx.config.poolOptions?.<pool>?.isolate ?? true` (ignoring per-project `isolate` and per-project `poolOptions.<pool>.isolate`). Verified in `out-v3-plain` (`shared` had `isolate: false` but got 6 fresh workers) and `out-v3-iso-false` (`iso` had `isolate: true` but reused 2 workers because root had `poolOptions.forks.isolate: false`).
  2. `createForksPool` also sends every spec whose project sets `poolOptions.forks.singleFork` (lines 6823–6904) to one `runFiles` call regardless of `isolate`, and `createThreadsPool` does the same for `poolOptions.threads.singleThread` (lines 7013–7102). Verified in `out-v3-iso-false` where `env2` (`poolOptions.forks.singleFork: true`) ran all 3 files in 1 worker (`maxEval=3`). Thus a project with `singleFork` or `singleThread` (its own or the root's) is not isolated on Vitest 3.
- **Lifecycle finding (`startCoverage`/`stopCoverage`):** When workers are reused (`v4`/`v5` `shared`), Vitest still calls `startCoverage` -> `takeCoverage` -> `stopCoverage` for **each file** (`maxStart=5, maxEval=5, maxStop=4`).

---

## S3. Script forms and binary-mode coverage

| Script kind | Vitest 3.0.6 (Vite 6.2.0) | Vitest 4.1.11 (Vite 8.3.8) | Vitest 5.1.0 (Vite 8.3.8) |
|---|---|---|---|
| Transformed module (`src/a.ts`) | `file:///.../v3/src/a.ts` | `file:///.../v4/src/a.ts` | `file:///.../v5/src/a.ts` |
| Test file (`test/01-static.test.ts`) | `file:///.../v3/test/01-static.test.ts` | `file:///.../v4/test/01-static.test.ts` | `file:///.../v5/test/01-static.test.ts` |
| Setup file (`probe.setup.ts`) | `file:///.../v3/probe.setup.ts` | `file:///.../v4/probe.setup.ts` | `file:///.../v5/probe.setup.ts` |
| Externalized CJS (`local-pkg`) | `file:///.../v3/node_modules/local-pkg/index.cjs` | `file:///.../v4/node_modules/local-pkg/index.cjs` | `file:///.../v5/node_modules/local-pkg/index.cjs` |
| Externalized ESM (`local-esm-pkg`) | `file:///.../v3/node_modules/local-esm-pkg/index.mjs` | `file:///.../v4/node_modules/local-esm-pkg/index.mjs` | `file:///.../v5/node_modules/local-esm-pkg/index.mjs` |
| `?raw` (`src/data.txt?raw`) | `file:///.../v3/src/data.txt` (no `?raw`) | `file:///.../v4/src/data.txt%3Fraw` (`%3Fraw`) | `file:///.../v5/src/data.txt%3Fraw` (`%3Fraw`) |
| Virtual module (`virtual:probe-mod`) | `file:///C:/Users/ojass/Projects/trommel-agy/m2-recorder/%00virtual:probe-mod` | `\u0000virtual:probe-mod` | `\u0000virtual:probe-mod` |
| `.probe` module (`src/sample.probe`) | `file:///.../v3/src/sample.probe` | `file:///.../v4/src/sample.probe` | `file:///.../v5/src/sample.probe` |
| Workspace link (`linked`) | `file:///.../v3/packages/linked/index.mjs` | `file:///.../v4/packages/linked/index.mjs` | `file:///.../v5/packages/linked/index.mjs` |
| CSS (`src/style.css`) | `file:///.../v3/src/style.css` | `file:///.../v4/src/style.css` | `file:///.../v5/src/style.css` |

- **Two `scriptLocation` edge cases observed:**
  1. **Vite 8 `?raw`:** V8 reports `file:///.../src/data.txt%3Fraw`. `fileURLToPath` decodes `%3F` to `?` (`C:\...\data.txt?raw`). Calling `realpathSync` before stripping the `?query` throws `ENOENT`/`EINVAL`, so `scriptLocation` must strip `?query` before calling `realpathSync` (otherwise a `?raw` file behind a symlink would miss `realpath`).
  2. **Vite 6 virtual module:** V8 reports `file:///<cwd>/%00virtual:probe-mod`. `fileURLToPath` turns `%00` into a literal `\0` inside `<cwd>\0virtual:probe-mod`, which would match a repository root if `cwd` is the repository! `scriptLocation` must detect `/%00` (or `\0` after `fileURLToPath`) and return `\0virtual:...` rather than resolving it as a repository path.
- **Binary-mode coverage (`shared`) — probe session restart vs single-session takes:** In the probe, `stopCoverage` called `Profiler.stopPreciseCoverage`, disconnected the session, and deleted its state (`probe-provider.mjs` lines 426–448), and Vitest called `stopCoverage` after each task. Because `startCoverage` opened a new session for the next task, every window of the reused `shared` worker in `out-v4-plain` (`worker 7848:0`, 5 windows) and `out-v5-plain` (`worker 16240:0`, 5 windows) ran in a fresh restarted session rather than consecutive takes of one session. For example, in `v5` `worker 16240:0`:
  - window 2 (`test/18-shared-c.test.ts`): `shared-mod.ts` executed `["(anon)", "(anon)", "(anon)", "sharedC"]`;
  - window 3 (`test/09-env.test.ts`, does not import `shared-mod.ts`): `shared-mod.ts` did not appear as `ran: true` at all;
  - window 4 (`test/17-shared-b.test.ts`): `shared-mod.ts` executed `["(anon)", "sharedB"]` (not `sharedC`);
  - window 5 (`test/16-shared-a.test.ts`): `shared-mod.ts` executed `["(anon)", "sharedA"]` (not `sharedC` or `sharedB`).
  That observation shows what a stop-and-restart produces, not what `Profiler.takePreciseCoverage` in one session does. A direct check ([coverage-check.mjs](2026-12-19-m2-recorder-spike/coverage-check.mjs), run on Windows Node `v26.4.0` and WSL Node `v22.22.1`) settles the single-session behavior:
  - in one binary-mode session (`callCount: false, detailed: false`), a function `f()` called after a take is **not** reported again (`w1_ranF: ["(top)", "f"]`, `w2_ranFAgain: []`, `w3_nothingRan: []`);
  - in count mode (`callCount: true`), it is reported again (`w2_ranFAgain: ["f"]`);
  - after `Profiler.stopPreciseCoverage` and a new `Profiler.startPreciseCoverage`, it is reported again (`w4_afterRestart_ranF: ["f"]`).
  Therefore (DECISIONS 66 item 2), the recorder keeps one session per worker and its `stopCoverage` does nothing (a stopped session would leave a reused worker's later windows empty); a reused worker's windows share one worker scope (DECISIONS 64 item 3).

---

## S4. Resolution coverage

| Import form | Vitest 3.0.6 (Vite 6.2.0) | Vitest 4.1.11 (Vite 8.3.8) | Vitest 5.1.0 (Vite 8.3.8) |
|---|---|---|---|
| Static (`../src/a.ts`, `./b.ts`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) |
| `import(name)` (`name = '../src/dyn-target.ts'`) | `environments.ssr.pluginContainer` & `vite.pluginContainer` (with `importer`) | **`environments.ssr.pluginContainer` with `rawId: "/src/dyn-target.ts"`, `importer: null`** | **`environments.ssr.pluginContainer` with `rawId: "/src/dyn-target.ts"`, `importer: null`** |
| `createRequire` (`../src/local.cjs`, `local-pkg`) | `Module._resolveFilename` (with `parent.filename`) | `Module._resolveFilename` (with `parent.filename`) | `Module._resolveFilename` (with `parent.filename`) |
| `import.meta.glob` (eager & lazy) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) |
| `vi.mock('../src/b')` | `environments.ssr.pluginContainer` & `vite.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) |
| `.css` (`../src/style.css`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) |
| `.probe` + `addWatchFile` partial | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) |
| Workspace link (`linked`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) |
| `?raw`, `virtual:probe-mod`, `local-esm-pkg` | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) | `environments.ssr.pluginContainer` (with `importer`) |

- **Object to wrap:** `project.vite.environments.*.pluginContainer` on **both** Vite 6 (`ssr` got 266 calls vs `vite.pluginContainer`'s 133 delegated calls) and Vite 8 (`environments.ssr.pluginContainer` got 235 calls in v4 / 129 in v5; `environments.__vitest__.pluginContainer` got `globalSetup`; `vite.pluginContainer` got 0 calls and triggers a deprecation getter if `future.removeServerPluginContainer === 'warn'`). On Vitest 5.1.0, inline projects share the root Vite server (`sharedViteServer: true`), so only `iso` has unwrapped containers while `shared`/`threads`/`env2` reuse them.
- **Two cases where `resolveId` loses `(importer, specifier)` on Vitest 4/5:**
  1. **Relative runtime `import(variable)` in `ModuleRunner`:** Vite 8's `ModuleRunner` (`vite/dist/node/module-runner.js:1221`) resolves `dep[0] === '.'` in the worker via `posixResolve(posixDirname(url), dep)` to `'/src/dyn-target.ts'` before invoking `fetchModule`, and Vitest's `fetchModule` (`index.Di8au7q4.js:953`) skips `pluginContainer.resolveId(url, importer)` when `url[0] === '/'`, calling `ensureEntryFromUrl('/src/dyn-target.ts')` -> `resolveId('/src/dyn-target.ts', undefined)`. So `src/dyn-target.ts` only reached `resolveId` with `importer: null`.
  2. **Vitest 4/5 module cache (`experimental.fsModuleCache` on 4.1.11, `fsModuleCache` on 5.1.0):**
     - Vitest 4.1.11 has `experimental.fsModuleCache` (off by default; `cli-api.CnMVyzaz.js` lines 971 and 9328), which caches transformed modules under `node_modules/.experimental-vitest-cache/` (line 640) or `experimental.fsModuleCachePath`, skips transform on cache hits, and loses the same `resolveId` calls with `importer`. It exposes `ctx._fsCache.defineCacheKeyGenerator(callback)` (`cli-api.CnMVyzaz.js` line 643).
     - Vitest 5.1.0 enables `fsModuleCache` by default (`index.Di8au7q4.js` line 9239) under `node_modules/.vitest-cache/` (`cli-api.COfZo8lK.js` line 5965) or `fsModuleCachePath`. When it holds cached transforms (e.g. from an earlier `npm test` or `trommel record`), Vitest 5 skips `transform`/`importAnalysis`, so `resolveId` is never called with an `importer` for cached modules:
       - `out-v5-warm`: total `resolveCalls` dropped to `127`, with only **`5`** having an `importer` (`04-glob`, `05-mock`, `globalSetup`).
       - `out-trommel-v5` (warm): **`56` of `454`** calls had an `importer`; **`68` repository files** hit `resolveId` only with `importer: null`.
       - `out-trommel-v5-nocache` (`--experimental.fsModuleCache=false`): **`523` of `830`** calls had an `importer`; **`0`** repository files lacked an `importer`.
       - `FileSystemModuleCache` (`cli-api.COfZo8lK.js` line 5971) exposes `defineCacheKeyGenerator(config, callback)` (returning `false` bails out of `fsModuleCache`).

---

## S5. Preload reach and main-process children

| Question | Vitest 3.0.6 | Vitest 4.1.11 | Vitest 5.1.0 |
|---|---|---|---|
| Main `argv[1]` / `isMainThread` | `.../node_modules/vitest/vitest.mjs`, `true` | `.../node_modules/vitest/vitest.mjs`, `true` | `.../node_modules/vitest/vitest.mjs`, `true` |
| Fork worker `argv[1]` / `isMainThread` | **`.../node_modules/tinypool/dist/entry/process.js`**, `true` | `.../node_modules/vitest/dist/workers/forks.js`, `true` | `.../node_modules/vitest/dist/workers/forks.js`, `true` |
| Thread worker `argv[1]` / `isMainThread` | **`.../node_modules/tinypool/dist/entry/worker.js`**, `false` | `.../node_modules/vitest/dist/workers/threads.js`, `false` | `.../node_modules/vitest/dist/workers/threads.js`, `false` |
| Preload ran in main / forks / threads | Yes / Yes / Yes | Yes / Yes / Yes | Yes / Yes / Yes |
| Preload saw `probe.config.ts` / `probe.helper.ts` | `probe.config.ts`: Yes; `probe.helper.ts`: `promises.readFile` (and `esbuild.exe` bundled config) | `probe.config.ts`: Yes (`statSync`); `probe.helper.ts`: bundled via native `rolldown` (`configFileDependencies` lists it) | `probe.config.ts`: Yes; `probe.helper.ts`: Yes (`readFileSync`) |
| Main-process child processes (`preload`) | `fork` `tinypool/.../process.js`; `Worker` `tinypool/.../worker.js`; `spawn` `esbuild.exe` `["--service=0.25.12","--ping"]`; **`spawnSync` `node.exe -p ...process.report.getReport()`** (Rollup 4); **`exec` `"net use"`** (Vite 6) | `fork` `vitest/dist/workers/forks.js`; `Worker` `vitest/dist/workers/threads.js` | `fork` `vitest/dist/workers/forks.js`; `Worker` `vitest/dist/workers/threads.js` |
| Printed on Node 22 / Node 26 | Nothing on Node `22.22.1` (WSL) or `26.4.0` (Windows) | Nothing on Node `22.22.1` (WSL) or `26.4.0` (Windows) | Nothing on Node `22.22.1` (WSL) or `26.4.0` (Windows) |

- **Worker exit note:** Vitest kills/terminates fork and thread workers without firing `process.on('exit')` (only main and `node -e 0` triggered `'exit'` in `probe-preload.mjs`; workers flushed only when `probe-provider.mjs` invoked `flush()` in `takeCoverage`/`stopCoverage`).
- **Node 22.18 note:** Node `22.18` is not installed locally; silence was verified on Node `22.22.1` (WSL) and Node `26.4.0` (Windows).

---

## S6. `.vite-temp` and main-process writes under root

| Writes under root | Vitest 3.0.6 (Vite 6.2.0) | Vitest 4.1.11 (Vite 8.3.8) | Vitest 5.1.0 (Vite 8.3.8) |
|---|---|---|---|
| `node_modules/.vite-temp/` | 5x `promises.mkdir`, `promises.writeFile`, `realpathSync`, `readFileSync`, `unlink` of `probe.config.ts.timestamp-*.mjs` | 5x `promises.mkdir`, `promises.writeFile`, `realpathSync`, `readFileSync`, `unlink` | 1x `promises.mkdir`, `promises.writeFile`, `realpathSync`, `readFileSync`, `unlink` (1x on Trommel) |
| `node_modules/.vite/` | `promises.writeFile` (`results.json`) | `promises.writeFile` (`vitest/<hash>/results.json`) | `promises.mkdir`, `writeFileSync` (`CACHEDIR.TAG`), `promises.writeFile` + `promises.rename` |
| **`node_modules/.vitest-cache/` / `.experimental-vitest-cache/`** | None | None in probe (`experimental.fsModuleCache` off by default); `node_modules/.experimental-vitest-cache/` when enabled | **`mkdirSync` (5x), `writeFileSync` (`CACHEDIR.TAG`), `promises.writeFile` + `promises.rename` (2–34x)** |

- Every main-process write under the root landed in `node_modules/.vite-temp/`, `node_modules/.vite/`, `node_modules/.experimental-vitest-cache/` (Vitest 4.1.11 when `experimental.fsModuleCache` is enabled), or `node_modules/.vitest-cache/` (Vitest 5.1.0).

---

## S7. `.git`

| Run | Vitest 3.0.6 | Vitest 4.1.11 | Vitest 5.1.0 |
|---|---|---|---|
| Probe (`.git` dir, with `workspaces`) | 0 `.git` accesses | 0 `.git` accesses | 0 `.git` accesses |
| Probe worktree (`.git` gitdir file, with `workspaces`) | 0 `.git` accesses | 0 `.git` accesses | 0 `.git` accesses |
| `s7-no-ws` (`.git` dir, no `workspaces`) | 0 `.git` accesses | 0 `.git` accesses | 0 `.git` accesses |
| `s7-no-ws-wt` (`.git` gitdir file, no `workspaces`) | 0 `.git` accesses | 0 `.git` accesses | 0 `.git` accesses |
| Trommel suite (`.git` gitdir file, `vitest` 5.1.0) | — | — | 0 `.git` accesses (outside `git` CLI subprocess tests) |

- Both Vite 6 (`dep-ByPKlqZ5.js:43829`) and Vite 8 (`node.js:20849`) define `ROOT_FILES = ["pnpm-workspace.yaml", "lerna.json"]` in `searchForWorkspaceRoot`, so Vite never stats `.git`.

---

## S8. Main-process stats

| Run | Transformed modules | Main-process `stat` / `lstat` / `access` / `exists` / `realpath` total | Hit transformed modules | Hit anything else |
|---|---|---|---|---|
| Probe (`v3`, Vite 6.2.0) | 35 | 2,104 | **631** | 1,473 |
| Probe (`v4`, Vite 8.3.8) | 34 | 1,378 | **191** | 1,187 |
| Probe (`v5`, Vite 8.3.8) | 34 | 777 | **47** | 730 |
| Trommel (`v5`, warm `.vitest-cache`) | 167 | 2,192 | **42** | 2,150 |
| Trommel (`v5`, `--experimental.fsModuleCache=false`) | 167 | 978 | **42** | 936 |

- Vite 6's JS resolver stats resolved modules heavily (`631` hits), while Vite 8's native Oxc resolver performs most module-resolution stats in Rust outside Node `fs` (`42`–`191` hits from config/load/fs checks). In all versions, main-process stats hit transformed modules.

---

## S9. Clock skew

Measured as `max |(worker.originPlusNow - worker.dateNow) - (main.originPlusNow - main.dateNow)|`:

| Run | Max gap (ms) | Median gap (ms) |
|---|---|---|
| Probe (`v3`) | **2.460 ms** | 0.459 ms |
| Probe (`v4`) | **3.820 ms** | 0.500 ms |
| Probe (`v5`) | **8.070 ms** | 0.603 ms |
| Trommel (`v5`, warm) | **4.145 ms** | — |
| Standalone `node -e` children (6 spawns) | **2.778 ms** | — |

- **Exceeds the 1 ms default on Windows.** Across separate Node processes on Windows, comparing `performance.timeOrigin + performance.now()` against `Date.now()` shows multi-millisecond offsets between processes (`timeOrigin` and `Date.now()` are sampled at different resolutions on process boot).

---

## S10. One worker, two environments

| Question | Vitest 3.0.6 | Vitest 4.1.11 | Vitest 5.1.0 |
|---|---|---|---|
| Any worker shared between `shared` and `env2` (`maxWorkers: 2`) | No (`cross-project workers: []`) | No (`cross-project workers: []`) | No (`cross-project workers: []`) |
| Any worker shared with `--maxWorkers=1` | — (`env2` used `singleFork: true`, separate group) | No (`shared` and `env2` got separate workers) | No (`shared` and `env2` got separate workers) |
| `PROBE_ENV` applied before `startCoverage` (`env2`) | Yes (`startEnv.PROBE_ENV === "x"`, `takeEnv.PROBE_ENV === "x"`) | Yes (`startEnv.PROBE_ENV === "x"`, `takeEnv.PROBE_ENV === "x"`) | Yes (`startEnv.PROBE_ENV === "x"`, `takeEnv.PROBE_ENV === "x"`) |

---

## S11. Stores (results cache and `experimental.recordDependencies`)

| Store | Vitest 3.0.6 | Vitest 4.1.11 | Vitest 5.1.0 |
|---|---|---|---|
| Vitest results cache | `<vite cacheDir>/results.json` (`node_modules/.vite/results.json`) | `<vite cacheDir>/results.json` (`node_modules/.vite/vitest/<hash>/results.json`) | `<vite cacheDir>/results.json` (`node_modules/.vite/vitest/<hash>/results.json`) |
| Vitest `fsModuleCache` | N/A | **`node_modules/.experimental-vitest-cache/`** (`experimental.fsModuleCache`, off by default) | **`node_modules/.vitest-cache/`** (`_metadata.json`, `CACHEDIR.TAG`, hashed blobs) |
| `experimental.recordDependencies` | Not present | Not tested | `node_modules/.vite/vitest/<hash>/dependencies.json` (`<vite cacheDir>/dependencies.json`) |

- **How `experimental.recordDependencies` is enabled (Vitest 5.1.0):** CLI `--experimental.recordDependencies` (or `--sinceLastRun`, which sets `experimental.recordDependencies = true` and `experimental.vcsProvider = 'mtime'`), or config `test: { experimental: { recordDependencies: true } }` (requires `cache` enabled).
- **Schema observed in `v5/node_modules/.vite/vitest/da39a3ee5e6b4b0d3255bfef95601890afd80709/dependencies.json`:** JSON `{ version: 2, projects: { [name]: { modules: string[], config: { at, deps }, files: { [testFile]: { at, deps: number[] } } } } }`.

---

## S12. Failure (`PROBE_FAIL=1` with `--coverage.reportOnFailure=true`)

| Question | Vitest 3.0.6 | Vitest 4.1.11 | Vitest 5.1.0 |
|---|---|---|---|
| Exit code | 1 | 1 | 1 |
| `generateCoverage` called | Yes (`called: true`) | Yes (`called: true`) | Yes (`called: true`) |
| `ctx.state.getFiles()` states | `{ pass: 31, fail: 1 }` (`test/12-fail.test.ts` -> `"fail"`) | `{ pass: 31, fail: 1 }` (`test/12-fail.test.ts` -> `"fail"`) | `{ pass: 31, fail: 1 }` (`test/12-fail.test.ts` -> `"fail"`) |

---

## S13. Global stores (pnpm 10 and Yarn 4)

Installed `ms@2.1.3` (`--ignore-scripts` / `enableScripts: false`) using `pnpm@10.34.10` (`enableGlobalVirtualStore: true`, `storeDir: C:/Users/ojass/Projects/trommel-spike/s13-pnpm-store`) and `yarn@4.19.0` (PnP, `enableGlobalCache: true`, `YARN_GLOBAL_FOLDER=C:\Users\ojass\Projects\trommel-spike\s13-yarn-global`), extracted via WSL corepack (`0.24.0`, since Node 26 on Windows omits corepack) and executed on Windows Node `26.4.0` with Vitest `5.1.0`.

| Manager | Script URL V8 ran | Realpath / normalized path | `mapLocation(..., 'run', ctx)` |
|---|---|---|---|
| pnpm `10.34.10` (`enableGlobalVirtualStore: true`) | `file:///C:/Users/ojass/Projects/trommel-spike/s13-pnpm-store/v10/links/@/ms/2.1.3/bcfd48c79317f4181734b6920863f6f081663047d49189911081d1f6d8bd10bb/node_modules/ms/index.js` | `C:\Users\ojass\Projects\trommel-spike\s13-pnpm-store\v10\links\@\ms\2.1.3\...\node_modules\ms\index.js` | `{ kind: 'none', why: 'outside' }` |
| Yarn `4.19.0` (PnP, `enableGlobalCache: true`) | `file:///C:/Users/ojass/Projects/trommel-spike/s13-yarn-global/cache/ms-npm-2.1.3-81ff3cfac1-10c0.zip/node_modules/ms/index.js` | `C:\Users\ojass\Projects\trommel-spike\s13-yarn-global\cache\ms-npm-2.1.3-81ff3cfac1-10c0.zip\node_modules\ms\index.js` | `{ kind: 'none', why: 'outside' }` |

- Note: Under Yarn 4 PnP, `.pnp.cjs` inside the repository (`s13-yarn/.pnp.cjs`) also ran (`{ kind: 'nodes', nodes: ['f:.pnp.cjs'] }`).

---

## S14. The evidence contract (DECISIONS 64 item 5)

- **Time:** `performance.timeOrigin + performance.now()` works before reads/stats/lists and after writes/removes; cross-process comparisons on Windows see S9's 2.5–8.1 ms clock quantization skew.
- **Paths and Windows drive-letter case:** `fs.realpathSync.native` on Windows returns uppercase `C:\Users\ojass\Projects\trommel-spike\v5` for both `c:/users/...` and `C:/Users/...`. `scriptLocation` must handle Vite 8's `%3F` query encoding before `realpathSync` and Vite 6's `file://.../%00virtual:...` (S3).
- **Bookkeeping:** Met once `node_modules/.vite-temp/` (all majors) and Vitest's module cache (`node_modules/.experimental-vitest-cache/` on Vitest 4.1.11 when enabled, `node_modules/.vitest-cache/` on Vitest 5.1.0) are included alongside Vite's `cacheDir`.
- **Resolutions:** See S4 regarding Vitest 4/5 `ModuleRunner` relative `import(var)` (`importer: null`) and Vitest 4/5 `fsModuleCache`.

---

## S15. Native ESM loads (unexplained repository scripts)

| Run | Repository files run without wrapped `resolveId` or `require` | Notes |
|---|---|---|
| Probe (`v3`, `v4`, `v5`) | **0** | — |
| Trommel (`v5`, warm `.vitest-cache`) | 0 (if `importer: null` targets count), **68** (if requiring non-null `importer`) | `75 passed / 1 failed` (`publish.test.ts` 8 tests fail due to `safe.bareRepository=explicit`, identical to plain `npm test`: 1813 passed, 8 failed) |
| Trommel (`v5`, `--experimental.fsModuleCache=false`) | **0** | All 523 repo imports reached `resolveId` with `importer`; exact same `1813 passed / 8 failed` (`publish.test.ts`) as plain `npm test` |

---

## Summary: defaults of "What the spike decides"

**Defaults that held:**
- **S1** (1 `onAfterSuiteRun` per test file, `testFiles` relative to project root; note `meta.environment` is `undefined` on 3.0.6).
- **S8** (main-process stats hit transformed modules on every major — `631`, `191`, and `47` in the probe, and `42` on Trommel — with the caveat that Vite 8's native resolver performs most resolution stats in Rust outside Node `fs`, so it does not stat every resolved module via Node).
- **S10** (`shared` and `env2` never shared a worker even with `maxWorkers=1`; `env` applies before `startCoverage`).
- **S11** (results cache under Vite's `cacheDir`, `recordDependencies` readable at `<vite cacheDir>/dependencies.json`; add `.experimental-vitest-cache` on 4.1.11 and `.vitest-cache` on 5.1.0).
- **S12** (`generateCoverage` runs on failure with `reportOnFailure: true`, states reported by `ctx.state.getFiles()`).
- **S13** (pnpm 10 global virtual store and Yarn 4 global cache map to `outside`).
- **S14** (evidence contract can be met with the S3, S4, S6, S9 adjustments).
- **S15** (0 unexplained native ESM loads in Trommel's suite when `fsModuleCache` is bypassed).

**Defaults that did not hold (for Task 2 / DECISIONS 66):**
- **S2 (`versions.ts`):** In Vitest 3.0.6, `createForksPool`/`createThreadsPool` read `isolate` from root `ctx.config.poolOptions.<pool>.isolate` (not per-project `isolate`), and send any project whose own or root `poolOptions` sets `singleFork` or `singleThread` to one `runFiles` call (`out-v3-iso-false` ran `env2`'s 3 files in 1 worker, `maxEval=3`). Either root `isolate: false` or `singleFork`/`singleThread` makes a project not isolated on Vitest 3.
- **S3 (`scriptLocation`):** Vite 8 reports `?raw` as `%3Fraw` in `file:` URLs (must strip query before `realpathSync`); Vite 6 reports virtual modules as `file:///<cwd>/%00virtual:...` (must strip/recognize `\0` virtual id before mapping to repo).
- **S4 (`versions.ts` clearing):** On Vitest 4 & 5 (`ModuleRunner`), runtime relative `import(variable)` (`dep[0] === '.'`) resolves in the worker and reaches `resolveId` with `importer: null`; Vitest 4.1.11 (`experimental.fsModuleCache`, off by default) and Vitest 5.1.0 (`fsModuleCache`, on by default) skip `resolveId` on cached modules unless disabled via `defineCacheKeyGenerator(() => false)` on `ctx._fsCache` (4.1.11) or `ctx.cache._modules` (5.1.0).
- **S5 (`processRole`, `mainAllowedChild`):** Vitest 3.0.6 workers run under `/node_modules/tinypool/dist/entry/{process,worker}.js` (not `/node_modules/vitest/`); Vite 6 / Vitest 3 on Windows also spawns `exec('net use')` and `spawnSync('node', ['-p', '...getReport()...'])` alongside `esbuild --service`.
- **S6 (`bookkeeping`):** Vitest 4.1.11 (when `experimental.fsModuleCache` is on) and 5.1.0 also write Vitest's module cache directory (`node_modules/.experimental-vitest-cache/` on 4.1.11, `node_modules/.vitest-cache/` on 5.1.0, or `fsModuleCachePath`) outside Vite's `cacheDir`.
- **S7 (`observe.ts`):** Vite 6 and Vite 8 never stat `.git` (0 accesses across all runs, with or without `workspaces`, directory or gitdir `.git`).
- **S9 (Clock skew):** Measured cross-process skew on Windows is **2.46–8.07 ms** (exceeds 1 ms; Task 2 takes this to Ojas).
