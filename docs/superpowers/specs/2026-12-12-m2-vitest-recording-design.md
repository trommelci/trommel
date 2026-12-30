# M2, dynamic recording with Vitest: design

- **Written:** 2026-12-12, at `main` = `2fef7ea` (M1 done, DECISIONS 62; engine `trommel-static-6`).
- **Status:** approved 2026-12-12.
- **Scope:** milestone M2 of [roadmap](../../roadmap.md) §1, narrowed on 2026-12-12 (§0), with M2's row of roadmap §6 and [HANDOFF.md](../../../HANDOFF.md) §10 item 19.
- **Decided already, and not reopened here:**
  - [ADR-0005](../../adr/0005-closure-equality-safety-criterion.md): what a record stores, the closure C_R(t) over the union graph, the digest's framing, the three capture scopes, the conditions of a safe skip.
  - ADR-0002 (no runtime dependencies in the CLI), ADR-0003 (file-level nodes), ADR-0004 (the test file is the unit).
  - [DECISIONS.md](../../../DECISIONS.md) entry 59: three gaps suspended to M2.
  - The safety bar: a gap that can skip a test is fixed in the milestone that finds it, coarse and sound if need be; precision waits for M4.

## 0. Decisions (2026-12-12)

1. **Jest moves after K1.** M2 records Vitest only, and T7 is measured on Vitest. prettier, the only Jest repository among the clones, is recorded later. This takes the foundation review's advice (roadmap §6, last paragraph).
2. **The open-source suites run locally in WSL, with no container.** The replay container stays in M4. The downloads are an official Node build (about 30 MB) and three installs (about 0.5 to 0.8 GB together, estimated from lockfile sizes); each is asked for first.
3. **The recorder plugs into Vitest as its coverage provider** (approach 1 of §3). Nothing in a project's files changes.
4. **A preload hooks Vitest's main process from its first line.** `trommel record` adds the recorder's hooks to `NODE_OPTIONS`, so the reads and child processes of Vitest's start-up (its config, its plugins) are seen before the provider loads (§5.2). Without it, a start-up read that leaves no trace in the final configuration would be a gap, which the safety bar does not allow.
5. **A record may clear an uncertain node's causes about which imports a file has, never those about where an import resolves** (§4.4). Plan 3 measures how many tests this frees.

## 1. Intent

M3's safe mode skips a test only on a trusted passing record of it (ADR-0005). Until records exist nothing can be enforced (HANDOFF §10 item 5), and M4's replay has nothing to check a selection against. M2 makes records: for every test file that passes, what it loaded and read, joined with the static graph into a closure of (node, hash) pairs that M3 can check against any later tree.

The static graph cannot see what is decided at run time: files read through `fs`, a module a runner's alias or config chose, inputs a transform read, the module a non-literal import picked. Records see these, and they are where the three gaps of DECISIONS 59 are decided. M2 also measures what recording costs (T7) and how much of each suite it can vouch for.

## 2. Goals, non-goals, anti-goals

