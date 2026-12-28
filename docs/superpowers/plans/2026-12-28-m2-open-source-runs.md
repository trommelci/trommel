# M2 plan 3: the open-source recordings, T7 and the three gaps — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record excalidraw, vuejs/core and hono in WSL, measure what recording costs (T7), decide the three gaps of DECISIONS 59, and close M2.

**Architecture:** The recorder is built (DECISIONS 66). This plan first fixes two faults that were found while it was written: a missed dependency in gap 1, and a flag that ordinary projects would get. It then adds the measuring scripts and records the three repositories. Each recording is checked, and any dependency it misses is fixed before the next step. T7 is timed last, on the recorder that comes out of that, and the documents close the milestone.

**Tech Stack:** TypeScript on Node 22.18 or later, through type stripping. In WSL (Ubuntu 26.04): Node 24.21.0, pnpm 12.21.0 and 12.6.0, yarn 1.22.22. The recorded versions are Vitest 3.0.6 with Vite 6.2.0 (excalidraw), 4.1.11 with Vite 8.3.8 (vuejs/core), 5.0.1 with Vite 8.3.0 (hono) and 5.1.0 with Vite 8.3.8 (Trommel).

**Spec:** [the M2 design](../specs/2026-12-12-m2-vitest-recording-design.md) §7, §8, §9, §10 item 3, §11 and §12. Also [DECISIONS.md](../../../DECISIONS.md) entries 63, 64 and 66, [bench/TARGETS.md](../../../bench/TARGETS.md), and [plan 2](2026-12-19-m2-recorder.md)'s "Carried to plan 3". Read them first.

## Global Constraints

- The static map's bytes do not move. `ENGINE` stays `trommel-static-6`, `packages/core/test/graph/golden.test.ts` and `packages/core/test/smap/golden.test.ts` pass unchanged, and nothing under `tools/golden/repos/` changes. `RECORDER` stays `trommel-vitest-1`, because no record has left this repository yet.
- No runtime dependencies in `packages/{core,cli,vitest,jest}`, and nothing added to `package.json` or `package-lock.json`.
- **A dependency that is neither in a record nor flagged is a bug, and it is fixed in this plan.** A cost in precision waits for M4. An ordinary project must stay unflagged.
- **Ask Ojas before** each download, each push, the pull request and the merge. Never force-push. Only the downloads approved in Task 1 are made.
- **The clones** in `~/Projects/trommel-clones` are read through git only, with their paths as arguments. Nothing is installed or run in them (HANDOFF §12). Everything in WSL lives under `~/trommel-m2`, and nothing else in the WSL home folder is changed or deleted.
- Recording observes: a recorded run has the outcomes and the exit code of a plain run, and it changes no tracked file.
- Raw records stay out of git. Committed results go to `bench/results/<date>-<what>-<platform>.json`.
- `TARGETS.md`'s refusal rules hold: no number from an empty sample, or from runs whose outcomes differ. A missed target is reported as it is.
- Tests come first. After a test file passes, break the code by hand once to prove the tests can fail, and name that mutation in the commit message.
- Commits are small and conventional: `git commit -s -F <scratch>/msg.txt`, with no co-author trailer and no generated-by line. Write the message file with the Write tool. Documents state decisions as made, and never who made them.
- Before a DECISIONS entry is numbered, run `git fetch origin main` and take the next free number there. This plan writes 67 and 68, because 66 is the last on `main` at `e2858fe`.
- **Verification.** Before a commit: `npm test -- <files>`. Before the pull request, all of these are clean: `npm test`, `npm run lint`, `npm run typecheck`, `npm run check:deps` and `node tools/golden/src/main.ts check`. The fixture tests also run once with `TEMP` and `TMP` on a clean folder, because a `node_modules` above the temporary folder hides failures that CI shows.
- **On each Vitest major.** Where a step says "on all three majors", run the file three times, at the same time, in Git Bash:

  ```bash
  SPIKE="$(cygpath -m ~)/Projects/trommel-spike"
  npm test -- <file>                                                              # 5.1.0
  TROMMEL_VITEST_BIN="$SPIKE/v4/node_modules/vitest/vitest.mjs" npm test -- <file>  # 4.1.11
  TROMMEL_VITEST_BIN="$SPIKE/v3/node_modules/vitest/vitest.mjs" npm test -- <file>  # 3.0.6
  ```

## Review Focus

1. **Gap 1 in a pnpm workspace.** pnpm puts packages behind links in `node_modules/.pnpm`, and no fixture has that layout. Expect the same nodes as under npm, and no flag. Task 2 tests it.
2. **Generated code whose text came from a file,** such as a template compiled with `new Function`. Expect the file in the record, and no flag. Task 3 tests it.
3. **A test that fails when it runs alone.** The closure check must call it unstable, and not a missed dependency. Task 4 tests it.
4. **A records file summarized with the wrong config.** The counts would be wrong without a sign. Expect a refusal that names both hashes. Task 4 tests it.
5. **A timed run in which a test fails or is missing.** Expect no overhead number at all, and the name of the file. Task 8 tests it.

## What was found while writing this plan

Each was run with `trommel record` at `8e6727d` on small repositories, with the local copies of Vitest.

- **Gap 1 has a hole.** A package in `node_modules` that requires a workspace member by name is recorded without a flag, but what chose the member's file can be missing from the record. Each edit below changes what the test loads, and changes no node of the first record. Vitest 3.0.6 and 5.1.0 give the same result:

  | The member | The edit |
  |---|---|
  | `main` names a JSON file | `main` names another JSON file |
  | `exports` names a JSON file, imported as ESM | `exports` names another file |
  | `main: "./a"`, which finds `a.json` | add `a.js`, which Node tries first |
  | `main: "./a"`, which finds `a.js`, and a `tsconfig.json` | add a file called `a`, which Node tries first |
  | `main: "./lib"`, which finds `lib/index.js`, and a `lib/package.json` | add `lib.js`, which Node tries first |

  The last three show only when Vitest's search for tests does not list the member's folder, as with `dir: 'test'`. The recorder skips a resolution whose importer is in a package, and a record gets a `package.json` only through a file that the map lexes, and then only the nearest one.
