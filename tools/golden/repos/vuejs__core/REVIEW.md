# vuejs/core: review (first pass)

- **Pin:** commit `7de9e41b61b2d890fd4be408068da75cbeb05709`, tree `9476c4bea6f1f7ab22e9cb00a24dfbef35035fd3`. The golden commit `f0025bddf3a633ab2107111ffa48a74a901d067d` (tree `413e47a9138fe26968bbc5e1f57b213e164d02f6`) adds only `trommel.config.json`.
- **Engine:** `trommel-static-6`.
- **The map:** 705 files, 517 lexed, 198 tests, 2,494 nodes, 11,218 edges (11,014 static, 204 declared), 50 uncertain files, 198 tests that reach one.
- **The check:** 471 files, 0 unparsed, 1,724 sites, 9,084 resolutions, 0 disagreements. `accepted.json` is empty.
- **Who:** the builder wrote this first pass on 2026-12-04. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **Corrected on 2026-12-06:** the date in "Who" said 2026-11-24. The first pass was committed on 2026-12-04 (`999dd91`, 00:20 +0530), the same convention the other five reviews' dates follow.
- **Corrected on 2026-12-07:** the lockfile node of DECISIONS 45 moved the engine to `trommel-static-6`. `summary.json` now has 2,483 nodes (1,324 `p:`), 10,320 edges (10,116 static) and a SMAP file of 150,297 bytes; apart from the map's hashes and the sample, nothing else in it moved. 7 of the 100 sampled edges are new, each right by construction: 1 from the lockfile node to a name node, 2 from an entry to the lockfile node, 4 from a name node, now in the map, to an entry of that name. The sample numbers below are those of the `trommel-static-5` summary, at `e0afef9`.
- **Corrected on 2026-12-07:** Finding 2 is fixed (DECISIONS 48): each `.vue`, `.md` or `.html` file that an import loads has an uncertain node of its own, 4 files that no test reaches. Uncertain causes adds them to the first pass's counts. In the sample, `packages/vue/index.js`'s edge to its uncertain node (64) left and `download/template/index.html`'s came in (16), so samples 15 to 64 are now 17 to 64, and the references to them moved with them. The map and engine lines now give `summary.json` at `trommel-static-5`, which also counts DECISIONS 51 to 57 (#42); the rest of this review does not show those yet.
- **Corrected on 2026-12-10:** Finding 1 is fixed (DECISIONS 49): `trommel.config.json` declares the 15 Vitest aliases (Config, Runner aliases), so the three importers of Finding 1 and the 4 sites under 'The 4 sites where the map lacks the alias's file' now reach the alias's file or are uncertain. The summary moved: 440 static edges and 2 `r:` hubs from the aliased imports, 1 uncertain file (the server-renderer proxy) and 2 `not found` reasons; the check reads one file fewer (an uncertain file is not checked), and the config's blob and the golden tree changed. Uncertain causes counts them. In the sample, 11 and 66 left and two alias edges came in (49 and 50), so the rows between moved, and the references to them moved with them.
- **Corrected on 2026-12-11:** DECISIONS 45 to 50 merged together on `fix/handoff8-combined`, onto `main` at `0b64b83` (which has DECISIONS 44), in merge commits `3708c16`, `52ffb52` and `bd5756f`, with `756c64e` for the imports the engine adds below a nested project. The engine is `trommel-static-6`, one bump for all of them, and the header lines above follow this `summary.json`. Against `main`: static edges 8,306 → 11,014, `p:` nodes 754 → 1,327, uncertain files 45 → 50; the tests that reach an uncertain file stay 198. The numbers in the corrections above are each fix's own, on its own branch.
- **How:** every source was read at the pin with `git -C .trommel/golden/vuejs__core show 7de9e41:<path>`. A scratch script rebuilt the map through the CLI (same SHA-256 as `summary.json`), then re-ran the lexer and the resolver on each importer to find the import line behind each edge. For the runner aliases it took every import site that the check's own TypeScript scan finds, applied the aliases as Vite 8.3.8 does, and looked for the alias's file among what the importer reaches in the map. Tests per uncertain class were counted with `forwardReach` on the map, once as it is and once without each test's edge to `g:inputs.global` ("by own imports"). Lockfile edges were read in `pnpm-lock.yaml`.

## Config

**The inclusion rule** (the same for all six): the suites of the root runner config and of each workspace's `test` script, Vitest and Jest only, minus type tests.