**Goals** (roadmap §1's exit criteria, as narrowed):
1. The record contract is a DECISIONS entry before any record is written (§4).
2. `trommel record -- <vitest command>` writes a record for every test file that passed (§5.3).
3. Records for Trommel's own repository and three open-source ones: excalidraw (Vitest 3.0), vuejs/core (4.1) and hono (5.0) (§8).
4. Merging records is deterministic under any order of shards (§6.2).
5. Every script the recorder cannot map to a node is flagged (§4.6).
6. T7 is measured: binary and count mode against a plain run, on the four repositories (§9.1).
7. The cross-check against Vitest's `experimental.recordDependencies` (§9.2).
8. Each gap of DECISIONS 59 is decided, with a fixture (§7).

**Non-goals.**
- Jest, until after K1.
- Using a record to select: union assembly, record validity, SMAP's record layer, `trommel run`, the per-shard environment check. All are M3's.
- Recording in CI, keeping records in `actions/cache` (M3), uploading them (M5).
- Following subprocesses. A test file that starts one is flagged (§4.6). Following Node children is a precision lever for M4.
- Vitest's browser mode and typecheck mode. Such a project is reported as not recorded.
- Vitest before 3.0.
- The replay container and the run-all and `vitest related` baselines (M4).
- Any change to what the static map holds. The engine stays `trommel-static-6`, and no golden hash moves. (The builder's tag on each uncertainty cause, §4.4, lives beside the map.)

**Anti-goals.**
- A record that silently leaves out something the recorder saw. Evidence that cannot be pinned to one test goes to a wider scope or raises a flag; it is never dropped.
- A records file whose bytes depend on shard order, worker scheduling or the machine's paths.
- A recorded run whose outcome differs from a plain run's. Recording observes; it never changes a result or the exit code.
- An edit to a project's files, its config included.
- An overhead result left out because it misses T7.

## 3. Approaches

How the recorder hooks into Vitest. Every approach needs code in Vitest's workers (what a test file loads and reads) and in its main process (Vite's transforms and resolutions, the effective configuration).

1. **A coverage provider, with no config change (chosen, §0).** `trommel record` adds `--coverage.enabled --coverage.provider=custom --coverage.customProviderModule=<recorder>` to the command. Vitest's custom provider API has a worker half (`startCoverage`, `takeCoverage`, `stopCoverage`) and a main half (`initialize(ctx)`, and `onAfterSuiteRun(meta)` with `testFiles` and `projectName`). Both are in Vitest 3.0 (read from its source at `v3.0.0`) and 5.1 (the foundation review). `coverage` is a root-only option (Vitest's `NonProjectOptions`), so one flag covers every project of a multi-project repository, and old commits replay unchanged, which M4 needs. The costs: the provider loads only after Vitest has read its config and built its plugins, so the main process's start-up needs a preload (§0, §5.2); resolution evidence and transform-time reads come from Vite's server internals, which change between Vite majors, so they sit behind small adapters (§5.4); and a record run produces no coverage report of the project's own.
2. **A plugin the project adds** (`plugins: [trommel()]`). Vite's public `resolveId` and `load` hooks would give resolutions and transform reads. But every repository needs a config edit, projects do not inherit root plugins by default, and M4 would have to patch the configs of every commit it replays. Rejected.
3. **A preload in every process** (`NODE_OPTIONS=--import …`). It follows Node children for free, but it still needs Vitest's hooks to know which test file a read belongs to, and a project's own scripts can overwrite `NODE_OPTIONS`. Rejected as the design. Approach 1 borrows it for the main process's start-up only (§0, §5.2), and it stays the lever for following Node subprocesses in M4.

## 4. The record contract

These are the choices ADR-0005 left to M2: the foundation review's C1 item 4, C3 item 4, H1, H4 and L7. They become one DECISIONS entry at the start of the first plan (§10), before any record is written.

### 4.1 The records file

`trommel record` writes one canonical JSON file (`canonicalJson`: sorted keys, no whitespace) in format `trommel-records-1`. JSON serves through M2; M3 folds records into SMAP's record layer (ADR-0009).

```json
{ "format": "trommel-records-1", "configs": { … }, "records": [ … ], "unrecorded": [ { "test": "…", "project": "…", "reason": "failed" } ] }
```

`configs` holds the reported configuration of each project (§4.3), keyed by its `runner-config` digest, which each record's environment names. M3's union assembly reads the runner's aliases from it (architecture §3.2). An alias whose `find` is a RegExp is stored as `{ "regexp": source, "flags": flags }`, and a function as `{ "function": true }`.

Each record is self-contained (ADR-0005):

| Field | Content |
|---|---|
| `test` | The test file, as a repository-relative POSIX path |
| `project` | The Vitest project's name, `""` when there is none |
| `snapshot` | `{ commit, tree }` of the checkout it ran on. Provenance only, never an input to validity: S never appears in a proof (ADR-0005) |
| `config` | SHA-256 of the `trommel.config.json` bytes the static map was built with, committed or given with `--config` (§5.3); `null` for the defaults. M3 treats a different config as a different map |
| `engine`, `recorder` | `trommel-static-6` and `trommel-vitest-1` |
| `time` | The run's start, UTC, ISO 8601 to the second |
| `environment` | §4.2 |
| `closure` | `[[node, hash], …]` sorted by node, with ⊥ as `null` (§4.5) |
| `digest` | SHA-256 over the canonical JSON of `["trommel-closure-1", closure]` |
| `discharged` | The `[node, cause]` pairs of `u:` nodes this record clears (§4.4), sorted. A node counts as cleared only when all its causes are |
| `flags` | Completeness flags as `[kind, detail]` pairs, sorted (§4.6) |
| `sources` | Counts of closure nodes by provenance: static, declared, dynamic |
| `envRead` | Names of the environment variables the test file read. A suggestion for `trommel doctor` (review L7), never compared |