- **Any generated code flags a record.** `new Function` and `eval` give V8 a script with no address, and `node:vm` without a file name gives `evalmachine.<anonymous>`. On all three majors the record is flagged `unmapped-script`. jsdom's selector engine, nwsapi, compiles its selectors with `Function(…)` (read in 2.2.28; excalidraw has 2.2.16), and vuejs/core compiles templates with it (`packages/vue/src/index.ts:95`), so ordinary DOM tests are expected to be flagged.
- **pnpm 12 does not run through Corepack** ([pnpm/pnpm#13018](https://github.com/pnpm/pnpm/issues/13018)), so it is installed from npm. Yarn 1.22.22 is already in WSL's Corepack cache.
- **None of the three repositories has a dependency store.** `experimental.recordDependencies` starts at 5.1.0. The cross-check of design §9.2 therefore runs on Trommel alone, and Task 4 adds a check that works on every version.
- **hono is recorded without `--project`.** Three of its projects have a config file of their own, and a project that `--project` leaves out flags every record (DECISIONS 66).

## Choices this plan makes

These go beyond the design. The first two need a yes with this plan's review.

1. **Generated code stops flagging a record** (Task 3). A script made from a string holds text that recorded code built, and whatever that text came from is already in the record or flagged. Such a script can still load a file, when a package's own code makes it: on all three majors `new Function('u', 'return import(u)')` in a package loads a workspace member. The file it loads is in the record, but for a JSON file only today's flag covers what chose it. Task 2's rule covers that, so Task 3 needs Task 2. This amends DECISIONS 64 and 66, and what "every unmapped script flagged" means in M2's criteria. If it is refused, Task 3 is dropped, and the summaries report how many records it flags.
2. **The closure check** (Task 4). For an unflagged record, every tracked file that the record does not hold is overwritten with nonsense, and the test must still pass. It is the only independent check for excalidraw, vuejs/core and hono.
3. **T7's baseline.** hono's config turns V8 coverage on. T7 compares with a plain run that has coverage off, which is the harder comparison. The run as configured is reported beside it.
4. **One Node version.** All four repositories run on Node 24.21.0, the version hono's CI uses. excalidraw's CI uses Node 20, which cannot run the recorder.

---

### Task 1: Approvals, the WSL setup and a plain run of each repository

Tasks 2 to 4 need no download, so they can be done while the approvals are open.

**Files:**
- Create: `bench/RECORDING.md` (the setup, the commands and what each repository runs)
- In WSL, not committed: `~/trommel-m2/{node,tools,repos,trommel,out,tmp,env.sh}`

**Interfaces:**
- Produces: `~/trommel-m2/env.sh`, which every later WSL command sources; the checkouts `~/trommel-m2/repos/{excalidraw,vuejs-core,hono}` and `~/trommel-m2/trommel`; and `out/<name>/plain.json`, the JSON report of each plain run.

- [ ] **Step 1: Get a yes for each download, in one message**

Sizes marked "about" are estimates. Items 4 to 6 together are about 0.5 to 0.8 GB, the design's estimate (§0 item 2). The pnpm sizes are the registry's, unpacked, so the downloads are smaller.

| # | What | From | Size | Where |
|---|---|---|---|---|
| 1 | `node-v24.21.0-linux-x64.tar.xz` and `SHASUMS256.txt` | nodejs.org | 32 MB | `~/trommel-m2/node` |
| 2 | `pnpm@12.21.0` and its Linux program, with its install script, which puts that program in place | registry.npmjs.org | 69 MB unpacked | `~/trommel-m2/tools/pnpm-12.21.0` |
| 3 | `pnpm@12.6.0`, the same way | registry.npmjs.org | 61 MB unpacked | `~/trommel-m2/tools/pnpm-12.6.0` |
| 4 | excalidraw's dependencies, from its `yarn.lock` (1,331 packages) | registry.yarnpkg.com | about 0.5 to 0.8 GB, with 5 and 6 | its checkout in WSL |
| 5 | vuejs/core's dependencies, from its `pnpm-lock.yaml` (643 packages), without Chromium | registry.npmjs.org | with 4 and 6 | its checkout in WSL |
| 6 | hono's dependencies, from its `pnpm-lock.yaml` (1,085 packages) | registry.npmjs.org | with 4 and 5 | its checkout in WSL |
| 7 | Trommel's own dev dependencies for Linux, from its `package-lock.json` (180 entries) | registry.npmjs.org | about 100 MB | `~/trommel-m2/trommel` |
| 8 | Trommel's own dev dependencies for Windows, mostly from npm's local cache | registry.npmjs.org | up to 97 MB | this worktree |

The message also says that Task 5 runs the three repositories' own test suites as the WSL user. No Linux package and no `sudo` is needed: git, curl and xz are installed. A fallback repository (Step 6) would be a new download, asked for on its own.

- [ ] **Step 2: Set up the tools**

`~/trommel-m2/env.sh`:

```sh
export M2="$HOME/trommel-m2"
export PATH="$M2/node/bin:/usr/local/bin:/usr/bin:/bin"      # no Windows program, no other Node
export TMPDIR="$M2/tmp"                                      # on disk: WSL's /tmp is in memory
export npm_config_cache="$M2/cache/npm" YARN_CACHE_FOLDER="$M2/cache/yarn"
export PUPPETEER_SKIP_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
export CI=1 WRANGLER_SEND_METRICS=false DO_NOT_TRACK=1       # no new snapshot, no usage report
yarn1() { node "$HOME/.cache/node/corepack/yarn/1.22.22/bin/yarn.js" "$@"; }
pnpm_vue() { "$M2/tools/pnpm-12.21.0/node_modules/.bin/pnpm" "$@"; }
pnpm_hono() { "$M2/tools/pnpm-12.6.0/node_modules/.bin/pnpm" "$@"; }
```

Download Node and check it with `grep ' node-v24.21.0-linux-x64.tar.xz$' SHASUMS256.txt | sha256sum -c -` before unpacking. Then run `npm install --prefix "$M2/tools/pnpm-<v>" pnpm@<v>` for both versions.
Expected: the checksum says `OK`, `node --version` is `v24.21.0`, `node -e 'const a: number = 1; console.log(a)' --input-type=module-typescript` prints 1, and the two pnpm programs print their own versions.

- [ ] **Step 3: Make the checkouts, which download nothing**

For each repository: `git clone --no-checkout <clone> ~/trommel-m2/repos/<name>`, `git checkout --detach <pin>`, `git remote remove origin`.

| Name | Clone under `/mnt/c/Users/<user>/Projects/trommel-clones/` | Pin |
|---|---|---|
| `excalidraw` | `excalidraw__excalidraw` | `2c3dcc06ec807e81ab9437eceb1a8f7a3c590743` |
| `vuejs-core` | `vuejs__core` | `7de9e41b61b2d890fd4be408068da75cbeb05709` |
| `hono` | `honojs__hono` | `75ff8e3ea18485589816881c6278bc9783e56602` |

Trommel's checkout is cloned from the local repository the same way, at this branch's commit. Later commits reach it with `git fetch <local repository> <branch>`, so nothing is pushed for it.

- [ ] **Step 4: Install, with frozen lockfiles and no install script**

```sh
(cd repos/excalidraw && yarn1 install --frozen-lockfile --ignore-scripts)
(cd repos/vuejs-core && pnpm_vue install --frozen-lockfile --ignore-scripts --store-dir "$M2/cache/pnpm")
(cd repos/hono && pnpm_hono install --frozen-lockfile --ignore-scripts --store-dir "$M2/cache/pnpm")
(cd trommel && npm ci --ignore-scripts)
```

`--ignore-scripts` also keeps out vuejs/core's `npx only-allow` (a further download) and the git hooks of excalidraw and vuejs/core.
Expected: each ends with 0, `git status --porcelain` prints nothing in each checkout, and `node node_modules/vitest/vitest.mjs --version` prints 3.0.6, 4.1.11, 5.0.1 and 5.1.0.

- [ ] **Step 5: Run each suite plainly**

`<args>` for each repository, used from here on:

| Repository | `node node_modules/vitest/vitest.mjs run <args>` | Why |
|---|---|---|
| excalidraw | (none) | its `yarn test:app` |
| vuejs/core | `--project 'unit*'` | its `test-unit`; the e2e projects need a browser |
| hono | (none) | `--project` would flag every record |
| Trommel | (none) | its `npm test` |

Add `--reporter=default --reporter=json --outputFile.json=$M2/out/<name>/plain.json`. Run each suite three times.
Expected: exit 0 and the same outcomes each time. About 154 test files for excalidraw, 185 for vuejs/core, and the root config's files for hono, whose `adapters/*` run separately against a built `hono` and are not recorded.

- [ ] **Step 6: Deal with a test file that does not pass plainly**

A file that fails or changes outcome in any of the three runs gets one look at the cause. If the cause is the setup (a missing tool, a time zone, memory), fix the setup. If it is the file, leave it out with `--exclude <file>` in every later run of that repository, and name it with its reason in `bench/RECORDING.md`. If memory runs out, use `--maxWorkers=8` in every run of that repository, and say so.

If a suite cannot run at all, es-toolkit (Vitest 4.1) or typescript-eslint takes its place (design §8). Ask for its download first, and say in the summary why it was needed.

- [ ] **Step 7: Write `bench/RECORDING.md` and commit**

It holds the setup, the four commands, the pins, the versions, what each repository leaves out and why, and how to remove it all (`rm -rf ~/trommel-m2`).

```bash
git add bench/RECORDING.md
git commit -s -F <scratch>/msg.txt   # docs(bench): how the open-source suites are run in WSL
```

---

### Task 2: Gap 1: a file a package loads by name brings what chose it

**Files:**
- Create: `packages/core/src/record/deciders.ts`, `packages/core/test/record/deciders.test.ts`
- Modify: `packages/core/src/record/build.ts` (in `buildRecord`, where `nodes` is filled)
- Test: `packages/core/test/record/build.test.ts`, `packages/vitest/test/gaps.test.ts`

**Interfaces:**
- Produces:
  - `loadDeciders(path: string): readonly string[]`: for each folder from the file's own up to the root, `d:<folder>` and `f:<folder>/package.json`, sorted.
  - `outsideEntries(ctx: { readonly vfs: Vfs; readonly lockfile: LockfileState }): readonly string[]`: `f:<dir>/package.json` for each directory that the lockfile links and whose `main`, `module`, `browser`, `jsnext:main` or `jsnext` holds a path that leaves the directory.

**The rule.** A repository file F was *loaded by name* in a record when, in the record's windows or in the run's main process, one of these holds:
1. an observed resolution has F as its target, and its importer maps to no repository file;
2. F ran, or was read by a call not marked `by: 'runner'`, and all of these are true: Node loads its extension (`.js`, `.cjs`, `.mjs`, `.ts`, `.cts`, `.mts`, `.json`, `.node`, `.wasm`, or none), it is not in `transformed`, and no observed resolution from a repository file has it as its target. Node loads ESM without telling the recorder who asked, so a read is all there is to see.

For every such F, the record gets `loadDeciders(F)`. A record with at least one such F also gets `outsideEntries`. The walk goes up to the root, because a nearer `package.json`, such as the one in a `dist/cjs` folder, does not decide the entry, and a manual link is in no lockfile. The recorder's own files do not count.

This is coarse: a test that reads a JSON file also depends on the listings of the folders above it. Task 7 measures the cost, and a finer rule belongs to M4.

- [ ] **Step 1: Write the failing unit tests**

```ts
// deciders.test.ts
expect(loadDeciders('packages/m/lib/a.js')).toEqual([
  'd:', 'd:packages', 'd:packages/m', 'd:packages/m/lib',
  'f:package.json', 'f:packages/m/lib/package.json', 'f:packages/m/package.json', 'f:packages/package.json',
]);
expect(loadDeciders('a.json')).toEqual(['d:', 'f:package.json']);
// outsideEntries: members a (main "./a.js"), b (main "../a/a.js") and c (no main), all linked by an npm lockfile
expect(outsideEntries(ctx)).toEqual(['f:packages/b/package.json']);
```

```ts
// build.test.ts, with a package-lock.json that lists node_modules/third in the context's files
it('a file that a package loaded by name brings what chose it', () => {
  // window B gets resolutions: [{ importer: '/repo/node_modules/third/index.js', specifier: 'member',
  //   target: '/repo/packages/member/a.json', via: 'require' }] and a read of that target
  const b = recordOf(file.records, 'test/b.test.ts');
  expect(b.closure.map(([key]) => key)).toEqual(
    expect.arrayContaining(['f:packages/member/package.json', 'd:packages/member', 'd:packages', 'd:']),
  );
  expect(b.flags).toEqual([]);
  expect(recordOf(file.records, 'test/a.test.ts').closure.map(([key]) => key)).not.toContain('f:packages/member/package.json');
});
it('a transformed module that a repository file imports brings nothing more', () => {
  // the unchanged runEvidence(): window B runs src/b.ts, which test/b.test.ts imports
  expect(recordOf(file.records, 'test/b.test.ts').closure.map(([key]) => key)).not.toContain('d:src');
});
```

If the second test fails because the map already gives `d:src`, assert instead that the closure equals the one before this task, written out.

- [ ] **Step 2: Write the failing recorder tests**

In `gaps.test.ts`, an `it.each` beside "gap 1". Each case is the `gap-workspace` fixture without `packages/member/index.js`, with `node_modules/third` as its loader and `fixture.config.js` as `{ test: { globals: true, dir: 'test', include: ['**/*.test.js'] } }`:

| Case | Member's `package.json` | Other files | `holds` |
|---|---|---|---|
| a JSON entry | `main: 'a.json'` | `a.json` | `f:packages/member/package.json` |
| a JSON file behind `exports`, imported as ESM | `type: 'module', exports: { './d.json': './d.json' }` | `d.json` | `f:packages/member/package.json` |
| an entry without an extension, JSON | `main: './a'` | `a.json` | `d:packages/member` |
| an entry without an extension, script | `main: './a'` | `a.js`, `tsconfig.json` | `d:packages/member` |
| an entry that is a folder | `main: './lib'` | `lib/index.js`, `lib/package.json`, `tsconfig.json` | `f:packages/member/package.json`, `d:packages/member`, `d:packages/member/lib` |
| an entry outside the member | `main: '../other/a.js'` | `packages/other/a.js`, `packages/other/package.json` | `f:packages/member/package.json` |
| loaded from a `globalSetup` file | `main: 'a.json'` | `a.json`, `setup.js`, which imports `third` | `f:packages/member/package.json` |
| a pnpm workspace | `main: 'a.json'` | `a.json`, a `pnpm-lock.yaml`, `third` and `member` linked as pnpm links them under `node_modules/.pnpm` | `f:packages/member/package.json` |

```ts
expect(rec.closure.map(([key]) => key)).toEqual(expect.arrayContaining(holds));
expect(rec.flags).toEqual([]);
```

- [ ] **Step 3: Run them to make sure they fail**

Run: `npm test -- packages/core/test/record packages/vitest/test/gaps.test.ts`
Expected: `deciders.ts` does not exist, and every case of Step 2 fails on `holds`, except those whose nodes the static map already gives. A case that passes before the fix is kept.

- [ ] **Step 4: Implement `loadDeciders`, `outsideEntries` and the rule in `buildRecord`**

The extra nodes join `nodes`, so they become edges of the test like every other observation. The sample run reads `fixtures/data.json`, so existing expectations in `build.test.ts` gain `d:`, `d:fixtures`, `f:fixtures/package.json` and `f:package.json`. Check that each changed expectation is one of these.

- [ ] **Step 5: Run the tests, and prove them**

Run: `npm test -- packages/core/test`, and `gaps.test.ts` on all three majors.
Expected: PASS, both golden tests included. Mutations to try: stop the walk at the nearest `package.json`; drop part 2 of the rule.

- [ ] **Step 6: Commit**

```bash
git add packages/core packages/vitest/test/gaps.test.ts
git commit -s -F <scratch>/msg.txt   # fix(core): record what chose a file that a package loads by name
```

---

### Task 3: Generated code does not flag a record

Only if choice 1 is accepted, and only after Task 2.

**Files:**
- Modify: `packages/vitest/src/worker.ts` (`openSession`, `startCoverage`, `takeCoverage`)
- Test: `packages/vitest/test/test-code.test.ts` (the case `other-new-function`), `packages/vitest/test/gaps.test.ts` (two cases in Task 2's table), `packages/vitest/test/worker.test.ts`

**Interfaces:**
- Consumes: Task 2's rule, part 2, which covers a file that generated code loads.
- Produces: `WindowPayload.scripts` no longer holds `''` or `evalmachine.<anonymous>`. Its shape does not change.

- [ ] **Step 1: Write the failing tests**

Replace `other-new-function` in `CASES` with:

```ts
{ name: 'new-function', code: "expect(new Function('exports', 'return 1')()).toBe(1);" },
{ name: 'eval', code: "expect((0, eval)('(function(){return 1})')()).toBe(1);" },
{ name: 'vm-script', head: "import vm from 'node:vm';", code: "expect(vm.runInNewContext('(function(){return 1})()')).toBe(1);" },
{
  name: 'compiled-template',
  code: "expect(new Function(fs.readFileSync(data('t.txt'), 'utf8'))()).toBe(1);",
  files: { 'data/t.txt': 'return 1' },
  holds: ['f:data/t.txt'],
},
// A script that names itself may be a file the recorder failed to place.
{
  name: 'self-named',
  code: "expect(new Function('return 1\\n//# sourceURL=made-up.js')()).toBe(1);",
  flags: [['unmapped-script', 'made-up.js']],
},
```

Add two cases to Task 2's table. In both, generated code in `node_modules/third/index.js` loads the member, and the test awaits what `third` exports:

| Case | `third` | `holds` |
|---|---|---|
| a script imported by generated code | `new Function('u', 'return import(u)')('member')`, with `exports: './lib/a.js'` | `f:packages/member/lib/a.js`, `f:packages/member/package.json` |
| a JSON file imported by generated code | the same with `{ with: { type: 'json' } }` and `'member/d.json'` | `f:packages/member/d.json`, `f:packages/member/package.json` |

- [ ] **Step 2: Run them to make sure they fail**

Run: `npm test -- packages/vitest/test/test-code.test.ts packages/vitest/test/gaps.test.ts`
Expected: the first four cases and the two in `gaps.test.ts` fail on an `unmapped-script` flag alone, with every node of `holds` in the record. `self-named` passes. If a node of `holds` is missing, Task 2's rule is not complete: go back to it before removing the flag.

- [ ] **Step 3: Leave out scripts made from a string**

In `takeCoverage`, skip a script whose `url` is `''` or `evalmachine.<anonymous>`. This covers the two special cases that exist today, `@vitest/snapshot`'s and tinypool's `getImportESM`. Remove what served only them: `SNAPSHOT_SOURCE`, `ignoreSnapshotScripts`, `ignoredEmptyScriptIds`, `debuggerListener`, `isTinypoolWorker`, `isTinypoolUrl`, every `Debugger.*` call, and the test about `debugger` statements with its scenario.

- [ ] **Step 4: Run the tests on all three majors, and prove them**

Run: `test-code.test.ts`, `gaps.test.ts` and `worker.test.ts` on all three majors.
Expected: PASS, the `snapshot` case included. Mutation: keep `evalmachine.<anonymous>` in the payload.

- [ ] **Step 5: Commit**

```bash
git add packages/vitest
git commit -s -F <scratch>/msg.txt   # fix(vitest): code made from a string does not flag a record
```

---

### Task 4: The measuring scripts

**Files:**
- Modify: `packages/core/src/record/summary.ts`, `bench/records-summary.ts`
- Create: `scripts/lib/closure-check.ts`, `scripts/lib/record-compare.ts`, `bench/record-closure-check.ts`, `bench/record-compare.ts`
- Test: `packages/core/test/record/summary.test.ts`, `scripts/test/{closure-check,record-compare,records-summary}.test.ts`

**Interfaces:**
- Produces, in `summary.ts`:
  - `RecordsSummary.reachUncertain` gains `recordedTests: number`: distinct test files with a record that keeps a `u:` node. hono runs some files in three projects, and the golden count is of files.
  - `flagDetails(file: RecordsFile, limit: number): Readonly<Record<string, readonly (readonly [detail: string, records: number])[]>>`: by flag kind, the details on the most records first, ties by detail.
- Produces, in `closure-check.ts`:
  - `SPOILED = '}{ spoiled by the closure check\n'`
  - `filesToSpoil(record: TestRecord, tracked: readonly string[]): readonly string[]`
  - `sampleRecords(file: RecordsFile, size: number, seed: number): readonly TestRecord[]`: unflagged records only.
  - `type Verdict = { readonly kind: 'holds' } | { readonly kind: 'unstable' } | { readonly kind: 'miss'; readonly file: string }`
  - `checkRecord(record: TestRecord, io: { readonly tracked: readonly string[]; run(spoil: readonly string[]): boolean }): Verdict`. `run` returns whether the test gave its recorded outcomes with those files spoiled.
- Produces, in `record-compare.ts`:
  - `compareRecordFiles(a: RecordsFile, b: RecordsFile): Comparison`. It throws when the two name different commits or trees.
  - `Comparison` holds `onlyA` and `onlyB` (`project\0test` keys), `tests` (for each shared key: the nodes only in A, only in B, and in both with another hash, and each side's flags) and `byNode` (each such node with its number of tests, the most common first).

- [ ] **Step 1: Write the failing tests**

```ts
// closure-check.test.ts: a fake `run` over the tracked files a.ts, b.ts, c.ts, d.ts; the record holds f:a.ts
expect(filesToSpoil(record, tracked)).toEqual(['b.ts', 'c.ts', 'd.ts']);
expect(checkRecord(record, { tracked, run: () => true })).toEqual({ kind: 'holds' });
expect(checkRecord(record, { tracked, run: (spoil) => !spoil.includes('c.ts') })).toEqual({ kind: 'miss', file: 'c.ts' });
// It fails with nothing spoiled: no finding (Review Focus 3).
expect(checkRecord(record, { tracked, run: () => false })).toEqual({ kind: 'unstable' });
// The search for the file takes about log2 of the files, not one run each.
expect(runs).toBeLessThanOrEqual(2 + Math.ceil(Math.log2(tracked.length)));
expect(sampleRecords(file, 5, 1)).toEqual(sampleRecords(file, 5, 1));

// record-compare.test.ts
expect(compareRecordFiles(file, file).byNode).toEqual([]);
expect(() => compareRecordFiles(file, otherCommit)).toThrow(/different commits/);

// summary.test.ts: two records flagged subprocess git, one of them also subprocess node
expect(flagDetails(file, 1)).toEqual({ subprocess: [['git', 2]] });
```

- [ ] **Step 2: Run them to make sure they fail, then implement the libraries**

Run: `npm test -- scripts/test packages/core/test/record/summary.test.ts`
Expected: FAIL for missing exports, then PASS. `checkRecord` runs once with nothing spoiled, then with everything, then halves the set.

- [ ] **Step 3: `bench/records-summary.ts --config <file>`**

Without the option it reads HEAD's config, as now. With it, the file's SHA-256 must equal every record's `config`; otherwise it prints both hashes and exits 1 (Review Focus 4). It adds `flagDetails(file, 20)` to its output, and it runs in the directory of the recorded repository.

```ts
// records-summary.test.ts: a repository from fixtureRepo('basic'), recorded with --config good.json
expect(summarize('--config', 'good.json').status).toBe(0);
const wrong = summarize('--config', 'other.json');
expect(wrong.status).toBe(1);
expect(wrong.stderr).toContain(sha256(good));
expect(wrong.stderr).toContain(sha256(other));
```

- [ ] **Step 4: The two command-line scripts**

- `bench/record-closure-check.ts <records> [--sample <n>] [--seed <n>] [--shard <i>/<n>] -- <vitest command>`:
  - It refuses to run in a checkout that has a tracked change or no `.trommel-check` marker file, so it can only run in a copy made for it.
  - For each run it restores the tracked files, removes `node_modules/.vite` and Vitest's module cache, writes `SPOILED` into the files, and runs the command for the one test file and project. Symlinks and submodules are never spoiled.
  - It compares the JSON report with the recorded pass, prints canonical JSON (counts by verdict, and each miss), and exits 1 on a miss.
  - Its header says what it does not cover: listings, files that are absent, and packages.
- `bench/record-compare.ts <a> <b>` prints `compareRecordFiles` as canonical JSON.

- [ ] **Step 5: Try the closure check on a known miss**

On a copy of the `basic` fixture, record it, and remove one source file's node from the records file by hand.
Expected: verdict `miss`, with that file. On the untouched records file, every verdict is `holds`.

- [ ] **Step 6: Commit**

```bash
git add packages/core scripts bench
git commit -s -F <scratch>/msg.txt   # feat(bench): check, compare and summarize records of any repository
```

---

### Task 5: Record vuejs/core, hono and excalidraw

**Files:**
- Create: `bench/results/<date>-records-{vuejs-core,hono,excalidraw}-linux.json`
- Modify: `bench/RECORDING.md`, `bench/README.md`

Do vuejs/core first, then hono, then excalidraw. Steps 1 to 5 are done for each before the next begins.

- [ ] **Step 1: Record**

```sh
. ~/trommel-m2/env.sh; cd "$M2/repos/<name>"
node "$M2/trommel/packages/cli/src/main.ts" record \
  --config "$M2/trommel/tools/golden/repos/<owner>__<name>/trommel.config.json" \
  --out "$M2/out/<name>/records.json" -- \
  node node_modules/vitest/vitest.mjs run <args> --reporter=default --reporter=json --outputFile.json="$M2/out/<name>/recorded.json"
```

Expected: the exit code and the outcomes of `plain.json`, a record for each file that passed, and an empty `git status --porcelain`. Any difference in outcome is a recorder bug, and goes through "When a recording finds a missed dependency" below.

- [ ] **Step 2: Summarize**

Run `bench/records-summary.ts` with `--config`. Compare `reachUncertain.static` with the golden count: 154 for excalidraw, 28 for hono, and 185 for vuejs/core, whose golden count of 198 includes the 13 e2e files that do not run here. A difference is explained by the files that were left out, or it is a bug. The results file holds the versions, the command, the plain and recorded outcomes, the summary, the flag details and Step 3's counts.

- [ ] **Step 3: Check the records**

Copy the checkout with `cp -a` to `~/trommel-m2/check/<name>-<i>`, one copy per shard, and create the marker in each. Run the closure check on every unflagged record if that takes under 30 minutes, else on a seeded sample of at least 60. Run the shards at the same time, no more than the memory allows.
Expected: no miss. An `unstable` record is listed with its reason.

- [ ] **Step 4: Triage every kind of flag**

For each (kind, detail) in the summary, decide once and write it down in `bench/README.md`:
- **Any ordinary project would get it:** fix it now, with a failing test first. The question to ask: would a project that uses this package as its documentation shows be flagged?
- **It names something the recorder cannot see** (a child process, a native reader), or a setting few projects have: it stays, and is a precision cost for M4.

Already expected: `subprocess` on hono's workerd and build tests, and `resolution-mismatch` where `oxc.jsx.importSource: './src/jsx'` decides a load, which HANDOFF §11 names as a known cost.

- [ ] **Step 5: Merge three shards of vuejs/core in all six orders**

As plan 2 did for Trommel, with `--shard=1/3` to `3/3` in the command. Expected: one SHA-256 for all six.

- [ ] **Step 6: Commit, once per repository**

```bash
git add bench
git commit -s -F <scratch>/msg.txt   # bench: vuejs/core's records
```

#### When a recording finds a missed dependency

A miss is a file that decides a test's result and is neither in its record nor behind a flag, whoever finds it: the closure check, the cross-check, or a reader of the records. Stop the task and:
1. find the root cause with superpowers:systematic-debugging, on a copy, and not in the clone;
2. write the smallest fixture that shows it under `packages/vitest/test/`, and watch it fail;
3. fix it, coarsely if need be, and run the fixture on all three majors;
4. commit it by itself, and add a dated note to the DECISIONS item it corrects;
5. fetch the commit into the WSL checkout, and record every repository again that was recorded before the fix. Their results files are replaced, so all four come from one recorder.

If the only sound fix is a flag that ordinary projects would get, ask Ojas before building it.

---

### Task 6: The real cases of gaps 2 and 3

**Files:**
- Test: `packages/vitest/test/gaps.test.ts`
- Modify: `bench/README.md`

- [ ] **Step 1: Write the test for a real Sass load path**

excalidraw's own suite does not show it, because Vitest skips stylesheets unless `css` is set. The test is skipped when `packageDir('sass')` finds nothing beside the Vitest under test.

```ts
it('gap 2 with the real Sass: a load path decides the partial', { timeout: 120_000 }, (context) => {
  // config: css: true, and scss options with both loadPaths and includePaths = [styles/first, styles/partials]
  // styles/main.scss: @use 'theme'; and a rule that uses theme.$c. styles/partials/_theme.scss: $c: dark;
  // the test imports '../styles/main.scss?inline' and expects it to contain 'dark'
  const keys = rec.closure.map(([key]) => key);
  expect(keys).toContain('f:styles/partials/_theme.scss');
  // A partial added to the earlier load path would win, so its absence or that folder is in the record.
  expect(keys.some((key) => key === 'f:styles/first/_theme.scss' || key === 'd:styles/first')).toBe(true);
});
```

`styles/first` holds a `.gitkeep`. A flagged record also closes the gap: if Sass reads natively, assert the flag it gets, and say so in the entry.

- [ ] **Step 2: Run it in WSL with excalidraw's packages**

Run, in `~/trommel-m2/trommel`: `TROMMEL_VITEST_BIN="$M2/repos/excalidraw/node_modules/vitest/vitest.mjs" npm test -- packages/vitest/test/gaps.test.ts`
Expected: PASS, and the Sass test is not skipped. A failure goes through Task 5's procedure.

- [ ] **Step 3: Record vuejs/core without its declared aliases**

Copy its config without `aliases` to `$M2/out/vuejs-core/no-aliases.json`, and record with it.
Expected: every record whose test loads a file through an alias is flagged `resolution-mismatch`, or holds the file that ran. Run the closure check on the unflagged records. Expected: no miss.

- [ ] **Step 4: Look for gap 1 in the four recordings**

List each observed resolution from a package to a repository file, and the member it loads. "None" is a result, and the entry then says that gap 1 rests on the fixtures of Task 2.

- [ ] **Step 5: Commit**

```bash
git add packages/vitest/test/gaps.test.ts bench/README.md
git commit -s -F <scratch>/msg.txt   # test(vitest): the gaps with real Sass and undeclared aliases
```

---

### Task 7: Trommel again, on Windows and in WSL

**Files:**
- Create: `bench/results/<date>-records-trommel-{win32,linux}.json`
- Modify: `bench/README.md`

- [ ] **Step 1: Install and record on both, at one commit**

On Windows, replace the junctions in this worktree with `npm ci`, after checking that they are junctions. Record both with `bench/README.md`'s command, and summarize them.
Expected: each recorded run passes the files of its plain run.

- [ ] **Step 2: The cross-check, on both (design §9.2)**

Delete the store, run `vitest run --experimental.recordDependencies`, then run `bench/record-crosscheck.ts`. This is the only one of the four repositories whose Vitest has a store.
Expected: no miss on either.

- [ ] **Step 3: The cost of Tasks 2 and 3**

Compare the Windows summary with [2026-12-25's](../../../bench/results/2026-12-25-records-trommel-win32.json): records, unflagged records and the median closure. The suite has grown, so report the shared test files apart. If fewer records are unflagged, find out why before going on.

- [ ] **Step 4: Compare Windows with WSL (design §9.3)**

Run `bench/record-compare.ts` on the two files. Explain each node that differs in `bench/README.md`, by group. Packages built for one platform and tests that skip on one platform are expected. Anything else is a bug until it is explained.

- [ ] **Step 5: Commit**

```bash
git add bench
git commit -s -F <scratch>/msg.txt   # bench: Trommel's records on Windows and Linux, compared
```

---

### Task 8: T7, the cost of recording

It runs last, on the recorder as Tasks 2 to 7 leave it. A later change to `packages/vitest/src` or to `trommel record` means it runs again.

**Files:**
- Modify: `bench/TARGETS.md` (an amendment, before the first number), `packages/cli/src/record.ts`, `bench/README.md`
- Create: `scripts/lib/overhead.ts`, `bench/record-overhead.ts`, `bench/results/<date>-record-overhead-linux.json`
- Test: `scripts/test/overhead.test.ts`

**Interfaces:**
- Produces, in `record.ts`, with `record()`'s behaviour unchanged:
  - `prepareRecord(command: Extract<Command, { name: 'record' }>, io: Io): Promise<PreparedRecord>`: everything `record()` does before it starts the command.
  - `finishRecord(prepared: PreparedRecord, evidence: RunEvidence, io: Io): Promise<void>`: from the evidence to the two written files. The closure step that T7 reports is `readEvidence` and this.
- Produces, in `overhead.ts`:
  - `interface TimedRun { readonly mode: string; readonly round: number; readonly ms: number; readonly outcomes: Readonly<Record<string, string>> }`, where round 0 is the warm-up.
  - `modeOrder(modes: readonly string[], round: number): readonly string[]`: rotated by one each round.
  - `overheadOf(runs: readonly TimedRun[], rounds: number, baseline: string): { readonly median: Readonly<Record<string, number>>; readonly overhead: Readonly<Record<string, number>> }`, where overhead is `median / baseline median - 1`.

- [ ] **Step 1: Write down the rule before the first number**

Add a dated amendment to `TARGETS.md`, and commit it alone:
- T7 compares the wall time of the Vitest command in a recorded run (binary mode) with that of the same command run plainly. The closure step is reported separately, as design §9.1 says.
- Per repository: one warm-up round and five timed rounds. A round runs every mode once, in a rotated order. The median counts.
- All four repositories run on one machine, in WSL, with nothing else running.
- T7 is met when binary mode adds at most 25% on each of the four. Otherwise it is missed, and the table shows where.
- The plain run is the project's own command, with coverage off where its config turns it on (hono).
- No number is reported for a repository whose outcomes differ between any two runs.
- The target is unchanged.

- [ ] **Step 2: Write the failing tests**

```ts
const run = (mode: string, round: number, ms: number, outcomes = { 'a.test.ts': 'passed:3' }) => ({ mode, round, ms, outcomes });
// two timed rounds; the warm-up (round 0) is slow and does not count
expect(overheadOf(runs, 2, 'plain')).toEqual({ median: { plain: 100, binary: 120 }, overhead: { binary: 0.2 } });
expect(() => overheadOf(runsWithAFailure, 2, 'plain')).toThrow(/a\.test\.ts/); // Review Focus 5
expect(() => overheadOf(runsWithoutAFile, 2, 'plain')).toThrow(/a\.test\.ts/);
expect(() => overheadOf(runs, 3, 'plain')).toThrow(/3 timed runs/);            // a round is missing
expect(modeOrder(['plain', 'binary', 'count'], 1)).toEqual(['binary', 'count', 'plain']);
```

- [ ] **Step 3: Implement `overhead.ts`, split `record()`, and write the script**

`bench/record-overhead.ts --config <file> [--rounds 5] [--also <mode>=<extra flags>] -- <vitest command>`:
- modes `plain`, `binary` and `count`, the last two through `prepareCommand`, `recordEnv` and `TROMMEL_RECORD_COVERAGE`. Each `--also` adds a plain mode with extra flags;
- the same JSON reporter in every mode, and its results as `outcomes`, one for each file and project;
- the closure step timed on each round's binary evidence, and the evidence's size;
- canonical JSON with every time, the versions and the commit.

Run: `npm test -- scripts/test/overhead.test.ts packages/cli/test/record.test.ts packages/cli/test/record-command.test.ts`
Expected: PASS, with the two CLI files unchanged.

- [ ] **Step 4: Run the study**

Close other programs, keep the computer awake (it slept during a recording on 2026-12-25), and run one repository at a time.

| Repository | Beside plain, binary and count |
|---|---|
| excalidraw, vuejs/core | nothing |
| hono | plain with `--coverage.enabled=false` is the baseline; the run as configured is reported beside it |
| hono, Trommel | a plain run with Vitest's module cache off, where that version has one: the flag is in its `vitest --help`. Recording turns the cache off (DECISIONS 66 item 1), so this shows how much of the cost is that |

If a repository's timed runs of one mode spread by more than 15% around the median, look for what disturbed them, and repeat the whole study of that repository. Keep the first run's file too, and say why it was repeated.

- [ ] **Step 5: If T7 is missed**

Report it as it is. Then measure where the time goes, with two more recorded modes on the worst repository: hooks without coverage, and coverage without hooks. Try V8's best-effort coverage or `Debugger.scriptParsed` as a third capture mode in the study only (design §11), and check with the closure check that it loses nothing. Whether the default changes is a separate decision, with its own entry.

- [ ] **Step 6: Commit**

```bash
git add packages/cli scripts bench
git commit -s -F <scratch>/msg.txt   # bench: T7, what recording costs on four repositories
```

---

### Task 9: The decisions, and M2's close

**Files:**
- Modify: `DECISIONS.md`, `HANDOFF.md`, `README.md`, `docs/roadmap.md`, `docs/architecture.md`, `bench/README.md`, `packages/vitest/README.md`

- [ ] **Step 1: DECISIONS 67, the three gaps and the recordings**

Its decision says that no skip that rests on a record can miss one of the three gaps, because the record holds what decided the load or carries a flag. For each gap it names the evidence:

| Gap | What the record holds | Shown by |
|---|---|---|
| 1. A package requires an undeclared workspace name | the file, and what chose it (Task 2's rule, written out) | the cases of Task 2, and Task 6 Step 4 |
| 2. A stylesheet's load path or alias | the partial, and the places looked at before it; without `css` the stylesheet cannot change a result | `gap-stylesheet`, and real Sass |
| 3. An undeclared alias | `resolution-mismatch`, with the alias kept for M3 | `gap-alias`, and vuejs/core without its aliases |

A plan that rests on the static map alone never enforces, and keeps all three as limits (HANDOFF §11). The entry also holds: Task 3's rule and why it is sound, the closure check with its counts and what it does not cover, the numbers of the four recordings, each miss that was found with its fix, and what waits for M4. Entries 64 and 66 get dated notes where 67 changes them.

- [ ] **Step 2: DECISIONS 68, T7**

The table of medians and overheads, met or missed, the closure step, count mode against binary, the module cache's share, and why binary stays the default or what would change it.

- [ ] **Step 3: Close M2 where the documents track it**

- `docs/roadmap.md`: M2 is done, with each criterion and its proof. "Every unmapped script flagged" gets the meaning of entry 67. M3 is next.
- `HANDOFF.md`:
  - header and §1: this plan's line, the test count, and M3 as the next step;
  - §3 and §4: the counts and the new files;
  - §9: the recorded numbers;
  - §10 item 19: struck through, decided by 67;
  - §11: "Not run" loses what now ran, and gains what the triage left for M4;
  - §12: `~/trommel-m2`, what it holds and how to remove it.
- `README.md`: M2's row, the status line, the milestone diagram, and "works today" against "not built".
- `docs/architecture.md` §8's risk row 5 on record overhead, and `packages/vitest/README.md`: T7's result and the versions run.

Run `grep -rnE "third plan|open-source runs|M2 has started|are next" --include=*.md . | grep -v node_modules | grep -v docs/superpowers`.
Expected: nothing that still speaks of this work as ahead.

- [ ] **Step 4: Verify everything**

Run the five commands of "Verification" at the same time where they do not share output, then the fixture tests with `TEMP` and `TMP` on a clean folder.
Expected: all clean, `check` exits 0, and `git diff origin/main --stat -- tools/golden/repos packages/core/test/graph/golden.test.ts packages/core/test/smap` prints nothing.

- [ ] **Step 5: Commit, and ask before the push**

```bash
git add DECISIONS.md HANDOFF.md README.md docs bench packages/vitest/README.md
git commit -s -F <scratch>/msg.txt   # docs: M2 is done (DECISIONS 67 and 68)
```

Ask Ojas before pushing the branch and opening the pull request, and again before the merge. M2 is done when that pull request merges. Then ask whether `~/trommel-m2` stays for M3.

## Coverage of the design

| Design | Task |
|---|---|
| §7, the three gaps and their entry | 2, 6, 9 |
| §8, the setup and the fallback | 1 |
| §8, the recordings and their summaries | 4, 5 |
| §9.1, T7 | 8 |
| §9.2, the cross-check | 7 |
| §9.3, Windows against WSL (its first check, two recordings alike, was plan 2's) | 7 |
| §10 item 3, M2's close | 9 |
| §11, a cheaper capture mode | 8, Step 5 |
| §12, the share of flagged records and of kept `u:` nodes | 5 |