**The runner.** Vitest 4.1.11 (root devDependency `vitest: ^4.1.10`, locked at 4.1.11, `pnpm-lock.yaml:356`) on Vite 8.3.8 (the catalog's `^8.3.8`). The root `test` script is `vitest`. `test-unit` is `vitest --project unit*`, `test-coverage` is `vitest run --project unit* --coverage`, and `test-e2e` is `node scripts/build.js vue -f global -d && vitest --project e2e --project e2e-browser`. CI runs `test-unit`, `test-e2e` and `test-dts` (`.github/workflows/test.yml:30`, `:92`, `:128`). No workspace has a `test` script: the twelve `packages/*` have no scripts, and `packages-private/sfc-playground` and `packages-private/vite-debug` have only `dev`, `build` and `serve`. Vitest 4 is not in git, so its defaults are taken from its documentation, as in Task 10.

**Where the projects come from.** `vitest.config.ts` at the root is the only runner config, and there is no `vitest.workspace.*`. Its `test.projects` holds five inline projects, all `extends: true`. With `projects` set, the root runs no tests of its own, and its `test` block sets no `include` or `exclude`, so a project without its own gets Vitest 4's defaults. The three `vite.config.*` files under `packages-private/` configure the playground and a debug app; no Vitest run reads them.

**The projects.** Vitest 4's default include `**/*.{test,spec}.?(c|m)[jt]s?(x)` is written `**/*.{test,spec}.{js,ts,jsx,tsx,cjs,cts,mjs,mts,cjsx,ctsx,mjsx,mtsx}`. Its default exclude, `configDefaults.exclude`, is `**/node_modules/**` and `**/.git/**`.

| Project | `include` | `exclude` | Tests | Reason |
|---|---|---|---|---|
| unit | Vitest default | `**/node_modules/**`, `**/.git/**`, `**/e2e/**`, `**/{vue,vue-compat,runtime-dom}/**`, `packages/server-renderer/__tests__/ssrWatch.spec.ts`, `packages/server-renderer/__tests__/ssrRender.spec.ts` | 151 | The config's exclude is `[...configDefaults.exclude, …]`. By package: `compiler-core` 20, `compiler-dom` 13, `compiler-sfc` 19, `compiler-ssr` 15, `reactivity` 17, `runtime-core` 44, `runtime-test` 1, `server-renderer` 15, `shared` 7. |
| unit-gc | the two `server-renderer` specs | Vitest default | 2 | Copied. The project adds `pool: 'forks'` and `execArgv: ['--expose-gc']`, which do not touch discovery. |
| unit-jsdom | `packages/{vue,vue-compat,runtime-dom}/**/*.{test,spec}.*` | `**/node_modules/**`, `**/.git/**`, `**/e2e/**` | 32 | Copied (`[...configDefaults.exclude, '**/e2e/**']`). `runtime-dom` 16, `vue` 5, `vue-compat` 11, all `.spec.ts`. |
| e2e | `packages/vue/__tests__/e2e/*.spec.ts` | `packages/vue/__tests__/e2e/Transition.spec.ts`, `packages/vue/__tests__/e2e/TransitionGroup.spec.ts` | 11 | Copied. Its own exclude replaces the default, so `node_modules` is not excluded; none is committed there. Puppeteer tests of the global build (Finding 5). |
| e2e-browser | the two Transition specs | Vitest default | 2 | Copied. Browser mode with Playwright (`chromium`), and `define.__BROWSER__: true`. |

That is 151 + 2 + 32 + 11 + 2 = 198, with no file in two projects. Task 10 computed the set three ways (the runner's matching emulated, the oracle's matcher, Trommel's `discoverTests`) and got 198 each, and its final review recounted it. This review matched the five projects' patterns against the tree with the oracle's matcher and got the same 198 files as `map.tests`; every file that Vitest's default include matches is in some project.

**The environment.** No runner config here depends on it. `packages/vue/__tests__/e2e/e2eUtils.ts:11` reads `process.env.CI` for puppeteer's launch arguments, which does not touch discovery.

**`inputs.global: ["scripts/setup-vitest.ts"]`**, from `test.setupFiles: 'scripts/setup-vitest.ts'`, which runs before every test file. The default global input `**/vitest.{workspace,setup}.*` does not match its name. `vitest.config.ts` and `package.json` are default global inputs already. No config sets `globalSetup`.

**`aliases`** (added on 2026-12-10, DECISIONS 49): the 15 entries of `scripts/aliases.js` (Runner aliases), in Vite's order, each `find` to `./packages/<p>/src/index.ts`. Trommel resolves every alias that matches an import on top of the import's own resolution, so this adds edges and removes none. It changes no test's discovery.

**Left out:**
- Type tests: the 20 `*.test-d.ts` and `*.test-d.tsx` files of `packages-private/dts-test` and the `packages-private/dts-built-test` package, which `test-dts-only` checks with `tsc`. No config enables `typecheck`, and the default include does not match `.test-d.`.
- Benchmarks: the 9 `*.bench.ts` files (6 in `packages/reactivity/__benchmarks__`, `packages/runtime-core/__tests__/apiWatch.bench.ts` and 2 in `packages/server-renderer/__tests__`). `bench` runs them with `vitest bench --project=unit`, a benchmark run, not a suite, and the default include does not match them.

## Runner aliases

**The runner config's `resolve.alias`** is `entries` from `scripts/aliases.js`, an object with string keys. Vite 8.3.8 was read in the copy that Trommel's own checkout installs, the version that vuejs/core's lockfile pins:
- `normalizeAlias` turns the object into a list in key order, and nothing sorts it. The alias plugin (`@rollup/plugin-alias` 6.0.1, inlined) takes the first entry whose key equals the specifier or is a prefix of it followed by `/`, and replaces the key with the value (`importee.replace(find, () => replacement)`).
- `scripts/aliases.js` builds the object in this order: `vue`, `vue/compiler-sfc`, `vue/server-renderer`, `@vue/compat`, then `@vue/<dir>` for each directory that `readdirSync(new URL('../packages', import.meta.url))` lists, except `vue`. At the pin `packages/` holds 12 directories and `global.d.ts`, which the `isDirectory()` test drops. So there are 15 aliases, each to `packages/<p>/src/index.ts`. The `nonSrcPackages` list (`sfc-playground`, `template-explorer`, `dts-test`) names directories that now live in `packages-private/`.
- **`vue` comes first and shadows entries 2 and 3.** `vue/compiler-sfc` and `vue/server-renderer` match `vue` + `/`, so Vite rewrites them to `packages/vue/src/index.ts/compiler-sfc` and `…/server-renderer`, which name no file.

**Trommel's side.** Trommel reads no runner config before M2 (HANDOFF §11); since DECISIONS 49 the config's `aliases` mirror these 15 (Config), and each import that one matches also has an edge to its file. It resolves these names through the root `tsconfig.json`'s `paths`, `@vue/compat` → `./packages/vue-compat/src`, `@vue/*` → `./packages/*/src` and `vue` → `./packages/vue/src`, and also through the workspace link to the member's `package.json` (`exports`, or `main` and `module`). It takes the union, so most sites land on `src/index.ts` and on the member's `index.js` as well (Precision costs, item 2).

**The comparison.** The check's TypeScript scan finds 459 import sites in 319 files that an alias matches: 435 imports, 19 re-exports and 5 `require` calls. Each was resolved as Vite would. The file Vite lands on was then looked for among what the importer reaches in the map: by a direct edge, or through `r:` and `c:` hubs only.
- **455 sites:** the map has the alias's file. 429 sites, in 292 files, are in files that some test reaches.
- **The other 4** are in `packages-private/`, in files that no test reaches (below).

| # | Key | Replacement | Sites | Static resolution | Verdict |
|---|---|---|---|---|---|
| 1 | `vue` | `packages/vue/src/index.ts` | 51 in 51 files: 49 `vue`, 1 `vue/server-renderer`, 1 `vue/dist/vue.runtime.esm-browser.prod.js` | 47 `vue` sites through `paths` to `packages/vue/src` (`index.ts`), plus `exports`' `index.js` and `index.mjs`. 2 `vue` sites under tsconfigs with no `paths` land on `index.js` and `index.mjs` only. The two subpaths: `vue/server-renderer` lands on `packages/vue/server-renderer/index.{js,mjs}`; `vue/dist/…` is unresolved, and its file uncertain | same for 47; different for 3 (Finding 1); uncertain for 1 |
| 2 | `vue/compiler-sfc` | `packages/compiler-sfc/src/index.ts` | 0: entry 1 matches first, and no site names it | — | never reached |
| 3 | `vue/server-renderer` | `packages/server-renderer/src/index.ts` | 0: entry 1 matches first (its 1 site is in row 1) | — | never reached |
| 4 | `@vue/compat` | `packages/vue-compat/src/index.ts` | 11 in 11 files, all `vue-compat` tests | `paths` `@vue/compat`: the same file, plus `packages/vue-compat/index.js` | same |
| 5 | `@vue/compiler-core` | `packages/compiler-core/src/index.ts` | 40 in 39 files | `@vue/*`: the same file, plus `index.js` | same |
| 6 | `@vue/compiler-dom` | `packages/compiler-dom/src/index.ts` | 38 in 38 files | the same file, plus `index.js` | same |
| 7 | `@vue/compiler-sfc` | `packages/compiler-sfc/src/index.ts` | 6 in 6 files: 1 import, 3 `require`, 2 re-exports | the same file only: `exports` names only `dist/` files (⊥) | same |
| 8 | `@vue/compiler-ssr` | `packages/compiler-ssr/src/index.ts` | 5 in 5 files | the same file only: `main` is `dist/compiler-ssr.cjs.js` (⊥) | same |
| 9 | `@vue/reactivity` | `packages/reactivity/src/index.ts` | 37 in 34 files | the same file, plus `index.js` | same |
| 10 | `@vue/runtime-core` | `packages/runtime-core/src/index.ts` | 23 in 21 files | the same file, plus `index.js` | same |
| 11 | `@vue/runtime-dom` | `packages/runtime-dom/src/index.ts` | 39 in 30 files | the same file, plus `index.js` | same |
| 12 | `@vue/runtime-test` | `packages/runtime-test/src/index.ts` | 40 in 37 files | the same file, plus `index.js` (sample 59) | same |
| 13 | `@vue/server-renderer` | `packages/server-renderer/src/index.ts` | 7 in 6 files | the same file, plus `index.js` | same |
| 14 | `@vue/shared` | `packages/shared/src/index.ts` | 162 in 160 files | the same file, plus `index.js` | same |
| 15 | `@vue/vue-compat` | `packages/vue-compat/src/index.ts` | 0 | `@vue/*`: the same directory | no site |

**The 4 sites where the map lacks the alias's file:**
- `packages-private/dts-built-test/src/index.ts:1` and `packages-private/vite-debug/main.ts:1` import `vue`. Their nearest tsconfigs, `packages-private/dts-built-test/tsconfig.json` and `packages-private/vite-debug/tsconfig.json`, set no `paths` and extend nothing, so Trommel lands on `packages/vue/index.js` and `packages/vue/index.mjs`, not on `src/index.ts`. Finding 1.
- `packages-private/sfc-playground/src/vue-server-renderer-dev-proxy.ts:2` re-exports `vue/server-renderer`. Under Vitest the alias names `packages/vue/src/index.ts/server-renderer`, no file, so a test that loaded it would fail. Trommel lands on `packages/vue/server-renderer/index.js` and `index.mjs` through `exports["./server-renderer"]`. Finding 1.
- `packages-private/sfc-playground/src/vue-dev-proxy-prod.ts:2` re-exports `vue/dist/vue.runtime.esm-browser.prod.js`. The alias names no file, and Trommel's resolution is `unresolved (not found)` (`dist/` is not in git), so the file is uncertain, which is what §10 asks for when the static resolution cannot match the alias.
- No test reaches any of the four files. The playground and the debug app run under their own Vite configs, which have no aliases, and `dts-built-test` is checked by `tsc`.

**Names under `@vue/` that no alias matches.** `@vue/consolidate` (`packages/compiler-sfc/src/compileTemplate.ts:25`) and `@vue/consolidate/package.json` (`rollup.config.js:35`, `scripts/dev.js:91`) name an installed package (`pnpm-lock.yaml:1848`), no workspace. Vite and Trommel both take the package. The root `paths` entry `@vue/*` would map them to `packages/consolidate/src` and `packages/consolidate/package.json/src`, which do not exist, so the resolver falls through to the package. No site imports a subpath of a workspace package (`@vue/<pkg>/<sub>`), where `paths` and the aliases would disagree.

**Nothing else maps a specifier.**
- `vitest.config.ts` has one `resolve` key, `alias`, and no plugin, `test.alias`, `test.deps` or `server.deps`. Its `test` block sets `globals`, `pool`, `setupFiles`, `sequence`, `coverage` and `projects`.
- `git grep -n -E "alias|moduleNameMapper|conditions|mainFields|dedupe|resolve:" 7de9e41 -- '*.config.*'` finds `vitest.config.ts:3`, `:22` and `:23`, and `rollup.config.js:14`, `:15` and `:328`, where the build hands the same `entries` to `@rollup/plugin-alias`. The build is no test run.
- The nested Vite configs (`packages-private/sfc-playground/vite.config.ts`, `packages-private/vite-debug/vite.config.ts`, `packages-private/sfc-playground/src/download/template/vite.config.js`) have no aliases: each sets `@vitejs/plugin-vue`, and the playground's adds a `define` and a copy plugin.
- There is no Jest config, so no `moduleNameMapper`. `git grep -n '"imports"' 7de9e41 -- '*package.json'` finds nothing.

**`define` changes no module that loads.**
- `vitest.config.ts` defines 14 constants (`__DEV__`, `__TEST__`, `__VERSION__`, `__BROWSER__`, `__GLOBAL__`, `__ESM_BUNDLER__`, `__ESM_BROWSER__`, `__CJS__`, `__SSR__`, three `__FEATURE_*__` and `__COMPAT__`), and e2e-browser sets `__BROWSER__: true`. Vite replaces the identifiers; a static import loads whatever branch it sits beside.
- The one load a constant guards is `packages/server-renderer/src/renderToStream.ts:119`, `__CJS__ ? new (require('node:stream').Readable)(…)`, a builtin.
- `git grep -n "import(" 7de9e41 -- 'packages/*/src/**'` finds 4 type positions (`compiler-sfc/src/parse.ts:55`, `:56`; `compiler-sfc/src/style/preprocessors.ts:26`, `:36`) and 3 comments, and no runtime dynamic import. The `require` calls are listed under Known-gap patterns.

**`vi.mock`.** One site: `packages/compiler-sfc/__tests__/compileScript.spec.ts:18`, `vi.mock('../src/warn', …)`, a relative path that no alias touches. Trommel records it as a mock site. JSX, which adds imports on hono and excalidraw, adds none here: no test is a `.tsx` or `.jsx` file (Known-gap patterns).

## Governing tsconfig

Trommel reads only the nearest `tsconfig.json` (HANDOFF §11). Of the 517 lexed files:
- **483 are governed by the root `tsconfig.json`:** the 467 lexed files under `packages/`, all 198 tests among them, and 16 at the root and in `scripts/` (`eslint.config.js`, `rollup.config.js`, `rollup.dts.config.js`, `vitest.config.ts` and the 12 lexed files of `scripts/`).
- **31 by `packages-private/tsconfig.json`:** `dts-test`, `sfc-playground` and `template-explorer`. It extends `../tsconfig.json`, so it carries the root's `paths`, and sets only `isolatedDeclarations: false` and `include: ["."]`. `dts-test`'s own config is `tsconfig.test.json`, which is never a file's nearest `tsconfig.json`.
- **2 by `packages-private/vite-debug/tsconfig.json` and 1 by `packages-private/dts-built-test/tsconfig.json`.** Neither extends the root, and neither sets `paths` (Finding 1).

**No solution config.** No tsconfig has `references` or `files`: `git grep -n -E '"(references|baseUrl|rootDirs|customConditions|moduleSuffixes|paths|files)"' 7de9e41 -- '*.json'` finds the root's `paths` (`tsconfig.json:23`) and the twelve `files` lists of the packages' `package.json` files (what npm publishes), nothing else. `tsconfig.build.json` extends the root and adds no `paths`; it is no file's nearest `tsconfig.json`.

**`include` leaves 41 of the 483 root-governed lexed files out, and no test.**
- The root's `include` is `packages/global.d.ts`, `packages/*/src`, `packages/*/__tests__`, `packages/vue/jsx-runtime`, `packages/runtime-dom/types/jsx.d.ts`, `scripts/*` and `rollup.*.js`, and `allowJs` is false, so no `.js` or `.mjs` file is in.
- Left out: the ten `packages/<pkg>/index.js` entry files and `packages/vue/index.mjs`, `packages/vue/compiler-sfc/*` (5), `packages/vue/jsx-runtime/*` (2), `packages/vue/server-renderer/*` (2), the 6 benchmarks in `packages/reactivity/__benchmarks__`, 11 `scripts/*.js` and the four root files above.
- No other config includes them, and every config that extends the root has the same `paths`. So reading only the nearest file changes no resolution here. Node runs these files and reads no `paths`; for them the `paths` targets are extra edges, never fewer.

**What the configs set that bears on loading:** `moduleResolution: bundler`, `resolveJsonModule` and `jsx: preserve` with no `jsxImportSource`. No test has JSX.

## Sampled edges

The summary's 100 edges, in its order. Provenance 1 is static and 4 is declared. A ⊥ target is a path or name that does not exist, recorded so that its appearing changes the importer. The sample covers 11 strata (from-kind > to-kind), 6 to 10 edges each; `g:inputs.global` has only 6 edges, and all are in it.

**Verdict: 100 right, 0 wrong.** Two (27 and 34) come from `import()` in a type position, which the lexer records as a dynamic import by design (DECISIONS 14).

| # | From | To | Prov. | Verdict | Reason |
|---|---|---|---|---|---|
| 1 | `c:packages-private/sfc-playground/src/download` | `f:tsconfig.json` | 1 | right | No `tsconfig.json` in `download/`, `src/` or `sfc-playground/` (recorded). The nearest is `packages-private/tsconfig.json`, which extends `../tsconfig.json`, so the hub holds both, and `packages-private/sfc-playground/package.json`. |
| 2 | `c:packages/compiler-core/src/compat` | `f:tsconfig.json` | 1 | right | Four absent levels (`compat/`, `src/`, `compiler-core/`, `packages/`), recorded, then the root's. The hub also holds `packages/compiler-core/package.json`. |
| 3 | `c:packages/compiler-dom/src` | `f:tsconfig.json` | 1 | right | Three absent levels, recorded, then the root's. |
| 4 | `c:packages/runtime-core/__tests__/helpers` | `f:tsconfig.json` | 1 | right | Four absent levels, then the root's. |
| 5 | `c:packages/runtime-test/src` | `f:tsconfig.json` | 1 | right | As 3. |
| 6 | `c:packages/server-renderer` | `f:tsconfig.json` | 1 | right | `packages/server-renderer/tsconfig.json` and `packages/tsconfig.json` are absent (recorded); the root's is next. |
| 7 | `c:packages/vue-compat/__tests__` | `f:packages/vue-compat/package.json` | 1 | right | `__tests__/package.json` is absent (recorded); the package's is next. |
| 8 | `c:packages/vue/compiler-sfc` | `f:packages/vue/compiler-sfc/package.json` | 1 | right | The directory's own `package.json` (`main: index.js`, `module: index.mjs`, no `type`), which makes its `.js` files CommonJS for Node. |
| 9 | `c:packages/vue/jsx-runtime` | `f:tsconfig.json` | 1 | right | No tsconfig in `jsx-runtime/`, `vue/` or `packages/` (recorded); the root's. The hub also holds `jsx-runtime/package.json`. |
| 10 | `c:packages/vue/src` | `f:tsconfig.json` | 1 | right | Three absent levels, then the root's. |
| 11 | `f:packages-private/dts-test/extractProps.test-d.ts` | `u:packages-private/dts-test/extractProps.test-d.ts` | 1 | right | Line 2 imports `./utils`, whose one file is `utils.d.ts`, a declaration file: "not found", so the file is uncertain. `tsc` checks it; no Vitest suite runs it. |
| 12 | `f:packages-private/dts-test/reactivity.test-d.ts` | `f:packages/vue/dist/vue.cjs.js` | 1 | right | Line 1 imports `vue`. Besides `paths` (`packages-private/tsconfig.json` inherits the root's), the resolver follows the workspace name to `packages/vue/package.json`. Its `exports["."]` names `./index.mjs` and `./dist/vue.runtime.esm-bundler.js` for `import`, and `./dist/vue.cjs.prod.js`, `./dist/vue.cjs.js` and `./index.js` for `require`. The resolver takes every condition but `types`. The three `dist/` files are absent (⊥). |
| 13 | `f:packages-private/dts-test/ref.test-d.ts` | `g:workspaces` | 1 | right | Line 1 imports `vue`. A bare name is looked up in the workspace map, so the map's set of names is evidence. |
| 14 | `f:packages-private/dts-test/tsx.test-d.tsx` | `u:packages-private/dts-test/tsx.test-d.tsx` | 1 | right | Line 10 imports `./utils`, as 11. |
| 15 | `f:packages-private/sfc-playground/src/download/template/index.html` | `u:packages-private/sfc-playground/src/download/template/index.html` | 1 | right | `packages-private/sfc-playground/src/download/download.ts:3` imports `./template/index.html?raw`. Trommel does not lex an `.html` file, so its own imports are unknown, and it has an uncertain node of its own (DECISIONS 48). With `?raw` Vite loads it as a string, so this is a precision cost, not a gap. |
| 16 | `f:packages-private/template-explorer/src/index.ts` | `f:packages/compiler-dom/dist/compiler-dom.cjs.js` | 1 | right | Line 2 imports `@vue/compiler-dom`. As 12, with `packages/compiler-dom`'s `exports["."]`, whose `node.development` is `./dist/compiler-dom.cjs.js` (⊥). Through `paths` the import also lands on `packages/compiler-dom/src/index.ts`. |
| 17 | `f:packages/compiler-core/__tests__/scopeId.spec.ts` | `c:packages/compiler-core/__tests__` | 1 | right | Its own directory's config hub. Every lexed file links it. |
| 18 | `f:packages/compiler-core/__tests__/testUtils.ts` | `c:packages/compiler-core/__tests__` | 1 | right | Its own config hub. Line 11's bare `@vue/shared` reads the same hub for `paths`. |
| 19 | `f:packages/compiler-core/src/codegen.ts` | `p:npm:packages/compiler-core/node_modules/source-map-js` | 1 | right | Line 31. `packages/compiler-core` declares `source-map-js: catalog:`, locked at 1.2.3 (`pnpm-lock.yaml:438`), so the lookup is its own install location. |
| 20 | `f:packages/compiler-core/src/tokenizer.ts` | `d:__mocks__` | 1 | right | Line 34 imports `entities/decode`, a package. The resolver records the root `__mocks__` listing (absent, ⊥), where Jest finds a manual mock of a package without a `mock` call. |
| 21 | `f:packages/compiler-dom/index.js` | `u:packages/compiler-dom/index.js` | 1 | right | Lines 4 and 6, `require('./dist/compiler-dom.cjs.prod.js')` and `require('./dist/compiler-dom.cjs.js')`, chosen by `NODE_ENV`. `dist/` is build output, not in git. |
| 22 | `f:packages/compiler-dom/src/parserOptions.ts` | `c:packages/compiler-dom/src` | 1 | right | Its own config hub. Lines 1 and 2 import workspace names and read the same hub for `paths`. |
| 23 | `f:packages/compiler-sfc/__tests__/compileScript/definePropsDestructure.spec.ts` | `f:packages/compiler-core/dist/compiler-core.esm-bundler.js` | 1 | right | Line 1 imports `@vue/compiler-core`. As 12: `exports["."]` names `./dist/compiler-core.esm-bundler.js` for `module` and `import` (⊥). Through `paths` the import lands on `packages/compiler-core/src/index.ts`, the alias's file. |
| 24 | `f:packages/compiler-sfc/__tests__/compileStyle.spec.ts` | `r:packages/compiler-sfc/src/compileStyle` | 1 | right | Line 1, `from '../src/compileStyle'`; the hub lands on `compileStyle.ts`. |
| 25 | `f:packages/compiler-sfc/__tests__/parse.spec.ts` | `g:workspaces` | 1 | right | Lines 2 and 8 import `@vue/compiler-core` and `source-map-js`, as 13. |
| 26 | `f:packages/compiler-sfc/src/cache.ts` | `p:npm:packages/compiler-sfc/node_modules/lru-cache` | 1 | right | Line 1. `packages/compiler-sfc` declares `lru-cache: 10.1.0` (`pnpm-lock.yaml:494`). |
| 27 | `f:packages/compiler-sfc/src/parse.ts` | `d:__mocks__/@babel` | 1 | right | Lines 55 and 56, `scriptAst?: import('@babel/types').Statement[]`, are types in an interface. The lexer records `import('…')` in a type position as a dynamic import (DECISIONS 14, HANDOFF §11), so the scoped package's mock listing `__mocks__/@babel` (absent) is recorded. A precision cost (item 7). |
| 28 | `f:packages/compiler-sfc/src/parse.ts` | `f:packages/shared/dist/shared.esm-bundler.js` | 1 | right | Line 21 imports `@vue/shared`. As 23, with `packages/shared`'s `exports` (⊥). |
| 29 | `f:packages/compiler-sfc/src/script/context.ts` | `f:packages/shared/dist/shared.cjs.prod.js` | 1 | right | Line 3 imports `@vue/shared`; `node.production` names `./dist/shared.cjs.prod.js` (⊥). |
| 30 | `f:packages/compiler-sfc/src/script/defineOptions.ts` | `r:packages/compiler-sfc/src/script/defineSlots` | 1 | right | Line 8, `from './defineSlots'`. |
| 31 | `f:packages/compiler-sfc/src/script/definePropsDestructure.ts` | `p:npm:packages/compiler-sfc/node_modules/estree-walker` | 1 | right | Line 12. Declared `catalog:`, locked at 2.0.2 (`pnpm-lock.yaml:472`). |
| 32 | `f:packages/compiler-sfc/src/script/normalScript.ts` | `d:packages/compiler-sfc/__mocks__` | 1 | right | Line 3 imports `magic-string`. The importer's nearest `package.json` is `packages/compiler-sfc`'s, so that directory's `__mocks__` is recorded with the root's. Both are absent. |
| 33 | `f:packages/compiler-sfc/src/script/normalScript.ts` | `p:npm:packages/compiler-sfc/node_modules/magic-string` | 1 | right | Line 3. Declared `catalog:`, locked at 0.30.21 (`pnpm-lock.yaml:475`). |
| 34 | `f:packages/compiler-sfc/src/style/preprocessors.ts` | `p:npm:packages/compiler-sfc/node_modules/sass` | 1 | right | Line 26, `const nodeSass: typeof import('sass') = load('sass')`. The record comes from the type annotation, read as a dynamic import (as 27). The file does load `sass` on that line, through `load`, which defaults to `require` (line 25; Finding 3). Declared `^1.108.2`, locked at 1.108.2 (`pnpm-lock.yaml:512`). |
| 35 | `f:packages/compiler-ssr/__tests__/ssrVFor.spec.ts` | `c:packages/compiler-ssr/__tests__` | 1 | right | Its own config hub. |
| 36 | `f:packages/compiler-ssr/src/transforms/ssrTransformTeleport.ts` | `g:workspaces` | 1 | right | Line 1 imports `@vue/compiler-dom`, as 13. |
| 37 | `f:packages/compiler-ssr/src/transforms/ssrTransformTransitionGroup.ts` | `c:packages/compiler-ssr/src/transforms` | 1 | right | Its own config hub. |
| 38 | `f:packages/reactivity/__benchmarks__/computed.bench.ts` | `d:packages/reactivity/__mocks__` | 1 | right | Line 1 imports `vitest`, as 32 with `packages/reactivity`. |
| 39 | `f:packages/reactivity/__benchmarks__/computed.bench.ts` | `u:packages/reactivity/__benchmarks__/computed.bench.ts` | 1 | right | Line 3 imports `../dist/reactivity.esm-browser.prod`, which `prebench` builds. A benchmark, not a test (Config). |
| 40 | `f:packages/reactivity/__benchmarks__/reactiveArray.bench.ts` | `u:packages/reactivity/__benchmarks__/reactiveArray.bench.ts` | 1 | right | Line 2, as 39. |
| 41 | `f:packages/reactivity/__benchmarks__/ref.bench.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`, as 20. |
| 42 | `f:packages/reactivity/index.js` | `u:packages/reactivity/index.js` | 1 | right | Lines 4 and 6, as 21. |
| 43 | `f:packages/reactivity/src/watch.ts` | `c:packages/reactivity/src` | 1 | right | Its own config hub. Line 1's `@vue/shared` reads it for `paths`. |
| 44 | `f:packages/runtime-core/__tests__/apiCreateApp.spec.ts` | `g:workspaces` | 1 | right | Line 1 imports `@vue/runtime-test`, as 13. |
| 45 | `f:packages/runtime-core/__tests__/apiWatch.bench.ts` | `p:pnpm:vitest@*` | 1 | right | Line 2 imports `vitest`. `packages/runtime-core` does not declare it (the root does), so the import takes the name node, which links to every copy. There is one, `vitest@4.1.11(…)` (`pnpm-lock.yaml:6049`). A benchmark. |
| 46 | `f:packages/runtime-core/__tests__/helpers/toHandlers.spec.ts` | `c:packages/runtime-core/__tests__/helpers` | 1 | right | Its own config hub. |
| 47 | `f:packages/runtime-core/__tests__/helpers/withMemo.spec.ts` | `c:packages/runtime-core/__tests__/helpers` | 1 | right | Its own config hub. Line 7's bare `vue` reads it for `paths`. |
| 48 | `f:packages/runtime-core/__tests__/scopeId.spec.ts` | `c:packages/runtime-core/__tests__` | 1 | right | Its own config hub. |
| 49 | `f:packages/runtime-core/src/apiComputed.ts` | `f:packages/reactivity/src/index.ts` | 1 | right | Line 1 imports `@vue/reactivity`. Vitest's alias, which `trommel.config.json` now declares (DECISIONS 49), names this file, so the import has a direct edge to it beside the `paths` resolution's hub. |
| 50 | `f:packages/runtime-core/src/compat/instanceChildren.ts` | `f:packages/shared/src/index.ts` | 1 | right | Line 1 imports `@vue/shared`; as 49. |
| 51 | `f:packages/runtime-core/src/componentOptions.ts` | `r:packages/shared/src` | 1 | right | Line 11 imports `@vue/shared`. The root `paths` entry `@vue/*` → `./packages/*/src` maps it to the directory `packages/shared/src`; the hub lands on `index.ts`, the alias's file. |
| 52 | `f:packages/runtime-core/src/componentPublicInstance.ts` | `g:workspaces` | 1 | right | Lines 16 and 29, as 13. |
| 53 | `f:packages/runtime-core/src/components/BaseTransition.ts` | `r:packages/runtime-core/src/hmr` | 1 | right | Line 25, `from '../hmr'`. |
| 54 | `f:packages/runtime-core/src/helpers/withMemo.ts` | `r:packages/shared/src` | 1 | right | Line 1, as 51. |
| 55 | `f:packages/runtime-core/src/hydrationStrategies.ts` | `g:workspaces` | 1 | right | Line 1, as 13. |
| 56 | `f:packages/runtime-core/src/index.ts` | `r:packages/runtime-core/src/helpers/resolveAssets` | 1 | right | Line 143 starts `export { resolveComponent, … } from './helpers/resolveAssets'`, and line 451 is `import { resolveFilter as _resolveFilter } from './helpers/resolveAssets'`. |
| 57 | `f:packages/runtime-dom/__tests__/directives/vOn.spec.ts` | `c:packages/runtime-dom/__tests__/directives` | 1 | right | Its own config hub. |
| 58 | `f:packages/runtime-dom/__tests__/directives/vShow.spec.ts` | `g:inputs.global` | 4 | right | A test of unit-jsdom. Every test depends on the global inputs. |
| 59 | `f:packages/runtime-dom/__tests__/helpers/useCssModule.spec.ts` | `r:packages/runtime-test/index` | 1 | right | Line 1 imports `@vue/runtime-test`. That member has no `exports`: `main` is `index.js` and `module` is `dist/runtime-test.esm-bundler.js` (absent). The resolver probes `main` and Node's fallback `index` in the package directory; this hub is the fallback, and lands on `index.js`. Through `paths` the import also lands on `src/index.ts`. |
| 60 | `f:packages/runtime-test/src/triggerEvent.ts` | `g:workspaces` | 1 | right | Line 1, as 13. |
| 61 | `f:packages/shared/index.js` | `u:packages/shared/index.js` | 1 | right | Lines 4 and 6, as 21. |
| 62 | `f:packages/vue-compat/__tests__/global.spec.ts` | `r:packages/reactivity/src` | 1 | right | Line 2 imports `@vue/reactivity`, as 51. |
| 63 | `f:packages/vue-compat/src/createCompatVue.ts` | `r:packages/vue-compat/src/dev` | 1 | right | Line 3, `from './dev'`. |
| 64 | `f:packages/vue/compiler-sfc/index.browser.js` | `f:packages/compiler-sfc/package.json` | 1 | right | Line 1, `require('@vue/compiler-sfc')`. The resolver reads the member's `package.json` for `exports`, whose targets are all under `dist/` (⊥). The import resolves through `paths` to `packages/compiler-sfc/src/index.ts` only. |
| 65 | `f:packages/vue/compiler-sfc/index.browser.js` | `g:workspaces` | 1 | right | Line 1, as 13. |
| 66 | `f:rollup.config.js` | `d:` | 1 | right | Line 32, `new URL('.', import.meta.url)`, names the repository root. A directory URL depends on the directory's listing and on every file below it (DECISIONS 26). |
| 67 | `f:rollup.config.js` | `f:packages/shared/src/typeUtils.ts` | 1 | right | As 66. |
| 68 | `f:rollup.config.js` | `p:npm:node_modules/@vue/consolidate` | 1 | right | Line 35, `require('@vue/consolidate/package.json')`, through `const require = createRequire(import.meta.url)` at line 31 (DECISIONS 41). The root declares `@vue/consolidate: 1.0.0` (`pnpm-lock.yaml:248`). No alias matches the name. |
| 69 | `f:rollup.config.js` | `u:rollup.config.js` | 1 | right | Line 45, ``require(resolve(`package.json`))``, a non-literal argument. |
| 70 | `f:rollup.dts.config.js` | `d:__mocks__` | 1 | right | Lines 3, 5 and 6 import packages, as 20. |
| 71 | `f:rollup.dts.config.js` | `d:__mocks__/@babel` | 1 | right | Line 3 imports `@babel/parser`, a scoped package: its manual mock would sit in `__mocks__/@babel/` (absent). |
| 72 | `f:scripts/aliases.js` | `f:packages/runtime-core/__tests__/hmr.spec.ts` | 1 | right | Line 13, `readdirSync(new URL('../packages', import.meta.url))`, names `packages/`, so the file depends on all 571 files below it (DECISIONS 26). A precision cost (item 4). |
| 73 | `f:scripts/inline-enums.js` | `d:__mocks__` | 1 | right | Lines 23 and 25, as 20. |
| 74 | `f:scripts/size-report.js` | `d:__mocks__` | 1 | right | Lines 3 and 4, as 20. |
| 75 | `f:scripts/size-report.js` | `p:npm:node_modules/markdown-table` | 1 | right | Line 3. The root declares `markdown-table: ^3.1.0`, locked at 3.1.0 (`pnpm-lock.yaml:287`). |
| 76 | `f:scripts/usage-size.js` | `p:npm:node_modules/picocolors` | 1 | right | Line 10. The root declares `picocolors: ^1.1.1`, locked at 1.1.1 (`pnpm-lock.yaml:296`). |
| 77 | `g:inputs.global` | `f:package.json` | 4 | right | The default global input. |
| 78 | `g:inputs.global` | `f:packages-private/sfc-playground/src/download/template/vite.config.js` | 4 | right | It matches the default global input `**/{vite,vitest}.config.*`. It is the template of a project the playground offers for download; no Vitest run reads it (item 5). |
| 79 | `g:inputs.global` | `f:packages-private/sfc-playground/vite.config.ts` | 4 | right | As 78: the playground's own Vite config. |
| 80 | `g:inputs.global` | `f:packages-private/vite-debug/vite.config.ts` | 4 | right | As 78. |
| 81 | `g:inputs.global` | `f:scripts/setup-vitest.ts` | 4 | right | The golden config's `inputs.global`, from `test.setupFiles`. |
| 82 | `g:inputs.global` | `f:vitest.config.ts` | 4 | right | The default global input; the runner config. |
| 83 | `p:pnpm:@rollup/pluginutils@5.1.0(rollup@4.68.7)` | `p:pnpm:rollup@4.68.7` | 1 | right | Its snapshot (`pnpm-lock.yaml:3993`) lists `rollup: 4.68.7` under `optionalDependencies` (line 3999), where pnpm puts an optional peer it resolved. |
| 84 | `p:pnpm:@typescript-eslint/typescript-estree@8.70.0(supports-color@7.2.0)(typescript@6.0.3)` | `p:pnpm:typescript@6.0.3` | 1 | right | Its snapshot (`pnpm-lock.yaml:4275`) lists `typescript: 6.0.3` (line 4286). |
| 85 | `p:pnpm:@typescript-eslint/visitor-keys@8.70.0` | `p:pnpm:@typescript-eslint/types@8.70.0` | 1 | right | Its snapshot (`pnpm-lock.yaml:4328`) lists `'@typescript-eslint/types': 8.70.0` (line 4330). |
| 86 | `p:pnpm:cacheable@2.5.0` | `p:pnpm:hookified@1.15.1` | 1 | right | Its snapshot (`pnpm-lock.yaml:4609`) lists `hookified: 1.15.1` (line 4613). |
| 87 | `p:pnpm:eslint-plugin-import-x@4.18.1(@typescript-eslint/utils@8.70.0)(eslint@10.15.0)(supports-color@7.2.0)` | `p:pnpm:debug@4.4.3(supports-color@7.2.0)` | 1 | right | Its snapshot (`pnpm-lock.yaml:4881`) gives `debug` exactly that id (line 4886). |
| 88 | `p:pnpm:merge-source-map@1.1.0` | `p:pnpm:source-map@0.6.1` | 1 | right | Its snapshot (`pnpm-lock.yaml:5335`) lists `source-map: 0.6.1` (line 5337). |
| 89 | `p:pnpm:sass@1.108.2` | `p:pnpm:@parcel/watcher@2.4.1` | 1 | right | Its snapshot (`pnpm-lock.yaml:5782`) lists it under `optionalDependencies` (line 5788). Each optional dependency is an edge, installed or not. |
| 90 | `p:pnpm:serve-handler@6.1.7` | `p:pnpm:content-disposition@0.5.2` | 1 | right | Its snapshot (`pnpm-lock.yaml:5796`) lists `content-disposition: 0.5.2` (line 5799). |
| 91 | `p:pnpm:wrap-ansi@9.0.0` | `p:pnpm:string-width@7.2.0` | 1 | right | Its snapshot (`pnpm-lock.yaml:6141`) lists `string-width: 7.2.0` (line 6144). |
| 92 | `r:packages/compiler-core/src/babelUtils` | `f:packages/compiler-core/src/babelUtils.ts` | 1 | right | The bare path is not a file; of the extensions probed, only `.ts` exists. The hub records the others and the directory as absent. Imported by `compiler-core/src/index.ts`, `transforms/transformExpression.ts` and `utils.ts`. |
| 93 | `r:packages/compiler-sfc/src/script/resolveType` | `f:packages/compiler-sfc/src/script/resolveType.ts` | 1 | right | As 92; 6 importers, `compiler-sfc/__tests__/compileScript/resolveType.spec.ts` among them. |
| 94 | `r:packages/compiler-ssr/src/runtimeHelpers` | `f:packages/compiler-ssr/src/runtimeHelpers.ts` | 1 | right | As 92; 10 importers. |
| 95 | `r:packages/compiler-ssr/src/transforms/ssrTransformTransition` | `f:packages/compiler-ssr/src/transforms/ssrTransformTransition.ts` | 1 | right | As 92; imported by `ssrTransformComponent.ts`. |
| 96 | `r:packages/compiler-ssr/src/transforms/ssrTransformTransitionGroup` | `f:packages/compiler-ssr/src/transforms/ssrTransformTransitionGroup.ts` | 1 | right | As 92; imported by `ssrTransformComponent.ts`. |
| 97 | `r:packages/runtime-core/src/apiLifecycle` | `f:packages/runtime-core/src/apiLifecycle.ts` | 1 | right | As 92; 4 importers. |
| 98 | `r:packages/runtime-core/src/devtools` | `f:packages/runtime-core/src/devtools.ts` | 1 | right | As 92; 8 importers. |
| 99 | `r:packages/runtime-core/src/h` | `f:packages/runtime-core/src/h.ts` | 1 | right | As 92; imported by `runtime-core/__tests__/h.spec.ts` and `src/index.ts`. |
| 100 | `r:packages/server-renderer/src/renderToStream` | `f:packages/server-renderer/src/renderToStream.ts` | 1 | right | As 92; imported by `server-renderer/src/index.ts`, `__tests__/render.spec.ts` and `__tests__/ssrTeleport.spec.ts`. |

## Uncertain causes

49 files are uncertain, with 94 reasons in ten classes. One file falls in more than one: `packages-private/dts-test/defineComponent.test-d.tsx`, in the first class and the three lexer classes. "Tests reaching" counts the tests that reach a file with a reason of the class. "Alone" counts the tests whose uncertain files all have reasons of that class only. "By own imports" counts the tests that reach such a file with their edges to `g:inputs.global` removed.

| Class | Reasons | Files | Tests reaching | Alone | By own imports | Safe? |
|---|---|---|---|---|---|---|
| `<name> is unresolved (not found)` | 50 | 39 | 198 | 0 | 186 | Safe |
| `a .html file that is imported is not lexed, so its own imports are unknown` | 1 | 1 | 0 | 0 | 0 | Safe |
| `a .md file that is imported is not lexed, so its own imports are unknown` | 1 | 1 | 0 | 0 | 0 | Safe |
| `a .vue file that is imported is not lexed, so its own imports are unknown` | 2 | 2 | 0 | 0 | 0 | Safe |
| `a dynamic import with a non-literal specifier is unresolved (non-literal)` | 1 | 1 | 0 | 0 | 0 | Safe |
| `a require import with a non-literal specifier is unresolved (non-literal)` | 4 | 3 | 0 | 0 | 0 | Safe |
| `a url import with a non-literal specifier is unresolved (non-literal)` | 2 | 2 | 198 | 0 | 0 | Safe |
| `lexer jsx-syntax` | 13 | 1 | 0 | 0 | 0 | Safe |
| `lexer unbalanced` | 1 | 1 | 0 | 0 | 0 | Safe |
| `lexer unterminated-jsx` | 19 | 1 | 0 | 0 | 0 | Safe |

**All 198 tests reach an uncertain file** and run on every plan.
- Each reaches `scripts/aliases.js` through the global input `vitest.config.ts`, which imports it (line 3). That file is uncertain for line 31, and its directory URL at line 13 makes it reach every file under `packages/`, so every test reaches 18 uncertain files: the 17 under `packages/` (the ten `index.js` entry files, the six benchmarks and `packages/vue/__tests__/e2e/e2eBrowserUtils.ts`) and `scripts/aliases.js` itself. That is the first look's cause (spec §5).
- By their own imports, 186 tests reach an uncertain file, all through the first class: 184 reach both `packages/reactivity/index.js` and `packages/shared/index.js`, and the 2 e2e-browser tests through `e2eBrowserUtils.ts`. The 12 that reach none are `packages/compiler-dom/__tests__/decoderHtmlBrowser.spec.ts`, `packages/shared/__tests__/codeframe.spec.ts`, and 10 of the 11 e2e tests (all but `vModel.spec.ts`).
- All seven classes are safe for one reason: an uncertain file is a seed of every plan, so every test that reaches it runs.

**`<name> is unresolved (not found)`: build output and declaration files.**
- **What:**
  - The ten package entry files `packages/{compiler-core,compiler-dom,reactivity,runtime-core,runtime-dom,runtime-test,server-renderer,shared,vue-compat,vue}/index.js`, 2 reasons each: `require('./dist/<name>.cjs.prod.js')` and `require('./dist/<name>.cjs.js')`, chosen by `NODE_ENV` (sample 21).
  - The six benchmarks in `packages/reactivity/__benchmarks__`, each importing `../dist/reactivity.esm-browser.prod`.
  - `packages/vue/__tests__/e2e/e2eBrowserUtils.ts:6`, `new URL('../../dist/vue.global.js', import.meta.url)`.
  - `packages-private/sfc-playground/src/vue-dev-proxy-prod.ts:2`, `vue/dist/vue.runtime.esm-browser.prod.js`.
  - `packages-private/sfc-playground/src/download/template/main.js:2`, `./App.vue`, which the playground writes into the download.
  - The 19 type tests of `packages-private/dts-test` that import `./utils`, whose only file is `utils.d.ts`.
- **Why:** `dist/` is build output, not in git, and a declaration file is no module that runs.
- **Tests:** every test, through `scripts/aliases.js`. By own imports, 186: `packages/reactivity/index.js` 184, `packages/shared/index.js` 184, `compiler-core` 91, `runtime-core` 90, `compiler-dom` 75, `runtime-dom` 48, `runtime-test` 37, `vue` 23, `vue-compat` 11, `server-renderer` 4, `e2eBrowserUtils.ts` 2. Under Vitest none of the ten `index.js` files loads: the aliases send each name to `src/index.ts` (Precision costs, item 2).

**`a url import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** `scripts/aliases.js:31`, ``statSync(new URL(`../packages/${dir}`, import.meta.url))``, and `scripts/pre-dev-sfc.js:17`, ``new URL(`../packages/${pkg}/dist/${pkg}.cjs.js`, import.meta.url)``.
- **Tests:** all 198 reach `scripts/aliases.js` through `vitest.config.ts`; none through its own imports. No test reaches `pre-dev-sfc.js`.

**`a require import with a non-literal specifier is unresolved (non-literal)`.** `rollup.config.js:45` (sample 69), `scripts/dev.js:63` and `:98`, and `scripts/utils.js:18`, each through a `require` bound to `createRequire(import.meta.url)`. No test reaches these files.

**`a dynamic import with a non-literal specifier is unresolved (non-literal)`.** `scripts/size-report.js:114`, `import(filePath, { with: { type: 'json' } })`. No test reaches it.

**`lexer jsx-syntax`, `lexer unbalanced` and `lexer unterminated-jsx`: JSX elements with type arguments.**
- **What:** 33 diagnostics in `packages-private/dts-test/defineComponent.test-d.tsx`, from `<Comp2<string> msg="1" />` at line 1493 and the same form further on, and an unbalanced bracket reported at line 1425, the `describe(` that encloses them. TSX allows type arguments on a JSX element, and the lexer does not read them (spec §5).
- **Tests:** none. It is a type test, and no test reaches it.

**The three unlexed-file classes (DECISIONS 48).** `packages-private/sfc-playground/src/main.ts:2` and `packages-private/vite-debug/main.ts:2` import `./App.vue`, and `packages-private/sfc-playground/src/download/download.ts:3` and `:7` import `./template/index.html?raw` and `./template/README.md?raw` (sample 15). Trommel lexes none of these kinds, so each target has an uncertain node of its own. With `?raw` Vite loads the file as a string, so the last two are a precision cost. **Tests:** none.

## Known-gap patterns

The five counts of spec §6, from `summary.json`'s `patterns`:

| Pattern | Count | Where it falls |
|---|---|---|
| `unlexedImports`: imports of `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet files | 3 | `./App.vue` at `packages-private/sfc-playground/src/main.ts:2`, `packages-private/vite-debug/main.ts:2` and `packages-private/sfc-playground/src/download/template/main.js:2`. The third has no target and is uncertain already. No test reaches any of the three. Finding 2 (fixed, DECISIONS 48). |
| `fileLinks`: `file:` dependencies outside the workspace | 0 | Nowhere: `git grep -n '"file:' 7de9e41 -- '*package.json'` finds nothing. |
| `createRequireSites` | 8 | `scripts/release.js:24`, `createRequire(import.meta.url)('../package.json')`, and seven calls through a `require` bound to `createRequire(import.meta.url)`: `rollup.config.js:34`, `:35` and `:45`, `scripts/dev.js:63`, `:91` (`require.resolve`) and `:98`, and `scripts/utils.js:18`. Since DECISIONS 41 each is a record; the four non-literal ones make their files uncertain. The coarse rule makes no file uncertain: `git grep -n -w createRequire 7de9e41` finds only the four imports and the four calls. No test reaches any of the four files. Finding 4. |
| `globBars`: `import.meta.glob` patterns containing `\|` | 0 | Nowhere: `git grep -n import.meta.glob 7de9e41` finds nothing. |
| `shadowedWorkspaces` | 0 | The root `package.json` has no name, and `pnpm-lock.yaml` installs none of the 17 workspace names. Its only `@vue/` packages are `@vue/consolidate@1.0.0` and `@vue/repl@4.7.2`, which are no workspace names, and every reference to a member is a `link:`, including the peer in `@vitejs/plugin-vue@6.0.11(vite@8.3.8)(vue@packages+vue)` (line 398). |

Two more gaps on M1's fix list:
- **`require` as a value** (`const r = require; r('./x')`, `foo(require)`), which gives no record and no uncertainty: **present at three sites,** `packages/compiler-sfc/src/style/preprocessors.ts:25`, `:85` and `:118` (Finding 3). `git grep -n -w require 7de9e41` over every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` file gives 198 lines, none in a declaration file:
  - 142 are strings in the inline snapshots of 14 test files under `packages/compiler-ssr/__tests__`;
  - 30 are calls with a literal argument (the ten `index.js` files, `packages/vue/{compiler-sfc,jsx-runtime,server-renderer}`, `renderToStream.ts:119`, `rollup.config.js:34` and `:35`, and `scripts/dev.js:91`), and 4 are the non-literal calls above;
  - 3 are the bindings `const require = createRequire(import.meta.url)` (`rollup.config.js:31`, `scripts/dev.js:15`, `scripts/utils.js:7`);
  - 3 are the value uses of Finding 3, and 1 is `typeof require` (`packages/vue/compiler-sfc/register-ts.js:1`), which loads nothing;
  - 4 name a parameter in a string, `new Function('require', code)` (`hydration.spec.ts:4663` and `:4730`, `ssrTeleport.spec.ts:222`, `ssrCompile.ts:92`), whose generated code calls a fake `require`;
  - 5 are other strings (`eslint.config.js:8`, `codegen.ts:420` and `:461`, `transformExpression.ts:399`, `compileScript.ts:290`) and 6 are comments.
- **The JSX automatic runtime:** **no use on this pin.** No test is a `.tsx` or `.jsx` file: the only five are type tests in `packages-private/dts-test`. The root `tsconfig.json` sets `jsx: preserve` with no `jsxImportSource`, `vitest.config.ts` sets no `oxc` or `esbuild` options, and `git grep -n "@jsx" 7de9e41` finds two changelog lines and a comment in `packages/vue/jsx-runtime/index.d.ts`, no pragma.

## Precision costs for M4

Largest first: ordered by the tests a cost makes run on every plan, then by the tests one edit reruns.

1. **`scripts/aliases.js:31`, a computed URL in a global input: all 198 tests on every plan.**
   - ``statSync(new URL(`../packages/${dir}`, import.meta.url))`` is non-literal, so the file is uncertain, and `vitest.config.ts` imports it.
   - `dir` comes from line 13's directory listing, so the URL can only name a directory of `packages/`, which line 13 already covers. Reading it as the glob `packages/*` would remove the uncertainty.
   - Until this cost goes, no vuejs/core test can skip, and every other cost below is hidden.
2. **The packages' `index.js` entry files: 184 tests on every plan by their own imports.**
   - Each bare import of a workspace name resolves through `paths` to `src/index.ts`, the alias's file, and also through the member's `exports` or `main` to `packages/<pkg>/index.js`, which requires `./dist/…` and is uncertain (Uncertain causes). The union is safe, but under Vitest the alias wins and `index.js` never loads.
   - Reading the runner's aliases (M2) would drop the extra targets for files that Vitest loads.
3. **`packages/vue/__tests__/e2e/e2eBrowserUtils.ts:6`, the URL of the global build: 2 tests on every plan.** The e2e-browser tests. The build is never in git, so this stays uncertain; it is correct, since what they load is the build (Finding 5).
4. **`scripts/aliases.js:13`, a directory URL in a global input: all 198 tests on an edit to any of the 571 files under `packages/`.**
   - `readdirSync(new URL('../packages', import.meta.url))` makes every test depend on every file below `packages/` (DECISIONS 26), through `g:inputs.global` → `vitest.config.ts` → `scripts/aliases.js`.
   - The code reads only the listing and stats each entry (`isDirectory()`); it never reads a file. A dependency on the listing of `packages/` and its directories would do.
5. **The default global inputs and the setup file: all 198 tests on an edit to any of 6 files.**
   - `g:inputs.global` matches `package.json`, `vitest.config.ts`, `scripts/setup-vitest.ts` and the three `vite.config.*` files under `packages-private/`, which no Vitest run reads.
   - Those three bring 109 package nodes (`vite`, `@vitejs/plugin-vue` and their dependencies), 5 of them reached by no test's own imports, so a bump of any reruns all 198.
   - A golden config cannot narrow these: `rulesOf` (`packages/cli/src/config.ts`) adds the defaults to the config's own.
6. **A file depends on its whole nearest `package.json`: all 198 tests on a version bump in any of the 15 under `packages/`.**
   - Item 4 makes every test reach all 15. By own imports alone, a bump in `packages/shared/package.json` would rerun 185 tests and one in `packages/reactivity/package.json` 184.
   - Hashing only the fields that change module semantics would fix it (HANDOFF §11).
7. **`import()` in a type position: 0 tests beyond item 1 today.**
   - 4 records in 2 files: `packages/compiler-sfc/src/parse.ts:55` and `:56` (`import('@babel/types')`), and `packages/compiler-sfc/src/style/preprocessors.ts:26` and `:36` (`typeof import('sass')`, `typeof import('url')`). They are the only lexer records in a file that is not uncertain that the check's TypeScript scan does not find as runtime sites.
   - `parse.ts`'s two add an edge to `@babel/types` that no runtime import makes. `preprocessors.ts:26` is, by chance, the only edge to `sass`, which line 26 does load (Finding 3); `url` is a builtin.
8. **Uncertain files that no test needs: 0 tests beyond item 1.**
   - 26 files: the 19 type tests and 2 playground files under `packages-private/`, `rollup.config.js`, and `scripts/{dev,utils,pre-dev-sfc,size-report}.js`. No test reaches them.
   - The six benchmarks and their `../dist/…` imports reach every test only through item 4's URL.
9. **Package `__mocks__` probes: 0 tests today.**
   - Every bare import of a package depends on the root `__mocks__` listing and on its own package directory's. vuejs/core has no `__mocks__` directory (`git ls-tree -r --name-only 7de9e41 | grep __mocks__` finds nothing).
   - A `__mocks__` directory added at the root would rerun every importer of a package.
10. **The coarse `createRequire` rule (DECISIONS 41): 0 files on vuejs/core.**

## Findings

### 1. Three imports under `packages-private/` resolve to other files than Vitest's alias

- **What:** Vitest's `resolve.alias` sends `vue` to `packages/vue/src/index.ts` for every module a test loads. Three importers resolve otherwise in the map:
  - `packages-private/dts-built-test/src/index.ts:1` and `packages-private/vite-debug/main.ts:1` import `vue`. Their nearest tsconfigs set no `paths` and extend nothing, so Trommel follows the workspace name to `packages/vue/package.json` and lands on `packages/vue/index.js` and `packages/vue/index.mjs` (and the absent `dist/` files). It has no edge to `packages/vue/src/index.ts`, the alias's file.
  - `packages-private/sfc-playground/src/vue-server-renderer-dev-proxy.ts:2` re-exports `vue/server-renderer`. Under Vitest the alias `vue` matches first and rewrites it to `packages/vue/src/index.ts/server-renderer`, which names no file, so a test that loaded it would fail to load it. Trommel lands on `packages/vue/server-renderer/index.js` and `index.mjs` through `exports["./server-renderer"]`.
- **Where it bites:** nowhere on this pin.
  - No test reaches any of the three files, and no Vitest suite loads them. `dts-built-test` is checked by `tsc` (`test-dts-only`), and the debug app and the playground run under their own Vite configs, which have no aliases and resolve as Trommel does.
  - Each also reaches an uncertain file: `packages/vue/index.js`, or for the proxy the `index.js` files of `server-renderer` and the packages it imports. So a test that came to import one would run on every plan while `dist/` is not in git.
- **Why unsafe in general:** for a module that Vitest loads, the alias's file is the one that runs. A graph without an edge to it has a wrong target (spec §2, §10). No oracle sees it: the check resolves without the runner's aliases, and reports nothing, so there is no `accepted.json` entry.
- **The planned fix:** §8.1, "A runner alias that the graph gets wrong": an engine feature with a short design of its own, since Trommel cannot read runner configs until M2.
- **Now:** the config declares the 15 aliases (DECISIONS 49), and the builder adds each match's resolution to the import's own. `dts-built-test/src/index.ts:1` and `vite-debug/main.ts:1` now also reach `packages/vue/src/index.ts`. The proxy's `vue/server-renderer` matches both `vue` and `vue/server-renderer`: the first names `packages/vue/src/index.ts/server-renderer`, no file, so the proxy is uncertain, and the second reaches `packages/server-renderer/src/index.ts`. `vue-dev-proxy-prod.ts` gains a second `not found` reason. The map has 440 more static edges, from the 459 sites the aliases match, and no test newly reaches an uncertain file.
- **Status:** `fixed in 145a0c0` (DECISIONS 49), with the aliases in `trommel.config.json`.

### 2. `.vue` files' own imports are not followed (M6, probe 3)

- **What:** Trommel lexes no `.vue` file, so an imported `.vue` file is a plain target, and its own imports are neither followed nor flagged (HANDOFF §11).
  - `patterns.unlexedImports` counts 3 imports, all `./App.vue`: `packages-private/sfc-playground/src/main.ts:2` (to `src/App.vue`, which imports `./Header.vue`, `@vue/repl`, `@vue/repl/monaco-editor` and `vue`), `packages-private/vite-debug/main.ts:2` (to `vite-debug/App.vue`, which imports `vue`), and `packages-private/sfc-playground/src/download/template/main.js:2`, whose target does not exist.
  - The tree has 11 `.vue` files: 10 under `packages-private/sfc-playground/src` and `packages-private/vite-debug/App.vue`. Each is a file node; the 9 that no lexed file imports are reached in the map only by `rollup.config.js`'s root URL.
- **Where:** in the playground and the debug app. No test reaches any of the three importers or any `.vue` file, and no Vitest suite loads a `.vue` file: `vitest.config.ts` has no Vue plugin.
- **Why unsafe in general:** a file kind that can import, whose imports are never followed and never flagged. A runner that compiles `.vue` files loads files that the graph does not link.
- **The planned fix:** §8.1, "File kinds that can import but are not lexed" (M6, probe 3), which names `.vue`. The review recommends making the importer uncertain. Here that adds 2 uncertain files, `packages-private/sfc-playground/src/main.ts` and `packages-private/vite-debug/main.ts`, and forces no test, since none reaches them. `template/main.js` is uncertain already.
- **Now:** `packages-private/sfc-playground/src/App.vue` and `packages-private/vite-debug/App.vue` each have an uncertain node of their own, which every importer reaches (DECISIONS 48). `template/main.js` stays uncertain for its absent target. No test reaches any of them, so no test is forced. That is 2 uncertain files, the loaded files rather than the review's importers, since every importer of a `.vue` file reaches its node.
- **Status:** `fixed in d6e55d8 and e152c77` (DECISIONS 48).

### 3. `require` as a value in compiler-sfc's style preprocessors

- **What:** `packages/compiler-sfc/src/style/preprocessors.ts:25`, `:85` and `:118` give the parameter `load` the default `require` (`(source, map, options, load = require) =>`), then call `load('sass')` (line 26), `load('url')` (36), `load('less')` (86) and `load('stylus')` (119). The lexer gives no record for a call through `load`, and no uncertainty.
- **Where it bites:** nowhere on this pin.
  - `sass`: line 26's annotation `typeof import('sass')` gives a dynamic record (DECISIONS 14), so the file has an edge to `p:npm:packages/compiler-sfc/node_modules/sass` (sample 34). The 17 tests that reach the file by their own imports reach that node.
  - `url` is a builtin, which gets no edge.
  - `less` and `stylus` are declared by no `package.json` in the repository. `pnpm-lock.yaml` names them only as optional peers of `vite@8.3.8` (`peerDependencies` at lines 3343 and 3346, `peerDependenciesMeta` at 3360 and 3366), with no package entry or snapshot, so nothing installs them, and `load` throws for them unless a caller passes `preprocessCustomRequire`. The tests ask only for `scss` (`compileStyle.spec.ts:477`, `:501` and `:529`, and `cssVars.spec.ts`).
- **Why unsafe in general:** a runtime load that the lexer misses without marking the file uncertain (spec §2). The oracle does not track it either, so the check reports nothing, and there is no `accepted.json` entry. Without line 26's annotation, a bump of `sass` would not select the 17 tests.
- **The planned fix:** HANDOFF §8, the M1 lexer fix for `require` used as a value.
- **Status:** `open`.

### 4. `createRequire` not bound to `require` (M6, probe 7)

- **What:** `scripts/release.js:24`, `createRequire(import.meta.url)('../package.json').version`, which spec §5 names. Before DECISIONS 41 this gave no record.
- **Now:** it is a `require` record of `../package.json`, with an edge to the root `package.json`. The seven calls through a bound `require` in `rollup.config.js`, `scripts/dev.js` and `scripts/utils.js` are records too, and the four non-literal ones make their files uncertain. The check compares the sites of the one file that is not uncertain, `scripts/release.js`, and finds no disagreement. No test reaches any of the four files.
- **Status:** `fixed in fa858af and 90488ea` (DECISIONS 41).

### 5. The e2e suites load a build and HTML pages at run time

- **What and where:**
  - The 11 tests of e2e drive Chromium through puppeteer (`e2eUtils.ts`). Six of them (`commits`, `grid`, `markdown`, `svg`, `todomvc`, `tree`) open `packages/vue/examples/{classic,composition}/<name>.html` as `file://` pages (for example `todomvc.spec.ts:29-30`). `hydrationStrategies.spec.ts:17` opens `packages/vue/__tests__/e2e/hydration-strat-*.html`, and `trusted-types.spec.ts:11` and `:15` serve `packages/vue/` and `trusted-types.html`. Each page loads `../../dist/vue.global.js`, and `memory-leak.spec.ts:9`, `ssr-custom-element.spec.ts:8` and `vModel.spec.ts:9` inject that file with `addScriptTag`.
  - The two `markdown.html` pages also load installed packages from the root `node_modules`: `../../../../node_modules/marked/marked.min.js` and `../../../../node_modules/lodash/lodash.min.js` (lines 1 and 2). The root declares `marked: 13.0.3` and `lodash: ^4.18.1` (`pnpm-lock.yaml:290` and `:281`). So `markdown.spec.ts`, which opens both pages, also reads packages that no import names, and a bump of either selects it through no import. `git grep -n '<script[^>]*src' 7de9e41` over the examples and the e2e pages finds one more such load, lodash in `packages/vue/examples/transition/list.html:1`, a page no test opens.
  - `dist/vue.global.js` is the global build, which `test-e2e` makes first (`node scripts/build.js vue -f global -d`) from the sources under `packages/*/src`, with `rollup.config.js` and `scripts/`.
  - None of these files is reached through an import: `path.resolve(__dirname, …)` and a page's `<script src>` are none of the import kinds the engine models.
  - The 2 tests of e2e-browser differ: `e2eBrowserUtils.ts:6` names the build with `new URL(…, import.meta.url)`, which the map records. The file is absent, so `e2eBrowserUtils.ts` is uncertain and both tests run on every plan (Precision costs, item 3).
- **Why not blocking M1:** a file read through a browser or `fs` at run time is none of the import kinds the engine models. What static analysis cannot see by design does not block M1 (spec §2): each such skip is an unproven would-skip, and M2's records close it.
- **Hidden today:** all 11 reach `scripts/aliases.js`, which is uncertain, through the global input `vitest.config.ts`, so they run on every plan and none of these would-skips is live. By its own imports only `vModel.spec.ts` reaches an uncertain file, through `import { nextTick } from 'vue'` (line 5); the other 10 reach none.
- **Worth knowing:** without the uncertainty, `scripts/aliases.js:13`'s directory URL would still make every test reach every file under `packages/`: the example pages, the e2e pages and the sources of the build. The build's scripts outside `packages/` (`rollup.config.js`, `scripts/build.js`, `scripts/inline-enums.js`) are reached by no test, so DECISIONS 29 makes an edit to one an unmapped input, which escalates the root and runs every test.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it