A test file that failed gets no record. `unrecorded` lists it with the reason: failed, skipped whole, browser or typecheck mode.

### 4.2 Environment components

Measured in the worker that ran the test. Values are hashed with `envHash`, so a record never holds one. `runner-config` is the exception: it is already a digest, the key of the project's stored config, and is stored as it is.
- `runtime`: the full Node version (`node 24.11.1`). `environment.ts` keeps major.minor today; the review's C3 asks for the full version.
- `platform`: OS and architecture, as today.
- `runner`: `vitest <version>`.
- `runner-config`: the digest of Vitest's effective configuration (§4.3).
- `image`: the `ImageOS` variable, or `null` off GitHub's runners.
- `env/<NAME>`: each tracked variable. That is `env.track` from `trommel.config.json` plus a default list: `TZ`, `LANG`, `LC_ALL`, `NODE_ENV`, `NODE_OPTIONS`. These are variables that change Node's or a library's behaviour with no file changing (review L7). `NODE_OPTIONS` is measured with the recorder's own `--import` taken out (§5.2), so a record can match a later run made without the recorder.

### 4.3 Capture scopes and the reported configuration

Every piece of dynamic evidence has a scope, and it gets the narrowest scope that is certain.
- **Test file.** What one worker window saw, from the window's start to the `takeCoverage` that ends it, sent with the window's `testFiles`. A window that names several test files (`isolate: false`, or a pool that batches files) gives its evidence to each of them (architecture §3.12).
- **Worker.** Test files can share state in one worker (cached modules, globals) when `isolate` is off, or when a pool reuses workers across files, which the spike of §10 settles for each Vitest major. Then every test file of that project in the run gets the union of all that project's windows, and of every other window, in any project, sent by a worker that sent one of them (architecture §3.12). Which case applies is read from the configuration and Vitest's version, never from which files happened to share a worker, so records do not depend on scheduling. Each payload names its worker by an id unique in the run, as a check: a worker that sent a window in a project treated as isolated and any other window, in any project, is a recorder bug, and `trommel record` exits 1 without records.
- **Run.** Everything the main process read from its first line (§5.2) that §4.4 does not tie to one module, and every file and package the effective configuration names. Under sharding, each shard is a run.

Worker- and run-scope evidence is copied into every record it belongs to, so each record stays self-contained.

**Reported configuration.** For each project of the run:
- the config file, and the files its bundle imported (Vite's `configFileDependencies`);
- `setupFiles`, `globalSetup`, and a custom environment or runner given by path;
- the environment's package (`jsdom`, `happy-dom`);
- `resolve.alias` and `resolve.conditions`;
- the `deps` and `server.deps` options;
- `pool`, `isolate`, `include`, `exclude`, `testNamePattern`;
- the plugins' names.

Paths and packages become run-scope edges.

**The `runner-config` digest.** It covers the root's options and the record's own project's, as Vitest resolved them, with paths made repository-relative and functions replaced by a marker. It leaves out only the options that cannot change how one test file runs. Every option not on that list is in, so a new Vitest option can cost a match but never hide a difference. Left out:
- which files and projects run: `include`, `exclude`, `--project`, `shard`, `changed`, `related`;
- workers: `maxWorkers`, `minWorkers`, `fileParallelism`;
- output: `reporters`, `outputFile`, `silent`, `ui`, `api`, `watch`, and the recorder's own `coverage` options;
- caches: `cache`, `cacheDir`;
- `sequence.seed`, unless `sequence.shuffle` is on.

So a record made under `-t smoke` never matches a run under another command (review H2), since `testNamePattern` stays in. And Trommel's own `include`, which `vitest.config.ts` builds from `TROMMEL_TEST_FILES`, does not split its records by shard.

### 4.4 Main-process evidence and resolution evidence

**Transform-time reads.** In the main process, a read of module M's own source by Vite's transform or by Vitest is M itself, and so is a `stat` of it by Vite or Vitest; the recorder marks these calls, and the same call by any other code, a plugin's included, is run scope (DECISIONS 66 items 6 and 15). `vite-node` is Vitest's only on Vitest 3, and only as Vitest's own server: no `read` it makes carries the mark, since a plugin can run a `vite-node` server of its own over Vitest's Vite server, and on Vitest 4 and later no call of its counts as the runner's (DECISIONS 66 item 17). Any other read becomes an edge from M only when Vite's module graph ties the file to M as a dependency M's transform declared, such as a Sass, Less or PostCSS dependency, which Vite's CSS plugin registers. Every other main-process read is run scope. A read of a module's own source stays run scope too when the main process has written anything under the root outside bookkeeping (a file a transform wrote could carry the module into a test that reads it), when no worker ran the module (globalSetup and its imports run only in the main process and act for every test), or when any process wrote that path before the read (the source it saw is then not the snapshot's). Anything finer is unsound because of caches: a PostCSS config read while the first stylesheet is transformed is not read again for the second.

