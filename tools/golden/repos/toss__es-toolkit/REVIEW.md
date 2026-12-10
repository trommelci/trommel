# toss/es-toolkit: review (first pass)

- **Pin:** commit `24e7a7b8cb8035fae1ea2e7b507aab96698a38b9`, tree `3e7a06985c00f96611b57d21542c3c791da62baf`. The golden commit `283f17a43926feee67be4489205d5c9c0ad80010` (tree `9986b3e040bf25475a1d0b2fbd5c92418c54c698`) adds only `trommel.config.json`.
- **Engine:** `trommel-static-6`.
- **The map:** 4,880 files, 2,027 lexed, 712 tests, 8,557 nodes, 26,322 edges (25,604 static, 718 declared), 34 uncertain files, 0 tests that reach one.
- **The check:** 2,008 files, 0 unparsed, 5,662 sites, 25,732 resolutions, 0 disagreements. `accepted.json` is empty.
- **Who:** the builder wrote this first pass on 2026-12-04. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **Corrected on 2026-12-07:** the lockfile node of DECISIONS 45 moved the engine to `trommel-static-6`. `summary.json` now has 8,542 nodes (2,980 `p:`), 25,997 edges (25,279 static) and a SMAP file of 460,559 bytes; apart from the map's hashes and the sample, nothing else in it moved. 5 of the 100 sampled edges are new, each right by construction: 2 from the lockfile node to a name node, 3 from an entry to the lockfile node. The sample numbers below are those of the `trommel-static-5` summary, at `e0afef9`. Finding 2 is fixed by that node, and Precision costs item 1 folds into its cost.
- **Corrected on 2026-12-07:** Finding 3 is fixed (DECISIONS 48): each of the 15 `.vue` files that `docs/.vitepress/theme/index.js` imports has an uncertain node of its own, and `theme/index.css` is scanned and loads nothing; still no test reaches an uncertain file. Uncertain causes adds the 15 to the first pass's counts. The sample table now follows `summary.json` at `trommel-static-5`: three edges left (16, 73 and 74: `generate-bundle-size.mjs`, `node6/run.cjs` and `vite-polyfill/main.mjs` to their uncertain nodes), and three came in, `.yarn/releases/yarn-4.12.0.cjs`'s (16, DECISIONS 52) and two `.vue` edges (34 and 35), so the rows between moved, and the references to them moved with them. The map and engine lines give that summary, which also counts DECISIONS 51 to 57 (#42); the rest of this review does not show those yet.
- **Corrected on 2026-12-11:** DECISIONS 45 to 50 merged together on `fix/handoff8-combined`, onto `main` at `0b64b83` (which has DECISIONS 44), in merge commits `3708c16`, `52ffb52` and `bd5756f`, with `756c64e` for the imports the engine adds below a nested project. The engine is `trommel-static-6`, one bump for all of them, and the header lines above follow this `summary.json`. Against `main`: static edges 20,789 → 25,604, `p:` nodes 1,808 → 2,980, uncertain files 19 → 34; the tests that reach an uncertain file stay 0. The numbers in the corrections above are each fix's own, on its own branch.
- **How:** every source was read at the pin with `git -C .trommel/golden/toss__es-toolkit show 24e7a7b:<path>`. A scratch script rebuilt the map through the CLI (same SHA-256 as `summary.json`), then re-ran the lexer and the resolver on each importer to find the import line behind each edge. It also ran the check's own TypeScript scan over every lexed file, for the self-imports, the unlexed imports and the `createRequire` sites. Tests per uncertain class were counted with `forwardReach` on the map, once as it is and once without each test's edge to `g:inputs.global`. What one edit reruns was counted by replaying the planner's unreached rule (`packages/core/src/select/plan.ts`) with `reverseReach`. Lockfile edges were read in `yarn.lock`.

## Config

**The inclusion rule** (the same for all six): the suites of the root runner config and of each workspace's `test` script, Vitest and Jest only, minus type tests.

**The runner.** Vitest 4.1.10 (root devDependency `vitest: ^4.1.10`, locked at 4.1.10, `yarn.lock:15946`) on Vite 8.1.3 (`yarn.lock:15754`). The root `test` script is `vitest --coverage`; CI's `test` job runs `yarn vitest`, and on pull requests `yarn vitest --changed <base>`, Vitest's own filter on the same set (`.github/workflows/ci.yml`). Of the four workspaces, only `tests/types` has a `test` script, `vitest run`, which runs type tests (Left out). Vitest 4 is not in git, so its defaults are taken from its documentation, as in Task 10.

**The install.** Yarn 4.12.0 (`packageManager: yarn@4.12.0`, `yarnPath: .yarn/releases/yarn-4.12.0.cjs`), with a lockfile of `__metadata.version: 8`, spec §5's "Berry 8". `.yarnrc.yml` sets no `nodeLinker`, so Yarn 4's default, Plug'n'Play, applies, with the default `pnpMode` (`strict`) and `pnpFallbackMode` (`dependencies-only`).
- **At run time there is no `node_modules`.** `yarn install` writes `.pnp.cjs` and `.pnp.loader.mjs`, which `.gitignore` keeps out of git, and `yarn vitest` loads them through `NODE_OPTIONS` (`tests/check-dist.spec.ts:84-86` says so). Each package then gets, for a bare name, the copy its own manifest declares, as `yarn.lock` resolves it; a peer gets the copy its parent provides. A workspace that requires a name it does not declare fails. A third-party package that does falls back to the root workspace's dependencies.
- **Trommel's lockfile edges follow the same declarations** (DECISIONS 37). A bare import takes the lookup of its own workspace's declaration, `p:npm:<workspace>/node_modules/<name>` (samples 18, 29, 37 and 83), or the name node, which links every copy, when the workspace does not declare the name. An entry links the entries of its `dependencies` and the name node of each peer (sample 84). That covers what Plug'n'Play resolves, and more for peers (Precision costs, item 1).
- **Two routes are not in `yarn.lock`:** that fallback, and the dependencies that `.yarnrc.yml`'s `packageExtensions` add. Spec §8.2's coarse lockfile node covers both (Finding 2).
- Three bare imports in the tree name a package their workspace does not declare: `pnpapi` in two SDK files (Uncertain causes) and `@vue/server-renderer/package.json` at `docs/.vitepress/shared.mts:160`, which takes the name node. No test reaches any of the three files.

**Where the project comes from.** The root `vitest.config.mts` is the only runner config of this suite. It has no `projects`, so it is one project, named by `test.name: packageJson.name`, `es-toolkit`. There is no root `vite.config.*`. `tests/types/vitest.config.mts` configures the type tests, and the three `tests/browser-compat/fixtures/*/vite.config.mjs` configure Vite builds; this run reads none of them.

**The project.** Vitest 4's default include `**/*.{test,spec}.?(c|m)[jt]s?(x)` is written `**/*.{test,spec}.{js,ts,jsx,tsx,cjs,cts,mjs,mts,cjsx,ctsx,mjsx,mtsx}`.

| Project | Runner config | `include` | `exclude` | Tests | Reason |
|---|---|---|---|---|---|
| es-toolkit | `vitest.config.mts` | Vitest default | `benchmarks/**/*`, `tests/types/**/*`, `.yarn/**/*` | 712 | The config's exclude is `['./benchmarks/**/*', './tests/types/**/*', '.yarn/**/*']`. tinyglobby normalizes the leading `./` away (`posix.normalize`), and the oracle's matcher and Trommel's read it literally, so it is written without. It replaces Vitest's default exclude (no `configDefaults.exclude` spread), so `node_modules` is not excluded; under Plug'n'Play there is none. `.yarn/**/*` keeps out what Yarn writes there, such as the unplugged copy of `vitepress-plugin-sandpack` (`dependenciesMeta`); in git `.yarn/` holds only `releases/` and `sdks/`, with no test. |

The include matches 816 files. `benchmarks/**/*` removes the 104 specs of `benchmarks/bundle-size`, and `tests/types/**/*` and `.yarn/**/*` remove none at the pin, so the map has 712 tests, all `*.spec.ts`: 710 under `src/` (`compat` 306, `fp` 77, `array` 68, `server` 51, `predicate` 33, `object` 25, `string` 23, `types` 23, `function` 21, `math` 16, `bigint` 13, `iterator` 13, `map` 12, `util` 10, `set` 9, `promise` 7, `error` 2, `query-string` 1), `tests/__proto__.spec.ts` and `tests/check-dist.spec.ts`. Task 10 computed the set three ways (the runner's matching emulated, the oracle's matcher, Trommel's `discoverTests`) and got 712 each, and its final review recounted it. This review matched the config's patterns against the tree with the oracle's matcher and got the same 712 files as `map.tests`.

**The environment.** No setting here depends on it. `--coverage` and `test.coverage` choose what is measured, not what runs.

**`inputs.global`:** none. No config sets `setupFiles` or `globalSetup`, and `vitest.config.mts` and `package.json` are default global inputs already.

**Left out:**
- **`benchmarks/bundle-size`, 104 specs:** it is not one of the repository's test suites. The root config excludes `benchmarks/**`, the `benchmarks` workspace has no `test` script, and its one Vitest script, `check-bundle-size`, runs `vitest run --update bundle-size`. CI's `bundle-size.yml` runs it on changes to `src/**`, `benchmarks/**`, `package.json` or `yarn.lock`, and when its snapshots are stale it rewrites them and pushes the update.
- **Type tests:** the two `*.spec-d.ts` files of `tests/types`, which its `test` script runs with `typecheck.enabled` and `only: true`. They are not runtime tests, and the map has no type-only edges. The default include does not match `.spec-d.`, so the root's `tests/types/**/*` removes nothing.
- **`benchmarks/performance`:** 291 `*.bench.ts` files that `bench` runs with `node performance/run.ts` (mitata), no test runner. The default include does not match them.
- **`tests/browser-compat`:** Node scripts and Vite and webpack builds (`generate`, `node-check`, `build:*`, `run-browsers`), no test runner.
- **`.scripts/tests`:** inputs of the `transform` script (jscodeshift), no tests.

## Runner aliases

**None.** This review read every config that Vitest reads for this suite, and the ones it does not:
- `vitest.config.mts`: `test.name`, `test.exclude`, `test.coverage`, `test.watch` and `test.deps.optimizer.ssr`. It has no `resolve` key, `test.alias`, `plugins` or `server.deps`.
- Not read by Vitest for this suite: `tests/types/vitest.config.mts` (`test.name`, `test.watch`, `test.typecheck`), the three `tests/browser-compat/fixtures/*/vite.config.mjs` (`root`, `base`, `build`, and `@vitejs/plugin-legacy` in `vite-legacy`), `tests/browser-compat/fixtures/webpack/webpack.config.mjs`, and VitePress's config in `docs/.vitepress/`.

`git grep -n -E "alias|moduleNameMapper|conditions|mainFields|dedupe|resolve:|optimizer|server\.deps|deps:" 24e7a7b -- '*.config.*'` finds three lines: `vitest.config.mts:14` and `:15`, the optimizer below, and `tests/browser-compat/fixtures/webpack/webpack.config.mjs:24`, a loader rule's `resolve: { fullySpecified: false }` in a webpack build. `git grep -n -E "\b(alias|moduleNameMapper|resolve)\s*:" 24e7a7b` over every `.ts`, `.mts`, `.cts`, `.js`, `.mjs` and `.cjs` file but the Yarn release (7 lines of Yarn's own bundled code, which no test loads) finds that line and two more, `docs/.vitepress/shared.mts:147` and `:148`, where VitePress's Vite config aliases `vue`, `vue/server-renderer` and `@vue/server-renderer` to directories it finds at run time with `require.resolve(…, { paths })`, for the docs build. No Vitest run reads it, and no test reaches the file. There is no Jest config, so no `moduleNameMapper`. No tsconfig sets `paths` or `baseUrl` (Governing tsconfig), and `git grep -n '"imports"' 24e7a7b -- '*.json'` finds nothing.

**One setting changes how a module loads: `test.deps.optimizer.ssr`,** with `enabled: true` and `include: ['es-toolkit', 'es-toolkit/compat']`. Vitest pre-bundles the two entries with Vite's dependency optimizer, and a test that imports one loads the bundle instead of the separate modules. Vite finds the entries through the root `package.json`'s `exports`, which name only `./src/…` files (its `publishConfig.exports`, which name `dist/`, apply only to the packed tarball), so the bundle holds the same modules as the entry file and what it imports. Checked against the rebuilt map:

| Specifier | Sites in tests | What Vitest loads | Static resolution | Verdict |
|---|---|---|---|---|
| `es-toolkit` | 1: `tests/__proto__.spec.ts:2` | a bundle of `src/index.ts` (`exports["."]`) and what it imports | `f:tests/__proto__.spec.ts` → `f:src/index.ts` | same |
| `es-toolkit/compat` | 17, one each in 17 `src/compat` specs (`array/{findLast,groupBy,reduce,reduceRight,sampleSize,uniqWith}`, `function/memoize`, `math/divide`, `object/{clone,cloneWith,pickBy,toPairs,toPairsIn,values,valuesIn}`, `predicate/{isEqual,isMatchWith}`), each at line 2 | a bundle of `src/compat/index.ts` (`exports["./compat"]`) and what it imports | 17 of 17 have an edge to `f:src/compat/index.ts` | same |

At run time either name can only reach the root: `yarn.lock` installs no `es-toolkit` other than `es-toolkit@workspace:.` (line 8541). Trommel reaches it by self-reference from the root's own scope, or by the workspace link where `benchmarks` and `tests/types` declare `"es-toolkit": "workspace:^"`. Over all 455 self-imports in the tree (418 in `benchmarks/performance`, 19 in `tests/types`, the 18 above), the resolver's targets include the root's `exports` target for Node's conditions and for the browser's, and nothing else. Only `es-toolkit/util/hash` has conditions (`node` and `default`), and only a type test imports it.

## Governing tsconfig

Trommel reads only the nearest `tsconfig.json` (HANDOFF §11). Of the 2,027 lexed files:
- **2,024 are governed by the root `tsconfig.json`,** all 712 tests among them.
- **3 by `tests/types/tsconfig.json`:** `tests/types/compat.spec-d.ts`, `subpath.spec-d.ts` and `vitest.config.mts`. It extends nothing, sets no `paths`, and includes `**/*.spec-d.ts`.

**No solution config.** The root `tsconfig.json` has no `references` and no `files`, and extends nothing. `git grep -n -E '"(references|baseUrl|rootDirs|customConditions|moduleSuffixes|paths|files|extends|jsx|jsxImportSource|imports)"' 24e7a7b -- '*.json'` finds only `files`: eight override blocks in `.oxlintrc.json` (lines 52, 78, 82, 199, 288, 293, 379 and 398) and the root `package.json`'s publish list (line 59).

**`include` leaves 347 of the 2,024 out, and no test.**
- The root's `include` is `src`, `.scripts/**/*` and `**/*.spec.ts`, its `exclude` is `tests/types/**/*`, and `allowJs` is unset, so no `.js`, `.mjs` or `.cjs` file is in.
- Left out: `benchmarks/performance` (294), `tests/browser-compat` (18), `docs/.vitepress` (16), the nine `.mjs` files of `.scripts/`, the five lexed files of `.yarn/`, `benchmarks/bundle-size/utils/getBundleSize.ts`, `tests/utils/createPackageTarball.ts`, `tsdown.config.ts`, `vitest.config.mts` and `packlint.config.mjs`.
- No config anywhere sets `paths`, `baseUrl`, `rootDirs`, `customConditions` or `moduleSuffixes`, so reading only the nearest file changes no resolution here.

**What the root sets that bears on loading:** `moduleResolution: Bundler`, `allowImportingTsExtensions` (the 856 source files under `src/` write the extension, so each of their imports is a direct edge and none has an `r:` hub; the hubs into `src/` come from specs that leave it out), and `verbatimModuleSyntax`, under which an import used only as a type must be written `import type`. So in `src/` a value import is a runtime import, which is how the lexer reads it. No config sets `jsx`.

## Sampled edges

The summary's 100 edges, in its order. Provenance 1 is static and 4 is declared. A ⊥ target is a path or name that does not exist, recorded so that its appearing changes the importer. The sample covers 11 strata (from-kind > to-kind), 6 to 10 edges each; `g:inputs.global` has only 6 edges, and all are in it.

**Verdict: 100 right, 0 wrong.**

| # | From | To | Prov. | Verdict | Reason |
|---|---|---|---|---|---|
| 1 | `c:.scripts` | `f:package.json` | 1 | right | `.scripts/package.json` is absent (recorded); the root's is the nearest. The hub also holds the root `tsconfig.json`. |
| 2 | `c:.yarn/releases` | `f:package.json` | 1 | right | `.yarn/releases/package.json` and `.yarn/package.json` are absent (recorded); the root's is next. |
| 3 | `c:.yarn/sdks/typescript/lib` | `f:tsconfig.json` | 1 | right | No `tsconfig.json` in `lib/`, `typescript/`, `sdks/` or `.yarn/` (recorded); the root's. The hub's `package.json` is `.yarn/sdks/typescript/package.json` (`"type": "commonjs"`), the nearest. |
| 4 | `c:benchmarks/bundle-size/utils` | `f:tsconfig.json` | 1 | right | No `tsconfig.json` in `utils/`, `bundle-size/` or `benchmarks/` (recorded); the root's. The hub's `package.json` is `benchmarks/package.json`. |
| 5 | `c:benchmarks/performance` | `f:benchmarks/package.json` | 1 | right | `benchmarks/performance/package.json` is absent (recorded); the `benchmarks` workspace's is next. |
| 6 | `c:docs/.vitepress/data` | `f:docs/package.json` | 1 | right | Two absent levels (recorded), then the `docs` workspace's. |
| 7 | `c:src` | `f:package.json` | 1 | right | `src/package.json` is absent (recorded); the root's, whose `name` and `exports` decide the self-imports. |
| 8 | `c:src` | `f:tsconfig.json` | 1 | right | `src/tsconfig.json` is absent (recorded); the root's. |
| 9 | `c:src/iterator/_internal` | `f:package.json` | 1 | right | Three absent levels, recorded, then the root's. |
| 10 | `c:tests/browser-compat/fixtures/native` | `f:tests/browser-compat/package.json` | 1 | right | Two absent levels (recorded), then the `tests/browser-compat` workspace's (`"type": "module"`). |
| 11 | `f:.scripts/check-subpath-entrypoints.mjs` | `f:docs/ja/browser-support.md` | 1 | right | Line 12, `fileURLToPath(new URL('..', import.meta.url))`, names the repository root, so the file depends on every file below it (DECISIONS 26). It reads `package.json` there (line 13) and links `dist/` (line 26). |
| 12 | `f:.scripts/check-subpath-entrypoints.mjs` | `f:docs/ja/compat/reference/util/gte.md` | 1 | right | As 11. |
| 13 | `f:.scripts/check-subpath-entrypoints.mjs` | `f:docs/ja/fp/reference/omit.md` | 1 | right | As 11. |
| 14 | `f:.scripts/check-subpath-entrypoints.mjs` | `f:src/math/random.spec.ts` | 1 | right | As 11. |
| 15 | `f:.scripts/check-subpath-entrypoints.mjs` | `u:.scripts/check-subpath-entrypoints.mjs` | 1 | right | Line 29, `await import(pathToFileURL(loaderPath).href)`, is non-literal. Lines 46, 86 and 96 call `require`, which line 30 binds to `createRequire(loaderPath)`, a base other than the file's own, so each call is a non-literal record (DECISIONS 41). |
| 16 | `f:.yarn/releases/yarn-4.12.0.cjs` | `u:.yarn/releases/yarn-4.12.0.cjs` | 1 | right | Line 4 uses `require` as a value three times, each a non-literal `require` record since DECISIONS 52 (Finding 1). |
| 17 | `f:.yarn/sdks/typescript/lib/tsc.js` | `u:.yarn/sdks/typescript/lib/tsc.js` | 1 | right | Line 4 destructures `createRequire` from `require('module')`, a reference that is neither an import specifier nor a call (DECISIONS 41's coarse rule). Line 20 is `require(absPnpApiPath)`. Lines 28 and 32 call `absRequire`, bound to `createRequire(absPnpApiPath)` at line 12, another base. |
| 18 | `f:benchmarks/bundle-size/escapeRegExp.spec.ts` | `p:npm:benchmarks/node_modules/vitest` | 1 | right | Line 1 imports `vitest`. The importer's workspace, `benchmarks`, declares `vitest: 4.1.10`, so the lookup is its own; it resolves to `vitest@npm:4.1.10` (`yarn.lock:15946`). A bundle-size spec, not in the test set. |
| 19 | `f:benchmarks/bundle-size/findKey.spec.ts` | `d:benchmarks/__mocks__` | 1 | right | Line 1 imports `vitest`, a package. The importer's nearest `package.json` is `benchmarks/package.json`, so that directory's `__mocks__` listing is recorded with the root's. Both are absent. |
| 20 | `f:benchmarks/bundle-size/fp/shuffle.spec.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`. The resolver records the root `__mocks__` listing (absent, ⊥), where Jest finds a manual mock of a package without a `mock` call. |
| 21 | `f:benchmarks/bundle-size/fp/unionBy.spec.ts` | `c:benchmarks/bundle-size/fp` | 1 | right | Its own directory's config hub. Every lexed file links it. |
| 22 | `f:benchmarks/bundle-size/mapKeys.spec.ts` | `r:benchmarks/bundle-size/utils/getBundleSize` | 1 | right | Line 2, `import { getBundleSize } from './utils/getBundleSize'`; the hub lands on `getBundleSize.ts`. |
| 23 | `f:benchmarks/performance/curry.bench.ts` | `g:workspaces` | 1 | right | Lines 1 to 3 import `es-toolkit`, `es-toolkit/compat` and `lodash`. A bare name is looked up in the workspace map, so the map's set of names is evidence. A benchmark, not a test. |
| 24 | `f:benchmarks/performance/fill.bench.ts` | `d:__mocks__` | 1 | right | Line 3 imports `lodash`, as 20. |
| 25 | `f:benchmarks/performance/head.bench.ts` | `g:workspaces` | 1 | right | Lines 1 to 3, as 23. |
| 26 | `f:benchmarks/performance/isWeakMap.bench.ts` | `g:workspaces` | 1 | right | Lines 1 to 3, as 23. |
| 27 | `f:benchmarks/performance/isWeakSet.bench.ts` | `d:__mocks__` | 1 | right | Line 3, `lodash`, as 20. |
| 28 | `f:benchmarks/performance/last.bench.ts` | `f:src/compat/index.ts` | 1 | right | Line 2 imports `es-toolkit/compat`. `benchmarks` declares `"es-toolkit": "workspace:^"`, which `yarn.lock` resolves to `es-toolkit@workspace:.` (line 8541), the root, whose `exports["./compat"]` is `./src/compat/index.ts`. |
| 29 | `f:benchmarks/performance/mean.bench.ts` | `p:npm:benchmarks/node_modules/lodash` | 1 | right | Line 3. `benchmarks` declares `lodash: 4.18.1`, locked at `lodash@npm:4.18.1` (`yarn.lock:11049`). |
| 30 | `f:benchmarks/performance/methodOf.bench.ts` | `d:benchmarks/__mocks__` | 1 | right | Line 2, `lodash`, as 19. |
| 31 | `f:benchmarks/performance/toFilled.bench.ts` | `c:benchmarks/performance` | 1 | right | Its own config hub. |
| 32 | `f:benchmarks/performance/toPlainObject.bench.ts` | `g:workspaces` | 1 | right | Lines 1 and 2, as 23. |
| 33 | `f:benchmarks/performance/without.bench.ts` | `p:npm:benchmarks/node_modules/lodash` | 1 | right | Line 3, as 29. |
| 34 | `f:docs/.vitepress/components/BundleSizeChart.vue` | `u:docs/.vitepress/components/BundleSizeChart.vue` | 1 | right | `docs/.vitepress/theme/index.js:8` imports it. Trommel does not lex a `.vue` file, so its own imports are unknown, and it has an uncertain node of its own (DECISIONS 48). |
| 35 | `f:docs/.vitepress/components/Sandpack.vue` | `u:docs/.vitepress/components/Sandpack.vue` | 1 | right | `docs/.vitepress/theme/index.js:42`, `import('../components/Sandpack.vue')`, a dynamic import; as 34. |
| 36 | `f:src/array/flatMapAsync.spec.ts` | `r:src/promise/delay` | 1 | right | Line 3, `import { delay } from '../promise/delay'`. |
| 37 | `f:src/array/flatMapDeep.spec.ts` | `p:npm:node_modules/vitest` | 1 | right | Line 1 imports `vitest`. The root declares `vitest: ^4.1.10`, locked at `vitest@npm:4.1.10` (`yarn.lock:15946`). |
| 38 | `f:src/compat/array/flattenDeep.spec.ts` | `c:src/compat/array` | 1 | right | Its own config hub. |
| 39 | `f:src/compat/array/reject.spec.ts` | `r:src/compat/_internal/isEven` | 1 | right | Line 4, `import { isEven } from '../_internal/isEven'`. |
| 40 | `f:src/compat/array/sample.spec.ts` | `p:npm:node_modules/vitest` | 1 | right | Line 1, as 37. |
| 41 | `f:src/compat/function/curryRight.spec.ts` | `r:src/function/partialRight` | 1 | right | Line 5, `import { partialRight } from '../../function/partialRight'`. |
| 42 | `f:src/compat/math/floor.spec.ts` | `r:src/compat/math/floor` | 1 | right | Line 2, `import { floor } from './floor'`. |
| 43 | `f:src/compat/math/parseInt.ts` | `c:src/compat/math` | 1 | right | Its own config hub. Its one import, line 1's `'../util/toString.ts'`, names an exact file, so it is a direct edge. |
| 44 | `f:src/compat/math/rangeRight.ts` | `f:src/compat/util/toFinite.ts` | 1 | right | Line 2, `import { toFinite } from '../util/toFinite.ts'`. With its extension written, the file itself is the edge, with no probe hub. |
| 45 | `f:src/compat/object/cloneDeep.spec.ts` | `r:src/compat/object/cloneDeep` | 1 | right | Line 2, `import { cloneDeep } from './cloneDeep'`. |
| 46 | `f:src/compat/object/forIn.spec.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`, as 20. |
| 47 | `f:src/compat/object/mergeWith.spec.ts` | `g:workspaces` | 1 | right | Line 1 imports `vitest`, as 23. |
| 48 | `f:src/compat/object/property.spec.ts` | `p:npm:node_modules/vitest` | 1 | right | Line 1, as 37. |
| 49 | `f:src/compat/object/result.spec.ts` | `r:src/compat/compat` | 1 | right | Line 9, `import { noop } from '../compat'`. From `src/compat/object/` that names `src/compat/compat`; the hub lands on `compat.ts`. |
| 50 | `f:src/compat/object/transform.ts` | `c:src/compat/object` | 1 | right | Its own config hub. Its seven imports (lines 1 to 7) all name `.ts` files, so they are direct edges. |
| 51 | `f:src/compat/object/unset.spec.ts` | `c:src/compat/object` | 1 | right | Its own config hub. |
| 52 | `f:src/compat/predicate/isArray.spec.ts` | `g:workspaces` | 1 | right | Line 1 imports `vitest`, as 23. |
| 53 | `f:src/compat/predicate/isEmpty.spec.ts` | `g:inputs.global` | 4 | right | A test of es-toolkit. Every test depends on the global inputs. |
| 54 | `f:src/compat/predicate/isError.spec.ts` | `p:npm:node_modules/vitest` | 1 | right | Line 1, as 37. |
| 55 | `f:src/compat/predicate/isFinite.spec.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`, as 20. |
| 56 | `f:src/compat/predicate/isMatchWith.spec.ts` | `g:inputs.global` | 4 | right | A test of es-toolkit. |
| 57 | `f:src/compat/util/now.ts` | `c:src/compat/util` | 1 | right | Its own config hub. The file imports nothing. |
| 58 | `f:src/compat/util/overSome.spec.ts` | `r:src/compat/_internal/stubNull` | 1 | right | Line 8, `import { stubNull } from '../_internal/stubNull'`. |
| 59 | `f:src/fp/array/forEach.spec.ts` | `f:src/fp/pipe.ts` | 1 | right | Line 4, `import { pipe } from '../pipe.ts'`, an exact file. |
| 60 | `f:src/fp/array/isSubset.spec.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`, as 20. |
| 61 | `f:src/fp/array/keyBy.ts` | `c:src/fp/array` | 1 | right | Its own config hub. Line 1 names `../../array/keyBy.ts` exactly. |
| 62 | `f:src/fp/array/takeRight.spec.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`, as 20. |
| 63 | `f:src/fp/array/takeRight.spec.ts` | `f:src/fp/pipe.ts` | 1 | right | Line 3, `import { pipe } from '../pipe.ts'`. |
| 64 | `f:src/fp/array/unzipWith.spec.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`, as 20. |
| 65 | `f:src/fp/iterator/index.ts` | `f:src/fp/iterator/find.ts` | 1 | right | Line 8, `export { find } from './find.ts'`, a runtime re-export. |
| 66 | `f:src/fp/object/omit.spec.ts` | `p:npm:node_modules/vitest` | 1 | right | Line 1, as 37. |
| 67 | `f:src/iterator/_internal/iterator.spec.ts` | `p:npm:node_modules/vitest` | 1 | right | Line 1, as 37. |
| 68 | `f:src/map/findValue.ts` | `c:src/map` | 1 | right | Its own config hub. The file imports nothing. |
| 69 | `f:src/server/colors/italic.ts` | `c:src/server/colors` | 1 | right | Its own config hub. Line 1 names `./_internal/wrapAnsi.ts` exactly. |
| 70 | `f:src/types/NonEmptyArray.spec.ts` | `g:workspaces` | 1 | right | Line 1 imports `vitest`, as 23. Line 2 is `import type`, so the test has no edge to `NonEmptyArray.ts` (Precision costs, item 2). |
| 71 | `f:src/util/attempt.spec.ts` | `r:src/util/attempt` | 1 | right | Line 2, `import { attempt } from './attempt'`. |
| 72 | `f:src/util/hash/browser.spec.ts` | `f:pnpm-workspace.yaml` | 1 | right | Line 1 imports `vitest`. The workspace map is read from the root `package.json` and `pnpm-workspace.yaml`, so both are evidence of every bare import. The second is absent (⊥). |
| 73 | `f:tests/browser-compat/fixtures/native/main.mjs` | `u:tests/browser-compat/fixtures/native/main.mjs` | 1 | right | Line 3 imports `../../generated/cases.mjs`, which `generate-cases.mjs` writes and `.gitignore` keeps out (`/tests/browser-compat/generated`): not found. |
| 74 | `f:tests/browser-compat/fixtures/node6/build.mjs` | `u:tests/browser-compat/fixtures/node6/build.mjs` | 1 | right | Line 52, `require(path.join(OUT_DIR, 'assert.cjs'))`, a non-literal argument, through the `require` bound to `createRequire(import.meta.url)` at line 16. |
| 75 | `f:tests/browser-compat/fixtures/webpack/main.mjs` | `u:tests/browser-compat/fixtures/webpack/main.mjs` | 1 | right | Line 4, as 73. |
| 76 | `f:tests/browser-compat/launch.cjs` | `u:tests/browser-compat/launch.cjs` | 1 | right | Line 66, `require(candidates[i])`, is non-literal. Line 87, `require('/tmp/pwpkg/node_modules/playwright-core')`, names an absolute path outside the repository, where lines 76 to 83 install `playwright-core` at run time: not found. |
| 77 | `g:inputs.global` | `f:package.json` | 4 | right | The default global input. |
| 78 | `g:inputs.global` | `f:tests/browser-compat/fixtures/native/vite.config.mjs` | 4 | right | It matches the default global input `**/{vite,vitest}.config.*`. A Vite build config of a browser-compat fixture; no Vitest run reads it (Precision costs, item 3). |
| 79 | `g:inputs.global` | `f:tests/browser-compat/fixtures/vite-legacy/vite.config.mjs` | 4 | right | As 78. It imports `@vitejs/plugin-legacy`. |
| 80 | `g:inputs.global` | `f:tests/browser-compat/fixtures/vite-polyfill/vite.config.mjs` | 4 | right | As 78. |
| 81 | `g:inputs.global` | `f:tests/types/vitest.config.mts` | 4 | right | The default global input. The type tests' config, which this suite does not read (item 3). |
| 82 | `g:inputs.global` | `f:vitest.config.mts` | 4 | right | The default global input; the runner config. |
| 83 | `p:npm:benchmarks/node_modules/@types/object-hash` | `p:yarn:@types/object-hash@npm:3.0.6` | 1 | right | `benchmarks` declares `"@types/object-hash": "3.0.6"`, the descriptor whose entry is at `yarn.lock:5278`. A lookup links to the entry its declaration resolves to. |
| 84 | `p:yarn:@babel/plugin-transform-async-to-generator@npm:7.29.7` | `p:yarn:@babel/core@*` | 1 | right | Its entry (`yarn.lock:937`) lists `"@babel/core": ^7.0.0-0` under `peerDependencies` (line 945). A peer is an edge to the name node, which links every copy. |
| 85 | `p:yarn:@babel/plugin-transform-modules-commonjs@npm:7.24.8` | `p:yarn:@babel/helper-simple-access@npm:7.24.7` | 1 | right | Its entry (`yarn.lock:1221`) lists `"@babel/helper-simple-access": "npm:^7.24.7"` (line 1227), which line 570 resolves to 7.24.7. |
| 86 | `p:yarn:@vue/compiler-dom@npm:3.5.33` | `p:yarn:@vue/compiler-core@npm:3.5.33` | 1 | right | Its entry (`yarn.lock:6042`) lists `"@vue/compiler-core": "npm:3.5.33"` (line 6046), the entry at line 6009. |
| 87 | `p:yarn:cli-table@npm:0.3.11` | `p:yarn:colors@npm:1.0.3` | 1 | right | Its entry (`yarn.lock:7734`) lists `colors: "npm:1.0.3"` (line 7738), the entry at line 7822. |
| 88 | `p:yarn:debug@npm:4.4.0` | `p:yarn:ms@npm:2.1.3` | 1 | right | Its entry (`yarn.lock:8045`) lists `ms: "npm:^2.1.3"` (line 8049), which line 11992 resolves to 2.1.3. |
| 89 | `p:yarn:execa@npm:9.3.0` | `p:yarn:cross-spawn@npm:7.0.6` | 1 | right | Its entry (`yarn.lock:9263`) lists `cross-spawn: "npm:^7.0.3"` (line 9268), which line 8004 resolves to 7.0.6. |
| 90 | `p:yarn:oxfmt@npm:0.76.0` | `p:yarn:@oxfmt/binding-linux-x64-musl@npm:0.76.0` | 1 | right | Its entry (`yarn.lock:12416`) lists it at line 12434, and `dependenciesMeta` marks it optional (line 12473). Each platform package is an edge, installed or not. |
| 91 | `p:yarn:sandpack-vue3@npm:3.1.11` | `p:yarn:ansi-to-vue3@npm:0.1.2` | 1 | right | Its entry (`yarn.lock:14074`) lists `ansi-to-vue3: "npm:^0.1.2"` (line 14089), which line 6850 resolves to 0.1.2. The entry does not list `@lezer/common`, which `packageExtensions` adds (Finding 2). |
| 92 | `r:src/array/minBy` | `f:src/array/minBy.ts` | 1 | right | The bare path is not a file; of the extensions probed, only `.ts` exists. The hub records the others and the directory as absent. Imported as `./minBy` by `minBy.spec.ts`. |
| 93 | `r:src/array/takeWhile` | `f:src/array/takeWhile.ts` | 1 | right | As 92; imported by `takeWhile.spec.ts`. |
| 94 | `r:src/array/windowed` | `f:src/array/windowed.ts` | 1 | right | As 92; imported by `windowed.spec.ts`. |
| 95 | `r:src/bigint/sumBy` | `f:src/bigint/sumBy.ts` | 1 | right | As 92; imported by `sumBy.spec.ts`. |
| 96 | `r:src/compat/_internal/toKey` | `f:src/compat/_internal/toKey.ts` | 1 | right | As 92; imported by `toKey.spec.ts`. |
| 97 | `r:src/compat/math/ceil` | `f:src/compat/math/ceil.ts` | 1 | right | As 92; imported by `ceil.spec.ts`. |
| 98 | `r:src/compat/object/transform` | `f:src/compat/object/transform.ts` | 1 | right | As 92; imported by `transform.spec.ts`. |
| 99 | `r:src/compat/util/stubObject` | `f:src/compat/util/stubObject.ts` | 1 | right | As 92; imported by `stubObject.spec.ts` and `src/compat/object/transform.spec.ts`. |
| 100 | `r:src/function/once` | `f:src/function/once.ts` | 1 | right | As 92; imported by `once.spec.ts`. |

## Uncertain causes

33 files are uncertain, with 64 reasons in six classes. Seven files fall in more than one: `.scripts/check-compat-entrypoints-loadable.mjs` (three classes), `.scripts/check-subpath-entrypoints.mjs`, `.scripts/generate-bundle-size.mjs`, `.yarn/sdks/typescript/lib/tsserver.js`, `.yarn/sdks/typescript/lib/tsserverlibrary.js`, `tests/browser-compat/fixtures/node6/run.cjs` and `tests/browser-compat/launch.cjs`. "Tests reaching" counts the tests that reach a file with a reason of the class, with or without their edges to `g:inputs.global`.

| Class | Reasons | Files | Tests reaching | Safe? |
|---|---|---|---|---|
| `<name> is unresolved (not found)` | 12 | 8 | 0 | Safe |
| `<name> is not in yarn.lock` | 2 | 2 | 0 | Safe |
| `a .vue file that is imported is not lexed, so its own imports are unknown` | 15 | 15 | 0 | Safe |
| `a dynamic import with a non-literal specifier is unresolved (non-literal)` | 5 | 5 | 0 | Safe |
| `a require import with a non-literal specifier is unresolved (non-literal)` | 29 | 10 | 0 | Safe |
| `a require-resolve import with a non-literal specifier is unresolved (non-literal)` | 1 | 1 | 0 | Safe |

**No test reaches an uncertain file,** so no class forces a test. All five are safe for one reason: an uncertain file is a seed of every plan, so every test that reaches it runs. Besides the 33 themselves (`benchmarks/performance/run.ts:14` names `run-file.ts` by URL), the lexed files that reach any of them are `.scripts/check-subpath-entrypoints.mjs`, through its root URL (sample 11), and `docs/.vitepress/theme/index.js`, which imports the 15 `.vue` files, and no test reaches either. 18 are scripts and fixtures that Node, a browser or Yarn's editor SDK runs, and 15 are the docs site's components; none is a module a test loads.

**`<name> is unresolved (not found)`: build output and generated files.**
- **What:** `.scripts/check-compat-entrypoints-loadable.mjs:9`, `new URL('../compat/', import.meta.url)`, the shims that `.scripts/postbuild.sh` writes (`.gitignore` lists `/compat`). `tests/browser-compat/fixtures/{native,vite-polyfill,webpack}/main.mjs` (lines 3, 4 and 4) and `fixtures/vite-legacy/main.mjs:8`, which import `../../generated/cases.mjs` or `cases-legacy.mjs`, and `tests/browser-compat/node-check.mjs:10` and `:69`, `./generated/cases.mjs` and the URL of `./generated/node-check-failures.json`, which it writes: `generate-cases.mjs` makes them, and `.gitignore` keeps them out. `tests/browser-compat/fixtures/node6/run.cjs:71-74`, and `tests/browser-compat/launch.cjs:87` (sample 76).
- **Tests:** none.

**`<name> is not in yarn.lock`: `pnpapi`.** `.yarn/sdks/typescript/lib/tsserver.js:41` and `tsserverlibrary.js:41`, `require('pnpapi')`. It is the module the Plug'n'Play runtime itself provides, so no lockfile names it, and the SDK loads it only when `process.versions.pnp` is set (lines 36 to 41). **Tests:** none.

**`a dynamic import with a non-literal specifier is unresolved (non-literal)`.** `.scripts/check-compat-entrypoints-loadable.mjs:19` (``import(new URL(`${name}.mjs`, compatDir).href)``), `.scripts/check-subpath-entrypoints.mjs:29` (sample 15), `benchmarks/performance/run-file.ts:8` and `run.ts:59` (each benchmark file, by its path), and `tests/browser-compat/generate-cases.mjs:57` (`dist/` entry points by URL). **Tests:** none.

**`a require import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** 20 in the four SDK files `.yarn/sdks/typescript/lib/{tsc,typescript}.js` (lines 4, 20, 28, 32) and `{tsserver,tsserverlibrary}.js` (lines 4, 20, 28, 240, 244, 248), as sample 17: line 4 is DECISIONS 41's coarse rule, line 20 a plain non-literal call, and the rest calls through `absRequire`, whose base is `.pnp.cjs`. And 9 more: `.scripts/check-compat-entrypoints-loadable.mjs:28` (``require(`../compat/${name}.js`)``), `.scripts/check-subpath-entrypoints.mjs:46`, `:86` and `:96` (sample 15), `.scripts/generate-bundle-size.mjs:10`, `tests/browser-compat/fixtures/node6/build.mjs:52` (sample 74), `fixtures/node6/run.cjs:39` and `:48`, and `tests/browser-compat/launch.cjs:66` (sample 76).
- **Tests:** none.

**`a require-resolve import with a non-literal specifier is unresolved (non-literal)`.** `.scripts/generate-bundle-size.mjs:49`. **Tests:** none.

**`a .vue file that is imported is not lexed, so its own imports are unknown`.** The 15 components under `docs/.vitepress/components` that `docs/.vitepress/theme/index.js` imports (lines 4 to 17, and line 42 by `import()`), as samples 34 and 35 (DECISIONS 48). The other two `.vue` files there, which no import names, stay plain files. **Tests:** none.

## Known-gap patterns

The five counts of spec §6, from `summary.json`'s `patterns`:

| Pattern | Count | Where it falls |
|---|---|---|
| `unlexedImports`: imports of `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet files | 16 | All in `docs/.vitepress/theme/index.js`: `./index.css` (line 3), 14 `.vue` components (lines 4 to 17) and `import('../components/Sandpack.vue')` (line 42). No test reaches the file. Finding 3 (fixed, DECISIONS 48). |
| `fileLinks`: `file:` dependencies outside the workspace | 0 | Nowhere: `git grep -n '"file:' 24e7a7b -- '*package.json'` finds nothing. |
| `createRequireSites` | 27 | Calls through a `createRequire` result: 12 in the four SDK files (`tsc.js` and `typescript.js` 2 each, `tsserver.js` and `tsserverlibrary.js` 4 each), 7 `require.resolve` calls in `docs/.vitepress/shared.mts` (lines 150 to 163), 3 in `.scripts/check-subpath-entrypoints.mjs`, 2 in `.scripts/generate-bundle-size.mjs`, and 1 each in `.scripts/check-compat-entrypoints-loadable.mjs`, `tests/browser-compat/fixtures/node6/build.mjs` and `tsdown.config.ts`. Since DECISIONS 41 each is a record: `tsdown.config.ts:7` and the seven in `shared.mts` are literal, the other 19 non-literal, and their files uncertain. No test reaches any of the ten files. Finding 4. |
| `globBars`: `import.meta.glob` patterns containing `\|` | 0 | Nowhere: `git grep -n import.meta.glob 24e7a7b` finds nothing. |
| `shadowedWorkspaces` | 0 | The root name `es-toolkit` and the four members (`docs`, `benchmarks`, `type-tests`, `browser-compat-tests`) appear in `yarn.lock` only as `@workspace:` entries (lines 8541, 8200, 7187, 15217 and 7333). Nothing installs any of them from npm. |

**The coarse `createRequire` rule (DECISIONS 41).** `git grep -n -w createRequire 24e7a7b` gives 28 lines: 6 imports, 11 bindings of a call's result, the chained call at `tsdown.config.ts:7`, 6 destructurings `const {createRequire, register} = require('module')` in the SDK files (line 4 of the four under `lib/` and of `bin/tsc` and `bin/tsserver`), and 4 lines of code samples in two `es-toolkit-plugin/skills/*/SKILL.md` files. The rule fires on the four destructurings in lexed files. Each of those files is uncertain anyway, for line 20's `require(absPnpApiPath)`, so the rule makes no file uncertain on its own.

Two more gaps on M1's fix list:
- **`require` as a value** (`const r = require; r('./x')`, `foo(require)`), which gives no record and no uncertainty: **present in one file,** `.yarn/releases/yarn-4.12.0.cjs` (Finding 1). `git grep -n -w require 24e7a7b` over every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` file gives 113 lines, none in a declaration file:
  - 24 are in the Yarn release: lines 4, 140 and 292 are the value uses of Finding 1, and the other 21 are strings, CLI flags, object keys and messages (code inside template literals at lines 552, 560, 614 and 615, the `require` export condition at line 130, six "makes the require call ambiguous" messages at lines 633 to 658);
  - 31 are calls with a literal argument: the SDK files' `require('fs')`, `('module')`, `('path')` and `('url')` (16) and `require('path')` and `require('pnpapi')` in two of them (4), `.scripts/generate-bundle-size.mjs:10`, `tests/browser-compat/fixtures/node6/run.cjs:17`, `:18` and `:71` to `:74`, and `tests/browser-compat/launch.cjs:24`, `:75`, `:87` and `:106`;
  - 12 are calls with a non-literal argument, each a null record (Uncertain causes), and 8 are `require.resolve` calls (`.scripts/generate-bundle-size.mjs:49` and the seven in `docs/.vitepress/shared.mts`);
  - 5 are the bindings `const require = createRequire(…)`;
  - 25 are comments: 20 `oxlint-disable-next-line` lines in 11 `src/compat` specs that name a lint rule (`require-array-sort-compare`, `require-to-throw-message`), 4 in the SDK files and `.scripts/check-compat-entrypoints-loadable.mjs:3`;
  - 8 are strings: code that a test writes to a file or hands to `node -e` (`tests/check-dist.spec.ts:173`, `:221`, `:280`, `:282`, `:283` and `:285`, and `src/server/exec.spec.ts:58`), and a generated line at `tests/browser-compat/fixtures/node6/build.mjs:41`.
- **The JSX automatic runtime:** **no use on this pin.** `git ls-tree -r --name-only 24e7a7b | grep -E '\.(tsx|jsx)$'` finds nothing, neither tsconfig sets `jsx`, `vitest.config.mts` sets no `oxc` or `esbuild` options, and `git grep -n "@jsx" 24e7a7b` finds nothing.

**Files that run but are not lexed.** `.yarn/sdks/typescript/bin/tsc` and `bin/tsserver` have no extension. Editors run them as CommonJS, and each requires as the SDK's `lib/` files do. Trommel lexes by extension, and the check picks files by extension, so neither reads them.
- **Why this is no finding:** they are the `bin` entries of the SDK's `package.json`. Nothing in the tree imports them (the one edge into each is `.scripts/check-subpath-entrypoints.mjs`'s root URL, sample 11), and no test reaches them, so they cannot change a selection.
- **What it means for a fix:** Node's `require` loads an extensionless file that a specifier resolves to. So the fix for file kinds that can import but are not lexed (§8.1, M6 probe 3) must cover such a file too.

## Precision costs for M4

Largest first: ordered by the tests a cost makes run on every plan, then by the tests one edit reruns. No cost here makes a test run on every plan. Items 1 to 3 each rerun all 712 tests on one change, and are listed by how many inputs trigger them.

1. **Peer dependencies take the name node: all 712 tests on a change to any of 311 package nodes.**
   - Every test imports `vitest`. The entries of `vitest` and its dependencies list peers, and each peer is an edge to a name node, which links every copy of its name: 33 name nodes in all (`@types/node`, `esbuild`, `happy-dom`, `tsx`, `vite` and 28 more). `src/array/chunk.spec.ts`, which imports `vitest`, `fast-check` and `./chunk`, reaches 482 package nodes, 311 of them only through a name node. Every test reaches those 311 through `vitest`.
   - So a bump of `esbuild@npm:0.28.0`, which only `benchmarks` declares, reruns all 712: `p:yarn:esbuild@*` links its 5 copies. Under Plug'n'Play each peer resolves to the one copy its parent provides.
   - HANDOFF §11 records the name node's cost. Spec §8.2's lockfile node will make every lockfile change reach every test that reaches a package, which here is every test, so this cost then folds into that one.
2. **Unreached files escalate (DECISIONS 29): all 712 tests on an edit to any of 146 files.**
   - 124 files of the root package that no test reaches and the default `inputs.ignore` (`**/*.md`, `docs/**`, `LICENSE*`) does not exempt. That leaves out `yarn.lock`, which never escalates (DECISIONS 40), and the golden config.
   - 66 of them are under `src/`. 58 are type modules that only `import type` reaches, which `verbatimModuleSyntax` makes the only way to import a type: the 24 of `src/types` (its `index.ts` re-exports types only), 31 in `src/compat/_internal` (4 of them `.d.ts`), `src/compat/types/PropertyPath.ts`, `src/server/colors/types.ts` and `src/_internal/NonPlainObject.ts`. 7 are entry barrels no test imports (`src/{bigint,iterator,map,query-string,server,set}/index.ts` and `src/server/colors/index.ts`), and one is `src/browser.ts`, tsdown's browser entry.
   - The other 58: `.github` (14), `.scripts` (16), `.yarn` (9), and 19 root files such as `tsdown.config.ts`, `.yarnrc.yml`, `.oxlintrc.json` and `NOTICE`.
   - 22 more belong to two workspaces, `tests/browser-compat` (20) and `tests/types` (2). Each workspace holds a default global input (item 3), which every test reaches, so escalating the workspace reaches every test.
   - Some of these escalations are wanted: `tsdown.config.ts`, `.scripts/postbuild.sh`, `src/browser.ts` and `NOTICE` go into the tarball that `tests/check-dist.spec.ts` builds (Finding 6). An edit to a type module changes nothing that runs.
3. **The default global inputs: all 712 tests on an edit to any of 6 files, or a change to any of 111 package nodes.**
   - `g:inputs.global` matches `package.json`, `vitest.config.mts`, `tests/types/vitest.config.mts` and the three `tests/browser-compat/fixtures/*/vite.config.mjs`. Only the first two bear on this suite; the others configure the type tests and three Vite builds.
   - Those four bring 111 package nodes that no test reaches by its own imports: the lookups of `tests/types`' `vitest` and of `tests/browser-compat`'s `vite` and `@vitejs/plugin-legacy`, and `@vitejs/plugin-legacy@npm:7.2.1` with its Babel and core-js dependencies.
   - Every source file's nearest `package.json` is the root's, so a version bump there, which each release makes, reruns all 712 (HANDOFF §11).
   - A golden config cannot narrow these: `rulesOf` (`packages/cli/src/config.ts`) adds the defaults to the config's own.
4. **Uncertain files that no test needs: 0 tests.** The 18 files of Uncertain causes; no test reaches any.
5. **`.scripts/check-subpath-entrypoints.mjs:12`, a URL that names the repository root: 0 tests.** The file depends on all 4,880 files (sample 11) and reaches every uncertain file. It reads only `package.json` and `dist/` there. No test reaches it.
6. **Package `__mocks__` probes: 0 tests today.**
   - Every bare import of a package depends on the root `__mocks__` listing and on its own package directory's. es-toolkit has no `__mocks__` directory (`git ls-tree -r --name-only 24e7a7b | grep __mocks__` finds nothing).
   - Every test imports `vitest`, so a `__mocks__` directory added at the root would rerun all 712.
7. **The coarse `createRequire` rule (DECISIONS 41): 0 files on es-toolkit** (Known-gap patterns).

## Findings

### 1. `require` as a value in Yarn's release file

- **What:** `.yarn/releases/yarn-4.12.0.cjs:4` binds `Ie` to `require` through esbuild's shim, `var Ie=(t=>typeof require<"u"?require:…)(function(t){if(typeof require<"u")return require.apply(this,arguments);…})`. The bundle then loads its modules as `Ie("…")`: 276 calls, 274 of them Node builtins, plus `Ie("supports-color")` inside a `try` (line 400) and `Ie(e[r])`, a computed name (line 141). Two more forms hide `require`: `PB=eval("require")` (line 140), called once with a path, and React's scheduler, which loads `timers` as ``jS[("require"+Math.random()).slice(0,7)].call(jS,"timers")`` (line 292). The lexer gives the file no record and no uncertainty, and the check's TypeScript scan finds no site either.
- **Spec §5's lexer comparison** found `fs` and `path` in this file. They are the text of the `.pnp.cjs` source that Yarn writes, `const fs = require('fs');` and `const path = require('path');` inside a template literal at lines 614 and 615, which TypeScript's scanner misread. Its parser and the lexer agree that they are no imports. The file's real loads are the ones above.
- **Where it bites:** nowhere on this pin. No test reaches the file: Yarn runs it as the package manager (`yarnPath`), and nothing imports it. Of what it loads, only `supports-color` and the two computed loads are not builtins, which get no edge anyway.
- **Why unsafe in general:** runtime loads that the lexer misses without marking the file uncertain (spec §2). The oracle does not track them either, so the check reports nothing, and there is no `accepted.json` entry.
- **The planned fix:** HANDOFF §8, the M1 lexer fix for `require` used as a value. For this file it must make the file uncertain on a bare `require` used as a value, which line 4 has. `eval("require")` at line 140 and the computed `"require"` at line 292 are beyond any lexer; they are covered only because the same file has that bare value use. Making the file uncertain forces no test here.
- **Status:** `open`.

### 2. Yarn gives packages dependencies that `yarn.lock` does not record

- **What:** under Plug'n'Play (Config), two routes let an installed package load a name that its `yarn.lock` entry does not list.
  - **`packageExtensions`** in `.yarnrc.yml` add 9 dependencies to six packages: `caniuse-lite` to `eslint-plugin-compat@*`; `@algolia/client-search`, `algoliasearch` and `search-insights` to `@algolia/autocomplete-core@1.17.7`; `@algolia/client-search` and `algoliasearch` to `@algolia/autocomplete-plugin-algolia-insights@1.17.7`; `@algolia/client-search` to `@docsearch/react@3.8.2`; `@lezer/common` to `sandpack-vue3@3.1.11`; and `@vue/server-renderer` to `vitepress@*`. `yarn.lock` keeps each entry's published dependencies: `sandpack-vue3@npm:3.1.11` (line 14074) lists no `@lezer/common`, `eslint-plugin-compat@npm:7.0.2` (line 9061) no `caniuse-lite`, and `vitepress@npm:1.6.4` (line 15910) no `@vue/server-renderer`. Descriptors that the extensions add, such as `@lezer/common@npm:1.2.3` (line 3506) and `caniuse-lite@npm:^1.0.30001700` (line 7511), appear in entry keys and in no entry's dependencies. So Trommel's entries have no edge for the 9 (sample 91). The other five extensions only mark `eslint` optional, which adds no dependency.
  - **The fallback:** Yarn's default `pnpFallbackMode: dependencies-only` lets a third-party package that requires a name it does not declare load the root workspace's copy. `.yarnrc.yml` keeps the default.
- **Where it bites:** nowhere seen. No test reaches any of the six extended packages, which serve `docs` and the lint toolchain. A use of the fallback lives in a package's own code, which is not in git (spec §8.2).
- **Why unsafe in general:** a missing edge to a lockfile entry that an import goes through (spec §2). A bump of `@lezer/common` would not reach a test that reached only `sandpack-vue3`. The two routes differ:
  - an extension declares the dependency in the package's effective manifest, which Yarn builds from `.yarnrc.yml`. What is missing is the lockfile's record of it: a dependency the lockfile does not record;
  - the fallback is a phantom dependency in spec §8.2's sense: an installed package loads a name its own manifest does not declare.

  No oracle sees either, and there is no `accepted.json` entry.
- **The planned fix:** spec §8.2's coarse lockfile node, the phantom-dependency fix, which covers both: one node per lockfile that every entry depends on, whose hash covers the whole resolved lockfile. The extensions' targets are entries of `yarn.lock`, so a bump of any changes that node. An edit to `packageExtensions` is an edit to `.yarnrc.yml`, which no test reaches, so it escalates the root (Precision costs, item 2).
- **Status:** fixed on 2026-12-07 (DECISIONS 45). A test that reaches `sandpack-vue3` reaches `p:yarn:@lezer/common@*` through `p:yarn:#lockfile`, and so does a test that reaches any other package for whatever the fallback loads. An edit to `.yarnrc.yml` still escalates the root, as before.

### 3. `.vue` and stylesheet imports are not followed (M6, probe 3)

- **What:** Trommel lexes no `.vue` or stylesheet file, so an imported one is a plain target, and its own imports are neither followed nor flagged (HANDOFF §11).
  - `patterns.unlexedImports` counts 16 imports, all in `docs/.vitepress/theme/index.js`, the VitePress theme: `./index.css` (line 3), 14 `.vue` components (lines 4 to 17) and `import('../components/Sandpack.vue')` (line 42).
  - The tree has 18 such files: 17 `.vue` files under `docs/.vitepress/components` and `docs/.vitepress/theme/index.css`.
- **Where:** in the docs site. No test reaches `index.js` or any of the 18 files, and no Vitest config here compiles `.vue` files.
- **Why unsafe in general:** a file kind that can import, whose imports are never followed and never flagged. A runner that compiles `.vue` files loads files that the graph does not link.
- **The planned fix:** §8.1, "File kinds that can import but are not lexed" (M6, probe 3), which names `.vue` and stylesheets. The review recommends making the importer uncertain. Here that adds 1 uncertain file, `docs/.vitepress/theme/index.js`, and forces no test.
- **Now:** the 15 `.vue` files each have an uncertain node of their own, which `index.js` reaches, and `./index.css` is scanned and loads nothing (DECISIONS 48). No test reaches `index.js`, so no test is forced. That is 15 uncertain files, the loaded files rather than the review's 1 importer, since every importer of a `.vue` file reaches its node.
- **Status:** `fixed in d6e55d8 and e152c77` (DECISIONS 48).

### 4. `createRequire` not bound to `require` (M6, probe 7)

- **What:** spec §5 names es-toolkit's Yarn SDK files. `.yarn/sdks/typescript/lib/{tsc,tsserver,tsserverlibrary,typescript}.js:12` bind `absRequire = createRequire(absPnpApiPath)` and call it (lines 28 and 32, or 28, 240, 244 and 248). Before DECISIONS 41 these calls gave no record.
- **Now:** the base is not the file's own, so each call is a non-literal `require` record, and the four files are uncertain. The other `createRequire` files give records too: `tsdown.config.ts:7` (`./package.json`) and the seven `require.resolve` calls of `docs/.vitepress/shared.mts` are literal, and the calls in three `.scripts` files and `tests/browser-compat/fixtures/node6/build.mjs` are non-literal, so those files are uncertain. The check compares the sites of the two files that are not uncertain, `tsdown.config.ts` and `docs/.vitepress/shared.mts`, and finds no disagreement. No test reaches any of these files.
- **Status:** `fixed in fa858af and 90488ea` (DECISIONS 41).

### 5. Self-imports of Yarn Berry's root workspace (Task 10's class A, an oracle bug)

- **What:** Task 10's first update reported 437 findings of check 4 ("no package edge"): 418 in `benchmarks/performance/*.bench.ts` and 19 in `tests/types/*.spec-d.ts`, such as `benchmarks/performance/Queue.bench.ts:1`, `import { Queue as QueueToolkit } from 'es-toolkit'`, and `tests/types/subpath.spec-d.ts:3`, `import { chunk } from 'es-toolkit/array/chunk'`. Both workspaces declare `"es-toolkit": "workspace:^"`, which `yarn.lock` resolves to `es-toolkit@workspace:.` (line 8541).
- **Who was wrong:** the oracle. Trommel landed on `src/index.ts`, `src/compat/index.ts` and `src/array/chunk.ts`, the root's `exports` targets, which is right. TypeScript landed nowhere, because the oracle took the root as a workspace member for pnpm only. No map changed.
- **The fix:** the oracle links the root when any workspace, the root included, declares its name with `workspace:`. The check then compared these imports too: 25,732 resolutions where there were 23,984, and 0 findings.
- **Status:** `fixed in 18559be`.

### 6. A test that builds, packs and installs the package at run time

- **What and where:**
  - `tests/check-dist.spec.ts:119` calls `createPackageTarball()`, which runs `yarn pack` (`tests/utils/createPackageTarball.ts:12`). That runs the `prepack` script, `yarn build`, which is `tsdown && ./.scripts/postbuild.sh`. tsdown reads `tsdown.config.ts`, which takes its entries from `package.json`'s `exports` (line 7), and builds every entry under `src/` with what it imports. `postbuild.sh` writes the root and `compat/` shims and runs `.scripts/check-compat-entrypoints-loadable.mjs` and `.scripts/check-subpath-entrypoints.mjs` (lines 134 and 137).
  - The test then installs the tarball with `npm install` in a temporary fixture (line 78) and loads every entry point with plain `node` (line 92).
  - In the map the test reaches `vitest`, `execa`, `@fixture-kit/core` and `tests/utils/createPackageTarball.ts`, and no file under `src/`.
- **Why not blocking M1:** a spawned tool's reads are none of the import kinds the engine models. Like a fixture read through `fs`, what static analysis cannot see by design does not block M1 (spec §2): each such skip is an unproven would-skip, and M2's records close it.
- **Live today:** this would-skip is live and unproven. No test reaches an uncertain file, so nothing forces this one. An edit to any of the 794 lexed `src/` files that other tests reach selects those tests and leaves `check-dist.spec.ts` a would-skip, though the tarball it checks is built from them.
- **Worth knowing:** DECISIONS 29 catches part of it. `tsdown.config.ts`, `.scripts/postbuild.sh`, `src/browser.ts` and `NOTICE` are reached by no test, so an edit to any of them escalates the root and runs every test (Precision costs, item 2), and `package.json` is a global input. An edit under `src/` that some test reaches does not escalate.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it