**Resolutions.** The recorder logs each resolution it can observe as (importer, specifier, target). Vite's are logged by wrapping the `resolveId` of each project's plugin container in the main process; native `require`, by wrapping `Module._resolveFilename` in the worker. `trommel record` resolves each pair again with the static resolver, probes included, and compares the two targets as nodes, so two files of one package agree.
- **They agree.** The pair's probes become closure nodes of every test whose scope ran the importer. A pair agrees only when the static resolution of it is certain, raising no uncertainty cause of its own (DECISIONS 64).
- **They differ.** Every test whose scope ran the importer gets a `resolution-mismatch` flag (§4.6). A pair whose static resolution is uncertain differs, whatever its target.

The pairs are logged run-wide, so a test gets every pair the run saw for that importer, a superset of its own.

**Clearing `u:` nodes (§0).** A `u:` node stands for one file and holds one or more causes. A cause says either which imports the file has or where an import resolves, and a record can clear only the first kind:
- **Can be cleared:** a lexer diagnostic (`lexer <code>`), an import with a non-literal specifier, and a file the lexer does not read that Vite turned into a module (`.vue`, `.md`, `.html`).
- **Never cleared:** every other cause. That includes a literal specifier the static resolver cannot resolve, a package missing from the lockfile, a nested lockfile, a link outside the repository, an alias that names nothing, the JSX runtime's imports, and every stylesheet cause (Vitest skips CSS by default, and whether Vite's CSS pipeline resolves through the wrapped `resolveId` is not settled). The list above is closed: a cause the engine adds later is never cleared until a DECISIONS entry says otherwise.

A record clears a file's clearable causes when all three hold:
1. the test's scope ran the file;
2. Vite transformed the file in that run, so every import it made passed through the wrapped `resolveId` or the `require` hook (the spike of §10 checks this for each Vitest major; a major where it does not hold clears nothing);
3. every pair observed for the file agrees with the static resolver.

Then the pairs' probes are in the closure, and `discharged` lists each (node, cause) pair cleared. The node counts as cleared only when all its causes are, so a file that also has a cause that is never cleared still makes the test a seed. The argument is the review's for non-literal imports (H4), widened: whatever the lexer could not read, the runtime saw every import the file made in that run, and an import the run did not make cannot change its outcome while the closure's bytes stay the same (ADR-0005, A1).

To tell the kinds apart, the static map's builder tags each cause with its kind as it raises it. The tag is kept beside the map; it is in neither SMAP nor the `u:` node's hash, so the engine stays `trommel-static-6` and no golden hash moves.

**Unexplained loads.** A repository file that V8 saw run raises `unexplained-load` unless it is one of these:
- a test, setup or config file;
- the target of an observed resolution;
- a file the worker read through `fs`;
- one of the recorder's own files (DECISIONS 66 item 18). The run reports the recorder's two entry files, the preload and the provider. When they lie in the repository, they and every file the static map reaches from them, through files that hold no uncertainty cause, count as explained; they stay in every record's closure. Node loads them natively, the command names the two entries, and certain imports name the rest.

Whatever chose such a file left no probes the record can hold. Native ESM imports made from inside `node_modules` land here unless the builder hooks them (§11).

### 4.5 Mapping and the closure

**Mapping** turns a script URL or a path into nodes:
- **A repository file.** A `file:` URL or an absolute path inside the repository and in the snapshot, after `realpath`, is `f:<path>`. Through a symlink it maps to both paths (architecture §3.1).
- **Listings and misses.** A directory listing is `d:<dir>`. A miss (`ENOENT` from `stat`, `access`, `exists` or `open`) is the absent path, as a file and as a folder: `[f:<path>, null]` and `[d:<path>, null]`. A write that needs its path to be absent, such as `mkdir`, is a miss there as well, and any write needs its folder, `d:<folder>` (DECISIONS 66 item 19).
- **Packages.** A path under any `node_modules` is the `p:` node that owns it, found through the lockfile model's install locations or pnpm's virtual-store path. If no node owns it, it is flagged. What the package manager writes about its own install is the exception: a `node_modules` folder that a `stat` found, and its state files, such as `node_modules/.package-lock.json`, map to the lockfile's node (DECISIONS 66 item 16).
- **Vite ids.** The `/@fs/` and `/@id/` prefixes and queries (`?raw`, `?url`, `?import`, `?v=`) are stripped to the file. `virtual:` and `\0` ids are flagged, except the modules that Vite makes for itself: the helper of a computed import, and its empty module for a Node builtin (DECISIONS 68 item 5).
- **Node's own scripts.** `node:` modules and Node's internal scripts map to nothing; the runtime is an environment component.
- **Outside the repository.** These map to nothing in the record. The run report lists such reads, with paths normalised, for diagnosis. They are external state, which ADR-0005 places outside A1.
- **Bookkeeping.** The runner's bookkeeping (Vitest's results cache, the metadata in Vite's `cacheDir`) and the recorder's own output map to nothing, and the run report lists them.

**Outputs are not inputs.** A file the run itself wrote, created or removed before reading it is an output. So the `fs` hooks watch writes too.

**The closure.** C_R(t) is what ADR-0005 defines: everything reachable from t in the union graph of S. That graph is the static map `buildStaticMap` builds for HEAD's tree, declared edges included, plus this execution's dynamic edges:
- t to the nodes of its test-file, worker and run scopes;
- the module edges of §4.4;
- the resolution edges.

Static edges are followed from modules found only at run time. A node's hash is the map's; a node only the record has gets its hash from S's tree index, computed as the map computes it (`fileHash`, `listingHash`).

### 4.6 Completeness flags

A record with a flag is kept, because it shows what ran, but it is never evidence for a skip (ADR-0005, condition 3). The scopes a record holds are its test file's, its worker's and its run's (§4.3), so evidence of run scope flags every record of the run.

| Flag | Raised on a record when… |
|---|---|
| `subprocess` | a scope it holds started a child process or a worker thread (detail: the command's name). Vitest's own pool workers, its type checker and esbuild's service are allowed (§5.2; DECISIONS 66 item 20) |
| `unmapped-script` | a scope it holds ran a script that maps to no node: a virtual module, a `data:` URL, or a `node_modules` path no `p:` node owns. Code made from a string has no file and is not flagged, and neither are the modules that Vite makes for itself (DECISIONS 68 items 3 and 5) |
| `untracked-read` | a scope it holds read or loaded a file inside the repository that is not in S and that the run did not write. What the lockfile decides about an install is left out (§4.5), and so are the ignored folders that Vitest's search for test files lists (DECISIONS 66 item 20) |
| `modified-read` | a scope it holds read or loaded a tracked file whose bytes differ from its blob in S |
| `resolution-mismatch` | a scope it holds ran an importer whose observed resolution differs from the static resolver's |
| `unexplained-load` | a scope it holds ran a repository file that §4.4 cannot explain |
| `preload-missing` | its run's main process started without the recorder's preload, so the run's start-up went unseen (§5.2) |
| `native-read` | a scope it holds ran code that opens files natively, where no hook sees them (detail: the reader, or a native addon's path, as the repository's or its file name outside it), took Node's own file functions (`process.binding`), registered a loader (`module.register`), or ran before the hooks did (`worker-start`) |

`subprocess` is the coarse rule the safety bar asks for. 10 of Trommel's 64 test files start `git` or the CLI, so they will be recorded but will always run until M4 follows subprocesses or allows known tools.

`native-read` comes from six places, and two more reads are logged instead (DECISIONS 66 item 17):
- **A native addon**, loaded through `process.dlopen`. In a worker it flags the window that loaded it and every later window of that process or thread; before the first window, or in the main process, every record that holds that scope. In the main process three are exempt, by the package of the addon's real path: Rollup's (`@rollup/rollup-*`), which parses text it is given; `fsevents`, which reports changes but reads nothing; and Rolldown's (`@rolldown/binding-*`), whose builds are seen as below.
- **A bundler build in the main process**, since esbuild and Rolldown read a build's entries and imports themselves. A build flags every record, unless each of its entries is a configuration file whose dependencies the run reports, which is Vite bundling the config. Rolldown's builds are seen where its bundler, watcher and dev-engine classes are used, and esbuild's in the requests on its service's input. A request the recorder cannot decode, or a command it does not know, counts as a build, and so does a build with `--inject`, which names files that are no entry. Rolldown's `ResolverFactory` counts as one too, and so does its copy of Vite's resolver when code other than Vite makes one.
- **`node:sqlite`, `node:wasi` and `node:ffi`**, once a process has loaded one, by `process.moduleLoadList`. A missing list flags too.
- **`process.binding`** of Node's file or process functions, **`module.register`**, whose loader thread reads and chooses files out of sight, and **a worker that started without the preload** (DECISIONS 66 item 19).
- **Not `process.loadEnvFile`.** The recorder logs the `read` it makes, of `.env` in the working directory by default.
- **Not Rolldown's search for a `tsconfig.json`,** which Vite 8 has it make for each TypeScript module. The recorder logs a `read` of every one from the module's directory up to the root, and of all that each extends and refers to. A file that names one that cannot be found or read does raise the flag.

A test that loads an addon therefore always runs, as one that starts `git` does. A plugin that loads one flags every record; allowing a known addon needs a proof of what it reads, and waits for M4.

## 5. The recorder, `@trommel/vitest`

### 5.1 Worker half

**`startCoverage`** opens an inspector session in the worker and starts V8 precise coverage in binary mode (`callCount: false`, `detailed: false`; count mode for the study, §9.1). It installs hooks on:
- `fs` and `fs/promises`: reads, stats, accesses, listings and writes;
- `child_process` and `worker_threads`;
- `process.dlopen` and `process.loadEnvFile` (§4.6);
- `Module._resolveFilename`;
- reads of `process.env`.

**`takeCoverage`** takes the coverage, which resets it, and keeps only the scripts in which any function ran. It returns them with:
- the window's file events, resolutions, subprocess starts and variable names;
- the process id and the thread id.

The hooks see calls through the public modules only. Node's own loader reads are covered by V8's script list and the resolution hooks.

### 5.2 Main half

**The preload (§0).** The provider loads only after Vitest has read its config and built its plugins, so `trommel record` adds `--import <recorder's preload>` to `NODE_OPTIONS`:
- **What it does.** In every Node process under the command, the preload installs the `fs`, `fs/promises`, `child_process`, `worker_threads` and `process` hooks of §5.1 from the process's first line and buffers what they see. The process whose Vitest loads the provider claims the buffer in `initialize`. In any other process the hooks stay inert and write nothing.
- **If it is missing.** If `initialize` finds no preload in its process, a script overwrote `NODE_OPTIONS`, and every record of the run gets `preload-missing`.
- **Children of the main process.** Vitest's own pool workers are allowed, and so is esbuild's service: Vite sends it source over a pipe, and the files its builds read are either reported (the config bundle's `configFileDependencies`) or produce output in `cacheDir` that maps to no package and is flagged (the dependency optimizer). Any other child of the main process is run-scope evidence, so it gives every record of the run a `subprocess` flag. The recorder reads the requests written to the service's input: a `build` whose entries are not configuration files the run reports gives every record a `native-read` flag (§4.6). The root's configuration is bundled like any other and no project reports it when there are several, so the run records it and what it imports as reads.
- **The environment.** `env/NODE_OPTIONS` is measured with the preload's `--import` taken out (§4.2).

The rest of the main half:
- **`initialize(ctx)`:**
  - claims the preload's buffer, or raises `preload-missing`;
  - reads each project's effective configuration (§4.3);
  - wraps each project's Vite `resolveId` (§4.4).
- **`onAfterSuiteRun(meta)`:** writes each payload, with `meta.testFiles` and `meta.projectName`, to the evidence directory.
- **`generateCoverage`:** writes the run-scope evidence and each test file's outcome, read from `ctx.state`.
- **`reportCoverage`:** does nothing.

The provider writes raw evidence only. Mapping and closures belong to `trommel record`, in `@trommel/core`, so the code that runs inside a project's Vitest stays small.

### 5.3 `trommel record`

`trommel record [--out <file>] [--config <file>] -- <command…>`:

`--config` gives the `trommel.config.json` for a repository that commits none, such as the three of §8. If the tree has one too, `trommel record` refuses. The record names the config by hash (§4.1).
1. **Prepare.** Refuse a command with no `vitest` word in it, since the flags cannot be added. Otherwise, append the coverage flags, add the preload to `NODE_OPTIONS` (§5.2), and point the provider at a fresh evidence directory through an environment variable.
2. **Run.** Run the command, streaming its output, and keep its exit code.
3. **Build the records.**
   - Build the static map of HEAD's tree, as `trommel graph` does.
   - Compare each file read with its blob in S (`modified-read`).
   - Map the evidence, and compute each closure, digest and set of flags.
   - Write the records file and a short run report. For each test, the report gives closure size, dynamic-only nodes and flags. It also lists the unrecorded test files, and the external and bookkeeping reads.
4. **Exit** with the command's exit code. If `trommel record` itself fails after the command passed, it exits 1 and writes no records.

`trommel record merge <files…> --out <file>` merges shards (§6.2).

### 5.4 Versions

- **Worker half.** It uses only the provider API, which is the same from 3.0 to 5.x.
- **Main half.** Its reads of `ctx` and its `resolveId` wrap go through one adapter per Vite major that the supported Vitest versions use.
- **The floor is Vitest 3.0.** The clones run 3.0 to 5.1, M4 replays commits a year old, and architecture §8.1 risk 4 asks M2 to set the floor.
- **A version job in CI.** It installs Vitest 3, 4 and 5 into a fixture project and runs the recorder's tests against each. The downloads happen on CI, not on this machine.

## 6. Core

### 6.1 The record module

`packages/core/src/record/` holds:
- the record types;
- mapping;
- the closure and digest;
- the flags;
- the merge.

It imports the static map and the resolver, and nothing under `graph/` or `select/` imports it. Its unit tests feed it synthetic evidence, with no Vitest involved.

### 6.2 Merge

- **Keys.** Records are keyed by (project, test).
- **Duplicates.** Two records with equal digest, environment and flags are one. Otherwise both are kept, sorted by test, project, environment digest, digest and time.
- **Properties.** The merge is commutative, associative and idempotent. A fast-check property shuffles and splits record sets and asserts identical bytes.
- **The real check.** Trommel's suite, recorded as 3 shards and merged in all 6 orders, gives one byte string.

## 7. The three gaps of DECISIONS 59

Each gap gets a fixture under `packages/vitest/test/fixtures/`, and a test that records it.
1. **A third-party package requires a workspace package it does not declare.**
   - V8 sees the member's files run, and the `require` hook sees the resolution.
   - Given the pair, the static resolver either agrees, and its probes join the closure, or it does not, and the record gets `resolution-mismatch`.
2. **A Sass or Less load path, or an alias inside a stylesheet.**
   - Vite's CSS plugin registers the partial as a dependency of the stylesheet's module, so it becomes a module edge (§4.4). A read it does not register is run scope.
   - Vitest does not process CSS unless `css` is set, and then the stylesheet cannot change a result anyway.
   - The fixture uses a small preprocessor plugin of its own, so nothing needs downloading. excalidraw, which uses Sass, checks the real case (§8).
3. **An alias `trommel.config.json` does not declare.**
   - Vite's resolution differs from the static one, so the record gets `resolution-mismatch`.
   - The reported `resolve.alias` is kept in the records file's `configs` (§4.1) for M3's union assembly to use.

The DECISIONS entry that decides them says that no skip resting on a record can miss these, because the record either holds what decided the load or carries a flag. A static-only plan, which never enforces, keeps them as limits in HANDOFF §11.

## 8. Open-source runs, in WSL

- **Setup, each step asked first:**
  - an official Node build, no older than 22.18 (the first Node 22 that runs TypeScript without a flag), under the WSL user's home folder. Ubuntu's own Node 22.22.1 there was built without TypeScript (checked);
  - pnpm and yarn through corepack;
  - the three repositories, checked out into WSL's own file system from the existing clones at their golden-graph pins, so the checkout downloads nothing;
  - installs with frozen lockfiles and `PUPPETEER_SKIP_DOWNLOAD=1`.
- **What runs.** Each repository runs its Node unit projects only. The command for each is written down in `bench/RECORDING.md`.
- **Which config.** Each repository is recorded with its reviewed golden-graph config, `tools/golden/repos/<owner>__<name>/trommel.config.json`, given with `--config`. vuejs/core's declares its Vitest aliases.
- **What is committed.** Per repository, a summary under `bench/`: test files, records, unrecorded files by reason, flags by kind, dynamic-only nodes, `u:` causes cleared by kind, and the tests that still reach a `u:` node that is not cleared, against the golden graph's count. The raw records stay out of git.
- **A fallback.** If a repository cannot run, es-toolkit (4.1) or typescript-eslint takes its place, and the summary says why.

## 9. Measurements

### 9.1 T7

- **Runs.** Three runs on each of the four repositories: plain `vitest run`, recorded in binary mode, and recorded in count mode. Each gets one warm-up and five timed runs on the same machine; the median wall time counts.
- **Target.** T7 is met when binary mode adds at most 25%.
- **Reported separately:** the closure step of `trommel record`.
- **Where.** The result, met or missed, goes into DECISIONS and `bench/`.

### 9.2 Cross-check

On Trommel's repository (Vitest 5.1), a run with `experimental.recordDependencies` lists the modules each test file loaded. Each one that maps to a repository file must be in that test's closure. A miss is a recorder bug.

### 9.3 Determinism checks (reported, not criteria)

- Two recordings of Trommel's suite give the same closures.
- Closures recorded on Windows and in WSL are compared, and each difference is explained.

## 10. Order of work

Three plans, each its own pull request:
1. **Contract and core.**
   - The DECISIONS entry for §4.
   - `core/record`, with the clearing rule, and `trommel record merge`.
   - The builder's tag on each uncertainty cause (§4.4), with a check that no golden hash moves.
   - Tests on synthetic evidence. No Vitest is involved.
2. **The recorder, on Trommel.**
   - It starts with a spike on Vitest 3.0, 4.1 and 5.1. Does each test file get a window of its own, and what do the payloads hold? Does every import of a transformed file pass through the wrapped `resolveId` or the `require` hook (§4.4)? Does the preload see the config's reads?
   - Then `@trommel/vitest` with its preload, `trommel record`, the gap fixtures and the version job.
   - Then Trommel's own records and the cross-check.
3. **Open-source runs and T7.**
   - The WSL setup and the three repositories.
   - The study and the summaries.
   - The DECISIONS entry for the gaps, and M2's close in the roadmap and HANDOFF.

The decisions of §0 go into their own DECISIONS entry, with the roadmap, HANDOFF and architecture updated to match, in this design's pull request.

## 11. Left to the builder

- The payload format, the evidence directory's layout and the run report's format.
- Which Node call each hook wraps. Whether native ESM imports get a hook (`module.registerHooks` needs Node 22.15) or stay `unexplained-load`.
- How the provider finds the preload's buffer, how Vitest's pool workers and esbuild's service are told apart from other children, and whether a Vitest worker where the preload ran hands its hooks to the worker half (what a worker reads before its first window is then run scope).
- How `trommel record` finds where to append its flags in a command.
- A third, cheaper capture mode for the study (V8's best-effort coverage, or `Debugger.scriptParsed`), if binary mode misses T7.
- Names of files and functions, and what each flag's detail holds.

## 12. Risks

- **Vite's internals change.** An adapter can break on a new release. The version job catches it, and a failed adapter flags records rather than leaving evidence out.
- **Overhead over 25%.** The result is reported as it is, and the cheaper modes of §11 are measured.
- **Vitest 4 and 5 reuse workers.** Per-file precision may drop. The spike finds out, and the worker rule (§4.3) keeps records sound either way.
- **Flags cover much of a suite.** `subprocess` and `unexplained-load` may flag many test files, and a repository whose scripts overwrite `NODE_OPTIONS` gets `preload-missing` on every record. That share is a result, reported per repository; M4 decides which precision levers pay.
- **Clearing frees few tests.** Causes a record never clears (§4.4), such as vuejs/core's 50 unresolved imports, still make tests seeds. Plan 3 reports how many tests stay seeds and why; fixing those causes is the static engine's work.
