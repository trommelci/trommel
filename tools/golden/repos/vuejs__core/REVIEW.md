# vuejs/core: review (final pass)

- **Pin:** commit `7de9e41b61b2d890fd4be408068da75cbeb05709`, tree `9476c4bea6f1f7ab22e9cb00a24dfbef35035fd3`. The golden commit `8074e1b410ea1d3146e5357bd40cc1d5a4676e05` (tree `ad75077456e060a72470096b323ac0546c987390`) adds only `trommel.config.json`.
- **Engine:** `trommel-static-6`.
- **The map:** 705 files, 517 lexed, 198 tests, 2,494 nodes, 11,218 edges (11,014 static, 204 declared), 50 uncertain files, 198 tests that reach one.
- **The check:** 471 files, 0 unparsed, 1,724 sites, 9,084 resolutions, 0 disagreements. `accepted.json` is empty.
- **Who:** the builder wrote this final pass on 2026-12-11. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **How:**
  - This pass replaces the first pass of 2026-12-04 and its dated corrections of 2026-12-06 to 2026-12-11, which git keeps. The pin did not move. The golden config gained `aliases` on 2026-12-10 (DECISIONS 49), which changed the golden commit; every source citation of the first pass still holds at the pin.
  - Every source was read at the pin with `git -C .trommel/golden/vuejs__core show 7de9e41:<path>`, and every claim of absence below names its command, run at the pin. Lockfile edges were read in `pnpm-lock.yaml`.
  - A scratch script rebuilt the map of the golden commit through the CLI's `graph --rev`. Its SHA-256 equals `summary.json`'s `map.jsonSha256`. From that map it counted, for each uncertain class, the tests that reach a file of the class, once on the map and once with the edges of `g:inputs.global` left out ("by own imports").
  - For the runner aliases a second script took every import site that the check's own TypeScript scan (`tools/golden/src/oracle/sites.ts`) finds in the 517 lexed files, applied the aliases as Vite 8.3.8 does, and looked for the alias's file among what the importer reaches in the map: by a direct edge, or through one `r:` or `c:` hub.
  - A third script diffed the summary's sample against the first pass's table. 85 of the 100 edges were in it: their reasons are carried over, renumbered, and checked against the current map (each edge and provenance exists, and each reason that calls a file uncertain matches its `u:` node). The 15 new edges were read in the source and in `pnpm-lock.yaml`.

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

That is 151 + 2 + 32 + 11 + 2 = 198, with no file in two projects. Task 10 computed the set three ways (the runner's matching emulated, the oracle's matcher, Trommel's `discoverTests`) and got 198 each, and its final review recounted it. The first pass matched the five projects' patterns against the tree with the oracle's matcher and got the same 198 files as `map.tests`; every file that Vitest's default include matches is in some project.

**The environment.** No runner config here depends on it. `packages/vue/__tests__/e2e/e2eUtils.ts:11` reads `process.env.CI` for puppeteer's launch arguments, which does not touch discovery.

**`inputs.global: ["scripts/setup-vitest.ts"]`**, from `test.setupFiles: 'scripts/setup-vitest.ts'`, which runs before every test file. The default global input `**/vitest.{workspace,setup}.*` does not match its name. `vitest.config.ts` and `package.json` are default global inputs already. No config sets `globalSetup`.

**`aliases`** (DECISIONS 49): the 15 entries of `scripts/aliases.js` (Runner aliases), in Vite's order, each `find` to `./packages/<p>/src/index.ts`. Trommel resolves every alias that matches an import on top of the import's own resolution, so this adds edges and removes none. It changes no test's discovery.

**Left out:**
- Type tests: the 20 `*.test-d.ts` and `*.test-d.tsx` files of `packages-private/dts-test` and the `packages-private/dts-built-test` package, which `test-dts-only` checks with `tsc`. No config enables `typecheck`, and the default include does not match `.test-d.`.
- Benchmarks: the 9 `*.bench.ts` files (6 in `packages/reactivity/__benchmarks__`, `packages/runtime-core/__tests__/apiWatch.bench.ts` and 2 in `packages/server-renderer/__tests__`). `bench` runs them with `vitest bench --project=unit`, a benchmark run, not a suite, and the default include does not match them.

## Runner aliases

**The runner config's `resolve.alias`** is `entries` from `scripts/aliases.js`, an object with string keys. Vite 8.3.8 was read in the copy that Trommel's own checkout installs, the version that vuejs/core's lockfile pins:
- `normalizeAlias` turns the object into a list in key order, and nothing sorts it. The alias plugin (`@rollup/plugin-alias` 6.0.1, inlined) takes the first entry whose key equals the specifier or is a prefix of it followed by `/`, and replaces the key with the value (`importee.replace(find, () => replacement)`).
- `scripts/aliases.js` builds the object in this order: `vue`, `vue/compiler-sfc`, `vue/server-renderer`, `@vue/compat`, then `@vue/<dir>` for each directory that `readdirSync(new URL('../packages', import.meta.url))` lists, except `vue`. At the pin `packages/` holds 12 directories and `global.d.ts`, which the `isDirectory()` test drops. So there are 15 aliases, each to `packages/<p>/src/index.ts`. The `nonSrcPackages` list (`sfc-playground`, `template-explorer`, `dts-test`) names directories that now live in `packages-private/`.
- **`vue` comes first and shadows entries 2 and 3.** `vue/compiler-sfc` and `vue/server-renderer` match `vue` + `/`, so Vite rewrites them to `packages/vue/src/index.ts/compiler-sfc` and `…/server-renderer`, which name no file.

**Trommel's side.** The golden config declares the 15 aliases (Config, DECISIONS 49), so each import that one matches has an edge to its file, on top of its own resolution. That own resolution goes through the root `tsconfig.json`'s `paths`, `@vue/compat` → `./packages/vue-compat/src`, `@vue/*` → `./packages/*/src` and `vue` → `./packages/vue/src`, and also through the workspace link to the member's `package.json` (`exports`, or `main` and `module`). Since DECISIONS 46 it also has the edge of the lockfile's lookup for the importer's package (sample 20). Trommel takes the union, so most sites land on `src/index.ts` and on the member's `index.js` as well (Precision costs, item 3).

**The comparison.** The check's TypeScript scan finds 459 import sites in 319 of the 517 lexed files that an alias matches: 435 imports, 19 re-exports and 5 `require` calls. Each was resolved as Vite would, and the file Vite lands on was looked for among what the importer reaches in the map.
- **457 sites:** the map has the alias's file. 19 of them are in files that are uncertain for other reasons, and those have the edges too. 429 sites, in 292 files, are in files that some test reaches; 416, in 280 files, by the tests' own imports.
- **The other 2** are in `packages-private/sfc-playground`, where the alias names no file, and both files are uncertain (below).

| # | Key | Replacement | Sites | Static resolution | Verdict |
|---|---|---|---|---|---|
| 1 | `vue` | `packages/vue/src/index.ts` | 51 in 51 files: 49 `vue`, 1 `vue/server-renderer`, 1 `vue/dist/vue.runtime.esm-browser.prod.js` | The 49 `vue` sites reach the alias's file: 47 through `paths` to `packages/vue/src` and the declared alias, 2 under tsconfigs with no `paths` through the declared alias alone; all also land on `exports`' `index.js` and `index.mjs`. The two subpaths: the alias names no file, so both files are uncertain | same for 49; uncertain for 2 (Finding 1) |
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
| 12 | `@vue/runtime-test` | `packages/runtime-test/src/index.ts` | 40 in 37 files | the same file, plus `index.js` | same |
| 13 | `@vue/server-renderer` | `packages/server-renderer/src/index.ts` | 7 in 6 files | the same file, plus `index.js` | same |
| 14 | `@vue/shared` | `packages/shared/src/index.ts` | 162 in 160 files | the same file, plus `index.js` | same |
| 15 | `@vue/vue-compat` | `packages/vue-compat/src/index.ts` | 0 | `@vue/*`: the same directory | no site |

**The three sites of Finding 1:**
- `packages-private/dts-built-test/src/index.ts:1` and `packages-private/vite-debug/main.ts:1` import `vue`. Their nearest tsconfigs set no `paths` and extend nothing, so the workspace link alone lands on `packages/vue/index.js` and `packages/vue/index.mjs`. The declared alias adds `packages/vue/src/index.ts`.
- `packages-private/sfc-playground/src/vue-server-renderer-dev-proxy.ts:2` re-exports `vue/server-renderer`. Under Vitest the alias names `packages/vue/src/index.ts/server-renderer`, no file, so a test that loaded it would fail. Trommel resolves the declared alias too, finds no file, and the proxy is uncertain ("not found"); the import also lands on `packages/vue/server-renderer/index.js` and `index.mjs` through `exports["./server-renderer"]`.
- `packages-private/sfc-playground/src/vue-dev-proxy-prod.ts:2` re-exports `vue/dist/vue.runtime.esm-browser.prod.js`. The alias names no file, and the import's own resolution is `unresolved (not found)` (`dist/` is not in git), so the file is uncertain twice over, which is what §10 asks for when the static resolution cannot match the alias.
- No test reaches any of the four files. The playground and the debug app run under their own Vite configs, which have no aliases, and `dts-built-test` is checked by `tsc`.

**Names under `@vue/` that no alias matches.** `@vue/consolidate` (`packages/compiler-sfc/src/compileTemplate.ts:25`) and `@vue/consolidate/package.json` (`rollup.config.js:35`, `scripts/dev.js:91`) name an installed package (`pnpm-lock.yaml:1848`), no workspace. Vite and Trommel both take the package. The root `paths` entry `@vue/*` would map them to `packages/consolidate/src` and `packages/consolidate/package.json/src`, which do not exist, so the resolver falls through to the package. No site imports a subpath of a workspace package (`@vue/<pkg>/<sub>`), where `paths` and the aliases would disagree.

**Nothing else maps a specifier.**
- `vitest.config.ts` has one `resolve` key, `alias`, and no plugin, `test.alias`, `test.deps` or `server.deps`. Its `test` block sets `globals`, `pool`, `setupFiles`, `sequence`, `coverage` and `projects`.
- `git grep -n -E "alias|moduleNameMapper|conditions|mainFields|dedupe|resolve:" 7de9e41 -- '*.config.*'` finds `vitest.config.ts:3`, `:22` and `:23`, and `rollup.config.js:14`, `:15` and `:328`, where the build hands the same `entries` to `@rollup/plugin-alias`. The build is no test run.
- The nested Vite configs (`packages-private/sfc-playground/vite.config.ts`, `packages-private/vite-debug/vite.config.ts`, `packages-private/sfc-playground/src/download/template/vite.config.js`) have no aliases: each sets `@vitejs/plugin-vue`, and the playground's adds a `define` and a copy plugin.
- There is no Jest config, so no `moduleNameMapper`. `git grep -n '"imports"' 7de9e41 -- '*package.json'` finds nothing.
- No stylesheet load path: the tree holds two stylesheets, `packages-private/template-explorer/style.css` and `packages/compiler-sfc/__tests__/fixture/import.scss` (`git ls-tree -r --name-only 7de9e41 | grep -E '\.(s?css|sass|less|styl)$'`), and `git grep -n -E 'preprocessorOptions|includePaths|loadPaths|additionalData' 7de9e41` finds only the changelog, `compileStyle.spec.ts` and `compiler-sfc/src/style/preprocessors.ts`, where `additionalData` is source text that a caller prepends, no load path.

**`define` changes no module that loads.**
- `vitest.config.ts` defines 14 constants (`__DEV__`, `__TEST__`, `__VERSION__`, `__BROWSER__`, `__GLOBAL__`, `__ESM_BUNDLER__`, `__ESM_BROWSER__`, `__CJS__`, `__SSR__`, three `__FEATURE_*__` and `__COMPAT__`), and e2e-browser sets `__BROWSER__: true`. Vite replaces the identifiers; a static import loads whatever branch it sits beside.
- The one load a constant guards is `packages/server-renderer/src/renderToStream.ts:119`, `__CJS__ ? new (require('node:stream').Readable)(…)`, a builtin.
- `git grep -n "import(" 7de9e41 -- 'packages/*/src/**'` finds 4 type positions (`compiler-sfc/src/parse.ts:55`, `:56`; `compiler-sfc/src/style/preprocessors.ts:26`, `:36`) and 3 comments, and no runtime dynamic import. The `require` calls are listed under Known-gap patterns.

**`vi.mock`.** One site: `packages/compiler-sfc/__tests__/compileScript.spec.ts:18`, `vi.mock('../src/warn', …)`, a relative path that no alias touches. Trommel records it as a mock site.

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

**What the configs set that bears on loading:** `moduleResolution: bundler`, `resolveJsonModule` and `jsx: preserve` with no `jsxImportSource`. No test has JSX; the five `.tsx` type tests do (Uncertain causes).

## Sampled edges

The summary's 100 edges, in its order. Provenance 1 is static and 4 is declared. A ⊥ target is a path or name that does not exist, recorded so that its appearing changes the importer. The sample covers 11 strata (from-kind > to-kind), 6 to 10 edges each; `g:inputs.global` has only 6 edges, and all are in it.

**Verdict: 100 right, 0 wrong.** Two (27 and 32) come from `import()` in a type position, which the lexer records as a dynamic import by design (DECISIONS 14).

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
| 12 | `f:packages-private/dts-test/functionalComponent.test-d.tsx` | `d:packages-private/dts-test/__mocks__` | 1 | right | Lines 1 to 7 import `Text` and `h` from `vue`, and the JSX runtime adds `react/jsx-runtime` (JSX from line 14), both package imports. As 31, with `packages-private/dts-test/package.json`. A type test, which `tsc` checks. |
| 13 | `f:packages-private/dts-test/reactivity.test-d.ts` | `f:packages/vue/dist/vue.cjs.js` | 1 | right | Line 1 imports `vue`. Besides `paths` (`packages-private/tsconfig.json` inherits the root's), the resolver follows the workspace name to `packages/vue/package.json`. Its `exports["."]` names `./index.mjs` and `./dist/vue.runtime.esm-bundler.js` for `import`, and `./dist/vue.cjs.prod.js`, `./dist/vue.cjs.js` and `./index.js` for `require`. The resolver takes every condition but `types`. The three `dist/` files are absent (⊥). |
| 14 | `f:packages-private/dts-test/ref.test-d.ts` | `g:workspaces` | 1 | right | Line 1 imports `vue`. A bare name is looked up in the workspace map, so the map's set of names is evidence. |
| 15 | `f:packages-private/dts-test/tsx.test-d.tsx` | `u:packages-private/dts-test/tsx.test-d.tsx` | 1 | right | Line 10 imports `./utils`, as 11. |
| 16 | `f:packages-private/sfc-playground/src/download/template/index.html` | `u:packages-private/sfc-playground/src/download/template/index.html` | 1 | right | `packages-private/sfc-playground/src/download/download.ts:3` imports `./template/index.html?raw`. Trommel does not lex an `.html` file, so its own imports are unknown, and it has an uncertain node of its own (DECISIONS 48). With `?raw` Vite loads it as a string, so this is a precision cost, not a gap. |
| 17 | `f:packages-private/template-explorer/src/index.ts` | `f:packages/compiler-dom/dist/compiler-dom.cjs.js` | 1 | right | Line 2 imports `@vue/compiler-dom`. As 13, with `packages/compiler-dom`'s `exports["."]`, whose `node.development` is `./dist/compiler-dom.cjs.js` (⊥). Through `paths` the import also lands on `packages/compiler-dom/src/index.ts`. |
| 18 | `f:packages/compiler-core/__tests__/scopeId.spec.ts` | `c:packages/compiler-core/__tests__` | 1 | right | Its own directory's config hub. Every lexed file links it. |
| 19 | `f:packages/compiler-core/__tests__/testUtils.ts` | `c:packages/compiler-core/__tests__` | 1 | right | Its own config hub. Line 11's bare `@vue/shared` reads the same hub for `paths`. |
| 20 | `f:packages/compiler-core/__tests__/transforms/transformElement.spec.ts` | `p:npm:packages/compiler-core/node_modules/@vue/shared` | 1 | right | Line 39 imports `@vue/shared`, a workspace name. Besides the `paths` target, the import has the edge of the lockfile's lookup for the importer's package (DECISIONS 46): `packages/compiler-core/package.json:50` declares `@vue/shared: workspace:*`, locked `link:../shared` (`pnpm-lock.yaml:429-431`), so the lookup is its link. Its hash changes only when a declaration changes. |
| 21 | `f:packages/compiler-core/src/tokenizer.ts` | `d:__mocks__` | 1 | right | Line 34 imports `entities/decode`, a package. The resolver records the root `__mocks__` listing (absent, ⊥), where Jest finds a manual mock of a package without a `mock` call. |
| 22 | `f:packages/compiler-dom/index.js` | `u:packages/compiler-dom/index.js` | 1 | right | Lines 4 and 6, `require('./dist/compiler-dom.cjs.prod.js')` and `require('./dist/compiler-dom.cjs.js')`, chosen by `NODE_ENV`. `dist/` is build output, not in git. |
| 23 | `f:packages/compiler-dom/src/parserOptions.ts` | `c:packages/compiler-dom/src` | 1 | right | Its own config hub. Lines 1 and 2 import workspace names and read the same hub for `paths`. |
| 24 | `f:packages/compiler-sfc/__tests__/compileScript/definePropsDestructure.spec.ts` | `f:packages/compiler-core/dist/compiler-core.esm-bundler.js` | 1 | right | Line 1 imports `@vue/compiler-core`. As 13: `exports["."]` names `./dist/compiler-core.esm-bundler.js` for `module` and `import` (⊥). Through `paths` the import lands on `packages/compiler-core/src/index.ts`, the alias's file. |
| 25 | `f:packages/compiler-sfc/__tests__/compileStyle.spec.ts` | `r:packages/compiler-sfc/src/compileStyle` | 1 | right | Line 1, `from '../src/compileStyle'`; the hub lands on `compileStyle.ts`. |
| 26 | `f:packages/compiler-sfc/__tests__/parse.spec.ts` | `g:workspaces` | 1 | right | Lines 2 and 8 import `@vue/compiler-core` and `source-map-js`, as 14. |
| 27 | `f:packages/compiler-sfc/src/parse.ts` | `d:__mocks__/@babel` | 1 | right | Lines 55 and 56, `scriptAst?: import('@babel/types').Statement[]`, are types in an interface. The lexer records `import('…')` in a type position as a dynamic import (DECISIONS 14, HANDOFF §11), so the scoped package's mock listing `__mocks__/@babel` (absent) is recorded. A precision cost (item 10). |
| 28 | `f:packages/compiler-sfc/src/parse.ts` | `f:packages/shared/dist/shared.esm-bundler.js` | 1 | right | Line 21 imports `@vue/shared`. As 24, with `packages/shared`'s `exports` (⊥). |
| 29 | `f:packages/compiler-sfc/src/script/context.ts` | `f:packages/shared/dist/shared.cjs.prod.js` | 1 | right | Line 3 imports `@vue/shared`; `node.production` names `./dist/shared.cjs.prod.js` (⊥). |
| 30 | `f:packages/compiler-sfc/src/script/defineOptions.ts` | `r:packages/compiler-sfc/src/script/defineSlots` | 1 | right | Line 8, `from './defineSlots'`. |
| 31 | `f:packages/compiler-sfc/src/script/normalScript.ts` | `d:packages/compiler-sfc/__mocks__` | 1 | right | Line 3 imports `magic-string`. The importer's nearest `package.json` is `packages/compiler-sfc`'s, so that directory's `__mocks__` is recorded with the root's. Both are absent. |
| 32 | `f:packages/compiler-sfc/src/style/preprocessors.ts` | `p:npm:packages/compiler-sfc/node_modules/sass` | 1 | right | Line 26, `const nodeSass: typeof import('sass') = load('sass')`. The record comes from the type annotation, read as a dynamic import (as 27). The file does load `sass` on that line, through `load`, which defaults to `require` (line 25; Finding 3). Declared `^1.108.2`, locked at 1.108.2 (`pnpm-lock.yaml:512`). |
| 33 | `f:packages/compiler-ssr/__tests__/ssrVFor.spec.ts` | `c:packages/compiler-ssr/__tests__` | 1 | right | Its own config hub. |
| 34 | `f:packages/compiler-ssr/src/transforms/ssrTransformTeleport.ts` | `g:workspaces` | 1 | right | Line 1 imports `@vue/compiler-dom`, as 14. |
| 35 | `f:packages/compiler-ssr/src/transforms/ssrTransformTransitionGroup.ts` | `c:packages/compiler-ssr/src/transforms` | 1 | right | Its own config hub. |
| 36 | `f:packages/reactivity/__benchmarks__/computed.bench.ts` | `d:packages/reactivity/__mocks__` | 1 | right | Line 1 imports `vitest`, as 31 with `packages/reactivity`. |
| 37 | `f:packages/reactivity/__benchmarks__/computed.bench.ts` | `u:packages/reactivity/__benchmarks__/computed.bench.ts` | 1 | right | Line 3 imports `../dist/reactivity.esm-browser.prod`, which `prebench` builds. A benchmark, not a test (Config). |
| 38 | `f:packages/reactivity/__benchmarks__/reactiveArray.bench.ts` | `u:packages/reactivity/__benchmarks__/reactiveArray.bench.ts` | 1 | right | Line 2, as 37. |
| 39 | `f:packages/reactivity/__benchmarks__/ref.bench.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`, as 21. |
| 40 | `f:packages/reactivity/index.js` | `u:packages/reactivity/index.js` | 1 | right | Lines 4 and 6, as 22. |
| 41 | `f:packages/reactivity/src/watch.ts` | `c:packages/reactivity/src` | 1 | right | Its own config hub. Line 1's `@vue/shared` reads it for `paths`. |
| 42 | `f:packages/runtime-core/__tests__/apiCreateApp.spec.ts` | `g:workspaces` | 1 | right | Line 1 imports `@vue/runtime-test`, as 14. |
| 43 | `f:packages/runtime-core/__tests__/helpers/toHandlers.spec.ts` | `c:packages/runtime-core/__tests__/helpers` | 1 | right | Its own config hub. |
| 44 | `f:packages/runtime-core/__tests__/helpers/withMemo.spec.ts` | `c:packages/runtime-core/__tests__/helpers` | 1 | right | Its own config hub. Line 7's bare `vue` reads it for `paths`. |
| 45 | `f:packages/runtime-core/__tests__/scopeId.spec.ts` | `c:packages/runtime-core/__tests__` | 1 | right | Its own config hub. |
| 46 | `f:packages/runtime-core/src/apiComputed.ts` | `f:packages/reactivity/src/index.ts` | 1 | right | Line 1 imports `@vue/reactivity`. Vitest's alias, which `trommel.config.json` declares (DECISIONS 49), names this file, so the import has a direct edge to it beside the `paths` resolution's hub. |
| 47 | `f:packages/runtime-core/src/compat/instanceChildren.ts` | `f:packages/shared/src/index.ts` | 1 | right | Line 1 imports `@vue/shared`; as 46. |
| 48 | `f:packages/runtime-core/src/componentOptions.ts` | `r:packages/shared/src` | 1 | right | Line 11 imports `@vue/shared`. The root `paths` entry `@vue/*` → `./packages/*/src` maps it to the directory `packages/shared/src`; the hub lands on `index.ts`, the alias's file. |
| 49 | `f:packages/runtime-core/src/componentPublicInstance.ts` | `g:workspaces` | 1 | right | Lines 16 and 29, as 14. |
| 50 | `f:packages/runtime-core/src/components/BaseTransition.ts` | `r:packages/runtime-core/src/hmr` | 1 | right | Line 25, `from '../hmr'`. |
| 51 | `f:packages/runtime-core/src/helpers/withMemo.ts` | `r:packages/shared/src` | 1 | right | Line 1, as 48. |
| 52 | `f:packages/runtime-core/src/hydrationStrategies.ts` | `g:workspaces` | 1 | right | Line 1, as 14. |
| 53 | `f:packages/runtime-core/src/index.ts` | `r:packages/runtime-core/src/helpers/resolveAssets` | 1 | right | Line 143 starts `export { resolveComponent, … } from './helpers/resolveAssets'`, and line 451 is `import { resolveFilter as _resolveFilter } from './helpers/resolveAssets'`. |
| 54 | `f:packages/runtime-core/src/scheduler.ts` | `p:npm:packages/runtime-core/node_modules/@vue/shared` | 1 | right | Line 2 imports `@vue/shared`. As 20, with `packages/runtime-core/package.json:49` (`pnpm-lock.yaml:536-538`). |
| 55 | `f:packages/runtime-dom/__tests__/directives/vOn.spec.ts` | `c:packages/runtime-dom/__tests__/directives` | 1 | right | Its own config hub. |
| 56 | `f:packages/runtime-dom/__tests__/directives/vShow.spec.ts` | `g:inputs.global` | 4 | right | A test of unit-jsdom. Every test depends on the global inputs. |
| 57 | `f:packages/runtime-dom/__tests__/helpers/useCssModule.spec.ts` | `r:packages/runtime-test/index` | 1 | right | Line 1 imports `@vue/runtime-test`. That member has no `exports`: `main` is `index.js` and `module` is `dist/runtime-test.esm-bundler.js` (absent). The resolver probes `main` and Node's fallback `index` in the package directory; this hub is the fallback, and lands on `index.js`. Through `paths` the import also lands on `src/index.ts`. |
| 58 | `f:packages/runtime-test/src/triggerEvent.ts` | `g:workspaces` | 1 | right | Line 1, as 14. |
| 59 | `f:packages/server-renderer/__tests__/ssrTeleport.spec.ts` | `p:npm:packages/server-renderer/node_modules/@vue/runtime-dom` | 1 | right | Line 6 imports `@vue/runtime-dom`. As 20: `packages/server-renderer/package.json:51` declares it, locked `link:../runtime-dom` (`pnpm-lock.yaml:573-575`). |
| 60 | `f:packages/server-renderer/src/helpers/ssrRenderTeleport.ts` | `p:npm:packages/server-renderer/node_modules/@vue/runtime-dom` | 1 | right | Line 1 imports `ssrContextKey` from `@vue/runtime-dom`, as 59. |
| 61 | `f:packages/shared/index.js` | `u:packages/shared/index.js` | 1 | right | Lines 4 and 6, as 22. |
| 62 | `f:packages/vue-compat/__tests__/global.spec.ts` | `p:pnpm:@vue/runtime-core@*` | 1 | right | Line 3 imports `@vue/runtime-core`. As 20, but `packages/vue-compat/package.json` does not declare the name (its dependencies are `@babel/parser`, `entities`, `estree-walker` and `source-map-js`, and its peer is `vue`), so the lookup is the name node. It has no out-edge: the lockfile installs no copy, and every reference to a member is a `link:`. |
| 63 | `f:packages/vue-compat/__tests__/global.spec.ts` | `r:packages/reactivity/src` | 1 | right | Line 2 imports `@vue/reactivity`, as 48. |
| 64 | `f:packages/vue-compat/__tests__/renderFn.spec.ts` | `p:pnpm:@vue/shared@*` | 1 | right | Line 1 imports `@vue/shared`, as 62. |
| 65 | `f:packages/vue-compat/src/createCompatVue.ts` | `r:packages/vue-compat/src/dev` | 1 | right | Line 3, `from './dev'`. |
| 66 | `f:packages/vue/compiler-sfc/index.browser.js` | `f:packages/compiler-sfc/package.json` | 1 | right | Line 1, `require('@vue/compiler-sfc')`. The resolver reads the member's `package.json` for `exports`, whose targets are all under `dist/` (⊥). The import resolves through `paths` to `packages/compiler-sfc/src/index.ts` only. |
| 67 | `f:packages/vue/compiler-sfc/index.browser.js` | `g:workspaces` | 1 | right | Line 1, as 14. |
| 68 | `f:packages/vue/jsx-runtime/index.mjs` | `p:pnpm:vue@*` | 1 | right | Line 1, `import { h, Fragment } from 'vue'`: a self-reference of the `vue` member. As 62: `packages/vue/package.json` does not declare `vue`, so the lookup is the name node, which has no out-edge. |
| 69 | `f:rollup.config.js` | `d:` | 1 | right | Line 32, `new URL('.', import.meta.url)`, names the repository root. A directory URL depends on the directory's listing and on every file below it (DECISIONS 26). |
| 70 | `f:rollup.config.js` | `f:packages/shared/src/typeUtils.ts` | 1 | right | As 69. |
| 71 | `f:rollup.config.js` | `u:rollup.config.js` | 1 | right | Line 45, ``require(resolve(`package.json`))``, a non-literal argument. |
| 72 | `f:rollup.dts.config.js` | `d:__mocks__` | 1 | right | Lines 3, 5 and 6 import packages, as 21. |
| 73 | `f:rollup.dts.config.js` | `d:__mocks__/@babel` | 1 | right | Line 3 imports `@babel/parser`, a scoped package: its manual mock would sit in `__mocks__/@babel/` (absent). |
| 74 | `f:scripts/aliases.js` | `f:packages/runtime-core/__tests__/hmr.spec.ts` | 1 | right | Line 13, `readdirSync(new URL('../packages', import.meta.url))`, names `packages/`, so the file depends on all 571 files below it (DECISIONS 26). A precision cost (item 2). |
| 75 | `f:scripts/size-report.js` | `d:__mocks__` | 1 | right | Lines 3 and 4, as 21. |
| 76 | `f:scripts/size-report.js` | `p:npm:node_modules/markdown-table` | 1 | right | Line 3. The root declares `markdown-table: ^3.1.0`, locked at 3.1.0 (`pnpm-lock.yaml:287`). |
| 77 | `g:inputs.global` | `f:package.json` | 4 | right | The default global input. |
| 78 | `g:inputs.global` | `f:packages-private/sfc-playground/src/download/template/vite.config.js` | 4 | right | It matches the default global input `**/{vite,vitest}.config.*`. It is the template of a project the playground offers for download; no Vitest run reads it (item 7). |
| 79 | `g:inputs.global` | `f:packages-private/sfc-playground/vite.config.ts` | 4 | right | As 78: the playground's own Vite config. |
| 80 | `g:inputs.global` | `f:packages-private/vite-debug/vite.config.ts` | 4 | right | As 78. |
| 81 | `g:inputs.global` | `f:scripts/setup-vitest.ts` | 4 | right | The golden config's `inputs.global`, from `test.setupFiles`. |
| 82 | `g:inputs.global` | `f:vitest.config.ts` | 4 | right | The default global input; the runner config. |
| 83 | `p:pnpm:#lockfile` | `p:pnpm:punycode@*` | 1 | right | The lockfile node links every name node (DECISIONS 45). One copy, `punycode@2.3.1` (`pnpm-lock.yaml:2990`, snapshot `:5607`). |
| 84 | `p:pnpm:@jridgewell/remapping@*` | `p:pnpm:@jridgewell/remapping@2.3.5` | 1 | right | A name node links every entry of its name. One, `'@jridgewell/remapping@2.3.5'` (`pnpm-lock.yaml:973`, snapshot `:3788`). Before DECISIONS 45 a name node existed only where an unresolved reference or a peer pointed at it. |
| 85 | `p:pnpm:@rolldown/pluginutils@*` | `p:pnpm:@rolldown/pluginutils@1.0.1` | 1 | right | As 84. One entry, `'@rolldown/pluginutils@1.0.1'` (`pnpm-lock.yaml:1209`, snapshot `:3944`). |
| 86 | `p:pnpm:cacheable@2.5.0` | `p:pnpm:hookified@1.15.1` | 1 | right | Its snapshot (`pnpm-lock.yaml:4609`) lists `hookified: 1.15.1` (line 4613). |
| 87 | `p:pnpm:deepmerge@4.3.1` | `p:pnpm:#lockfile` | 1 | right | Every entry depends on the lockfile node (DECISIONS 45). The entry is `pnpm-lock.yaml:2139`, snapshot `:4783`, a dependency of `@rollup/plugin-node-resolve@16.0.3(rollup@4.68.7)` (line 3980). |
| 88 | `p:pnpm:range-parser@1.2.0` | `p:pnpm:#lockfile` | 1 | right | As 87. The entry is `pnpm-lock.yaml:3007`, snapshot `:5641`, a dependency of `serve-handler@6.1.7` and `@6.1.8` (lines 5804 and 5814). |
| 89 | `p:pnpm:wrap-ansi@9.0.0` | `p:pnpm:string-width@7.2.0` | 1 | right | Its snapshot (`pnpm-lock.yaml:6141`) lists `string-width: 7.2.0` (line 6144). |
| 90 | `p:pnpm:xmlchars@*` | `p:pnpm:xmlchars@2.2.0` | 1 | right | As 84. One entry, `xmlchars@2.2.0` (`pnpm-lock.yaml:3500`, snapshot `:6151`). |
| 91 | `p:pnpm:yocto-queue@*` | `p:pnpm:yocto-queue@0.1.0` | 1 | right | As 84. One entry, `yocto-queue@0.1.0` (`pnpm-lock.yaml:3520`, snapshot `:6169`). |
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

50 files are uncertain, with 102 reasons in eleven classes. 5 files fall in two or more, all type tests in `packages-private/dts-test`: the five `.tsx` ones, each in the first class and the JSX class, and `defineComponent.test-d.tsx` also in the three lexer classes. "Tests reaching" counts the tests that reach a file with a reason of the class; "By own imports" leaves out the edges of `g:inputs.global`.

| Class (`summary.json` key) | Reasons | Files | Tests reaching | By own imports | Safe? |
|---|---|---|---|---|---|
| `<name> is unresolved (not found)` | 50 | 39 | 198 | 186 | Safe |
| `lexer unterminated-jsx` | 19 | 1 | 0 | 0 | Safe |
| `lexer jsx-syntax` | 13 | 1 | 0 | 0 | Safe |
| `a require import with a non-literal specifier is unresolved (non-literal)` | 7 | 4 | 198 | 17 | Safe |
| `JSX automatic runtime: <name> is not in pnpm-lock.yaml` | 5 | 5 | 0 | 0 | Safe |
| `a .vue file that is imported is not lexed, so its own imports are unknown` | 2 | 2 | 0 | 0 | Safe |
| `a url import with a non-literal specifier is unresolved (non-literal)` | 2 | 2 | 198 | 0 | Safe |
| `lexer unbalanced` | 1 | 1 | 0 | 0 | Safe |
| `a .md file that is imported is not lexed, so its own imports are unknown` | 1 | 1 | 0 | 0 | Safe |
| `a .html file that is imported is not lexed, so its own imports are unknown` | 1 | 1 | 0 | 0 | Safe |
| `a dynamic import with a non-literal specifier is unresolved (non-literal)` | 1 | 1 | 0 | 0 | Safe |

**All 198 tests reach an uncertain file** and run on every plan.
- Each reaches `scripts/aliases.js` through the global input `vitest.config.ts`, which imports it (line 3). That file is uncertain for line 31, and its directory URL at line 13 makes it reach every file under `packages/`, so every test reaches 19 uncertain files: the 18 under `packages/` (the ten `index.js` entry files, the six benchmarks, `packages/vue/__tests__/e2e/e2eBrowserUtils.ts` and `packages/compiler-sfc/src/style/preprocessors.ts`) and `scripts/aliases.js` itself.
- By their own imports, 186 tests reach an uncertain file, all through the first class: 184 reach both `packages/reactivity/index.js` and `packages/shared/index.js`, and the 2 e2e-browser tests reach `e2eBrowserUtils.ts`. The 12 that reach none are `packages/compiler-dom/__tests__/decoderHtmlBrowser.spec.ts`, `packages/shared/__tests__/codeframe.spec.ts`, and 10 of the 11 e2e tests (all but `vModel.spec.ts`).
- 31 of the 50 uncertain files are reached by no test (Precision costs, item 9).
- All eleven classes are safe for one reason: an uncertain file is a seed of every plan, so every test that reaches it runs.

**`<name> is unresolved (not found)`: build output and declaration files.**
- **What:**
  - The ten package entry files `packages/{compiler-core,compiler-dom,reactivity,runtime-core,runtime-dom,runtime-test,server-renderer,shared,vue-compat,vue}/index.js`, 2 reasons each: `require('./dist/<name>.cjs.prod.js')` and `require('./dist/<name>.cjs.js')`, chosen by `NODE_ENV` (sample 22).
  - The six benchmarks in `packages/reactivity/__benchmarks__`, each importing `../dist/reactivity.esm-browser.prod`.
  - `packages/vue/__tests__/e2e/e2eBrowserUtils.ts:6`, `new URL('../../dist/vue.global.js', import.meta.url)`.
  - `packages-private/sfc-playground/src/vue-dev-proxy-prod.ts:2` (2 reasons: the import's own `dist/` target and the alias's) and `vue-server-renderer-dev-proxy.ts:2` (the alias's), the sites of Finding 1.
  - `packages-private/sfc-playground/src/download/template/main.js:2`, `./App.vue`, which the playground writes into the download.
  - The 19 type tests of `packages-private/dts-test` that import `./utils`, whose only file is `utils.d.ts` (sample 11).
- **Why:** `dist/` is build output, not in git, a declaration file is no module that runs, and an alias that names no file fails to load.
- **Tests:** every test, through `scripts/aliases.js`. By own imports, 186: `packages/reactivity/index.js` 184, `packages/shared/index.js` 184, `compiler-core` 91, `runtime-core` 90, `compiler-dom` 75, `runtime-dom` 48, `runtime-test` 37, `vue` 23, `vue-compat` 11, `server-renderer` 4, `e2eBrowserUtils.ts` 2. Under Vitest none of the ten `index.js` files loads: the aliases send each name to `src/index.ts` (Precision costs, item 3).

**`a require import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** `packages/compiler-sfc/src/style/preprocessors.ts:25`, `:85` and `:118`, where `require` is used as a value, the default of the parameter `load` (Finding 3, DECISIONS 52). And `rollup.config.js:45`, `scripts/dev.js:63` and `:98`, and `scripts/utils.js:18`, each through a `require` bound to `createRequire(import.meta.url)` (Finding 4).
- **Tests:** all 198 reach `preprocessors.ts` through item 2's directory URL; 17 by their own imports, the 16 `compiler-sfc` tests that reach it and `packages/compiler-core/__tests__/utils.spec.ts` (Precision costs, item 4). No test reaches the three scripts.

**`a url import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** `scripts/aliases.js:31`, ``statSync(new URL(`../packages/${dir}`, import.meta.url))``, and `scripts/pre-dev-sfc.js:17`, ``new URL(`../packages/${pkg}/dist/${pkg}.cjs.js`, import.meta.url)``.
- **Tests:** all 198 reach `scripts/aliases.js` through `vitest.config.ts`; none through its own imports. No test reaches `pre-dev-sfc.js`.

**`lexer jsx-syntax`, `lexer unterminated-jsx` and `lexer unbalanced`: JSX elements with type arguments.**
- **What:** 33 diagnostics in `packages-private/dts-test/defineComponent.test-d.tsx`, from `<Comp2<string> msg="1" />` at line 1493 and the same form further on, and an unbalanced bracket reported at line 1425, the `describe(` that encloses them. TSX allows type arguments on a JSX element, and the lexer does not read them (spec §5).
- **Tests:** none. It is a type test, and no test reaches it.

**`JSX automatic runtime: <name> is not in pnpm-lock.yaml`.**
- **What:** the five `.tsx` type tests of `packages-private/dts-test` (`componentInstance`, `componentTypeExtensions`, `defineComponent`, `functionalComponent` and `tsx`), one reason each at its first JSX element. The root `tsconfig.json` sets `jsx: preserve` with no `jsxImportSource`, so the engine adds the default `react/jsx-runtime` and `react/jsx-dev-runtime`, and `react` is not a package of the lockfile (DECISIONS 44).
- **Tests:** none. These are type tests; `tsc` checks them. A precision cost only where a test reached one.

**The three unlexed-file classes (DECISIONS 48).** `packages-private/sfc-playground/src/main.ts:2` and `packages-private/vite-debug/main.ts:2` import `./App.vue`, and `packages-private/sfc-playground/src/download/download.ts:3` and `:7` import `./template/index.html?raw` and `./template/README.md?raw` (sample 16). Trommel lexes none of these kinds, so each target has an uncertain node of its own. With `?raw` Vite loads the file as a string, so the last two are a precision cost. **Tests:** none.

**`a dynamic import with a non-literal specifier is unresolved (non-literal)`.** `scripts/size-report.js:114`, `import(filePath, { with: { type: 'json' } })`. No test reaches it.

## Known-gap patterns

The five counts of spec §6, from `summary.json`'s `patterns`:

| Pattern | Count | Where it falls |
|---|---|---|
| `unlexedImports`: imports of `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet files | 3 | `./App.vue` at `packages-private/sfc-playground/src/main.ts:2`, `packages-private/vite-debug/main.ts:2` and `packages-private/sfc-playground/src/download/template/main.js:2`. The third has no target and is uncertain already. No test reaches any of the three. The count marks no gap since DECISIONS 48 (Finding 2). |
| `fileLinks`: `file:` dependencies outside the workspace | 0 | Nowhere: no `package.json` has a `file:`, `link:` or `portal:` dependency (`git grep -n -E '"(file\|link\|portal):' 7de9e41 -- '*package.json'` finds nothing). |
| `createRequireSites` | 8 | `scripts/release.js:24`, `createRequire(import.meta.url)('../package.json')`, and seven calls through a `require` bound to `createRequire(import.meta.url)`: `rollup.config.js:34`, `:35` and `:45`, `scripts/dev.js:63`, `:91` (`require.resolve`) and `:98`, and `scripts/utils.js:18`. Since DECISIONS 41 each is a record; the four non-literal ones make their files uncertain. The coarse rule makes no file uncertain: `git grep -n -w createRequire 7de9e41` finds only the four imports and the four calls. No test reaches any of the four files. Finding 4. |
| `globBars`: `import.meta.glob` patterns containing `\|` | 0 | Nowhere: `git grep -n import.meta.glob 7de9e41` finds nothing. |
| `shadowedWorkspaces` | 0 | The root `package.json` has no name, and `pnpm-lock.yaml` installs none of the 17 workspace names. Its only `@vue/` packages are `@vue/consolidate@1.0.0` and `@vue/repl@4.7.2`, which are no workspace names, and every reference to a member is a `link:`, including the peer in `@vitejs/plugin-vue@6.0.11(vite@8.3.8)(vue@packages+vue)` (line 398). |

**The other gaps of M1's fix list (HANDOFF §8), none open:**
- **`require` as a value** (DECISIONS 52): three sites, `packages/compiler-sfc/src/style/preprocessors.ts:25`, `:85` and `:118`, now non-literal records that make the file uncertain (Finding 3). `git grep -n -w require 7de9e41` over every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` file gives 198 lines, none in a declaration file:
  - 142 are strings in the inline snapshots of 14 test files under `packages/compiler-ssr/__tests__`;
  - 30 are calls with a literal argument (the ten `index.js` files, `packages/vue/{compiler-sfc,jsx-runtime,server-renderer}`, `renderToStream.ts:119`, `rollup.config.js:34` and `:35`, and `scripts/dev.js:91`), and 4 are the non-literal calls of Finding 4;
  - 3 are the bindings `const require = createRequire(import.meta.url)` (`rollup.config.js:31`, `scripts/dev.js:15`, `scripts/utils.js:7`);
  - 3 are the value uses of Finding 3, and 1 is `typeof require` (`packages/vue/compiler-sfc/register-ts.js:1`), which loads nothing;
  - 4 name a parameter in a string, `new Function('require', code)` (`hydration.spec.ts:4663` and `:4730`, `ssrTeleport.spec.ts:222`, `ssrCompile.ts:92`), whose generated code calls a fake `require`;
  - 5 are other strings (`eslint.config.js:8`, `codegen.ts:420` and `:461`, `transformExpression.ts:399`, `compileScript.ts:290`) and 6 are comments.
- **The JSX automatic runtime** (DECISIONS 44): no test is a `.tsx` or `.jsx` file; the only five are the type tests above. `vitest.config.ts` sets no `oxc` or `esbuild` options, and `git grep -n "@jsx" 7de9e41` finds two changelog lines and a comment in `packages/vue/jsx-runtime/index.d.ts`, no pragma.
- **Nested project lockfiles** (DECISIONS 47): none. The tree's only lockfile is the root's `pnpm-lock.yaml` (`git ls-tree -r --name-only 7de9e41 | grep -E '(^|/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$'`).
- **Phantom dependencies** (DECISIONS 45): `p:pnpm:#lockfile` links every name node of `pnpm-lock.yaml`, and 198 of 198 tests reach it (Precision costs, item 5).

**Limits that still apply here:**
- **Suspended to M2** (HANDOFF §10 item 19, DECISIONS 59):
  - A third-party package that requires a workspace name it does not declare loads repository files with no edge. The names here are the 17 workspace members, `vue` and the `@vue/*` packages among them; `@vitejs/plugin-vue` declares its peer `vue` (`pnpm-lock.yaml:398`). Installed packages' code is not in git, so no command at the pin can find such a require.
  - A Sass or Less load path, or a bundler alias in a stylesheet, does not occur: no config sets one (Runner aliases). `compiler-sfc` hands Sass a relative `@import` in a test (Finding 6).
  - An alias that the golden config does not declare does not occur: it declares all 15 of `scripts/aliases.js`, and the nested Vite configs have none.
- **Would-skips by design:** the pages and the build of Finding 5, and the Sass fixture and snapshots of Finding 6. Every test runs today, so none is live.
- **Every would-skip is unproven** until M2's records: anything a test reads through `fs` is invisible statically (HANDOFF §11).

## Precision costs for M4

Largest first: ordered by the tests a cost makes run on every plan, then by the tests one edit reruns. Items 5 to 8 tie at all 198 tests; the inputs that trigger each decide their order.

1. **`scripts/aliases.js:31`, a computed URL in a global input: all 198 tests on every plan.**
   - ``statSync(new URL(`../packages/${dir}`, import.meta.url))`` is non-literal, so the file is uncertain, and `vitest.config.ts` imports it.
   - `dir` comes from line 13's directory listing, so the URL can only name a directory of `packages/`, which line 13 already covers. Reading it as the glob `packages/*` would remove the uncertainty.
   - Until this cost goes, no vuejs/core test can skip, and every other cost below is hidden.
2. **`scripts/aliases.js:13`, a directory URL in a global input: all 198 tests reach every file under `packages/`.**
   - `readdirSync(new URL('../packages', import.meta.url))` makes every test depend on every file below `packages/` (DECISIONS 26), through `g:inputs.global` → `vitest.config.ts` → `scripts/aliases.js` (sample 74). So every test also reaches the 18 uncertain files below `packages/` and runs on every plan, and runs on an edit to any of the 571 files there.
   - The code reads only the listing and stats each entry (`isDirectory()`); it never reads a file. A dependency on the listing of `packages/` and its directories would do.
3. **The packages' `index.js` entry files: 184 tests on every plan by their own imports.**
   - Each bare import of a workspace name resolves through `paths` and the declared alias to `src/index.ts`, and also through the member's `exports` or `main` to `packages/<pkg>/index.js`, which requires `./dist/…` and is uncertain (Uncertain causes). The union is safe, but under Vitest the alias wins and `index.js` never loads.
   - Reading the runner's aliases as the runner applies them (M2) would drop the extra targets for files that Vitest loads.
4. **`require` as a value in `packages/compiler-sfc/src/style/preprocessors.ts`: 17 tests on every plan by their own imports.**
   - DECISIONS 52's coarse rule makes the file uncertain for `load = require` (lines 25, 85 and 118). Reading the parameter's default as an alias of `require` would give `load('sass')`, `load('url')`, `load('less')` and `load('stylus')` as records: `sass` is already an edge (sample 32), `url` is a builtin, and `less` and `stylus` are installed by nothing, so they would be absent package nodes instead of uncertainty.
5. **`packages/vue/__tests__/e2e/e2eBrowserUtils.ts:6`, the URL of the global build: 2 tests on every plan.** The e2e-browser tests. The build is never in git, so this stays uncertain; it is correct, since what they load is the build (Finding 5).
6. **The lockfile node: all 198 tests on any change to `pnpm-lock.yaml`.**
   - Every test reaches `p:pnpm:#lockfile` (DECISIONS 45), 121 through their own imports and the rest through `g:inputs.global`. It reaches 1,203 of the 1,327 `p:` nodes, so any entry of the lockfile triggers it.
   - Under DECISIONS 29 nearly every real bump ran everything already (HANDOFF §10 item 18). M2's records narrow it.
7. **The default global inputs and the setup file: all 198 tests on an edit to any of 6 files.**
   - `g:inputs.global` matches `package.json`, `vitest.config.ts`, `scripts/setup-vitest.ts` and the three `vite.config.*` files under `packages-private/`, which no Vitest run reads (samples 78 to 80).
   - Through these files every test reaches 2,250 nodes: 615 files and 1,254 package nodes among them, 1,203 of those through the lockfile node of item 6. Each of the three Vite configs alone reaches 1,205 package nodes, so a bump of any package reruns all 198.
   - A golden config cannot narrow these: `rulesOf` (`packages/cli/src/config.ts`) adds the defaults to the config's own.
8. **A file depends on its whole nearest `package.json`: all 198 tests on a version bump in any of the 15 under `packages/`.**
   - Item 2 makes every test reach all 15. By own imports alone, a bump in `packages/shared/package.json` would rerun 185 tests and one in `packages/reactivity/package.json` 184.
   - Hashing only the fields that change module semantics would fix it (HANDOFF §11).
9. **Uncertain files that no test needs: 0 tests beyond item 1.**
   - 31 files: the 19 type tests of `packages-private/dts-test`, 6 under `packages-private/sfc-playground` (`src/App.vue`, `src/download/template/{README.md,index.html,main.js}`, `src/vue-dev-proxy-prod.ts` and `src/vue-server-renderer-dev-proxy.ts`), `packages-private/vite-debug/App.vue`, `rollup.config.js`, and `scripts/{dev,utils,pre-dev-sfc,size-report}.js`. No test reaches them.
   - The six benchmarks and their `../dist/…` imports reach every test only through item 2's URL.
10. **`import()` in a type position: 0 tests beyond item 1 today.**
    - 4 records in 2 files: `packages/compiler-sfc/src/parse.ts:55` and `:56` (`import('@babel/types')`), and `packages/compiler-sfc/src/style/preprocessors.ts:26` and `:36` (`typeof import('sass')`, `typeof import('url')`).
    - `parse.ts`'s two add an edge to `@babel/types` that no runtime import makes, and the mock listing `__mocks__/@babel` (sample 27). `preprocessors.ts:26` is the edge to `sass`, which line 26 does load (sample 32); `url` is a builtin.
11. **Package `__mocks__` probes: 0 tests today.**
    - Every bare import of a package depends on the root `__mocks__` listing and on its own package directory's (samples 21 and 31). vuejs/core has no `__mocks__` directory (`git ls-tree -r --name-only 7de9e41 | grep __mocks__` finds nothing).
    - A `__mocks__` directory added at the root would rerun every importer of a package.
12. **The coarse `createRequire` rule (DECISIONS 41): 0 files on vuejs/core.** Every `createRequire` here is bound or called at once (Known-gap patterns).

## Findings

### 1. Three imports under `packages-private/` resolved to other files than Vitest's alias

- **What:** Vitest's `resolve.alias` sends `vue` to `packages/vue/src/index.ts` for every module a test loads. Three importers resolved otherwise in the map:
  - `packages-private/dts-built-test/src/index.ts:1` and `packages-private/vite-debug/main.ts:1` import `vue`. Their nearest tsconfigs set no `paths` and extend nothing, so Trommel followed the workspace name to `packages/vue/package.json` and landed on `packages/vue/index.js` and `packages/vue/index.mjs` (and the absent `dist/` files), with no edge to `packages/vue/src/index.ts`, the alias's file.
  - `packages-private/sfc-playground/src/vue-server-renderer-dev-proxy.ts:2` re-exports `vue/server-renderer`. Under Vitest the alias `vue` matches first and rewrites it to `packages/vue/src/index.ts/server-renderer`, which names no file, so a test that loaded it would fail to load it. Trommel landed on `packages/vue/server-renderer/index.js` and `index.mjs` through `exports["./server-renderer"]`.
- **Where it bit:** nowhere on this pin. No test reaches any of the three files, and no Vitest suite loads them. `dts-built-test` is checked by `tsc` (`test-dts-only`), and the debug app and the playground run under their own Vite configs, which have no aliases and resolve as Trommel does.
- **Why unsafe in general:** for a module that Vitest loads, the alias's file is the one that runs. A graph without an edge to it has a wrong target (spec §2, §10). No oracle sees it: the check resolves without the runner's aliases, so there is no `accepted.json` entry.
- **The planned fix:** HANDOFF §8 item 9, spec §8.1's "A runner alias that the graph gets wrong" (DECISIONS 49).
- **Status:** `fixed in 145a0c0` (DECISIONS 49), with the 15 aliases in `trommel.config.json`. The builder adds each match's resolution to the import's own: the two `vue` imports also reach `packages/vue/src/index.ts`, and the proxy is uncertain, since the alias it matches first names no file (Runner aliases). An alias the config does not declare is suspended to M2 (HANDOFF §10 item 19); here all 15 are declared.

### 2. `.vue` files' own imports were not followed (M6, probe 3)

- **What:** Trommel lexed no `.vue` file, so an imported `.vue` file was a plain target, and its own imports were neither followed nor flagged (HANDOFF §11).
  - `patterns.unlexedImports` counts 3 imports, all `./App.vue`: `packages-private/sfc-playground/src/main.ts:2` (to `src/App.vue`, which imports `./Header.vue`, `@vue/repl`, `@vue/repl/monaco-editor` and `vue`), `packages-private/vite-debug/main.ts:2` (to `vite-debug/App.vue`, which imports `vue`), and `packages-private/sfc-playground/src/download/template/main.js:2`, whose target does not exist.
  - The tree has 11 `.vue` files: 10 under `packages-private/sfc-playground/src` and `packages-private/vite-debug/App.vue`. Each is a file node; the 9 that no lexed file imports are reached in the map only by `rollup.config.js`'s root URL.
- **Where:** in the playground and the debug app. No test reaches any of the three importers or any `.vue` file, and no Vitest suite loads a `.vue` file: `vitest.config.ts` has no Vue plugin.
- **Why unsafe in general:** a file kind that can import, whose imports were never followed and never flagged. A runner that compiles `.vue` files loads files that the graph did not link.
- **The planned fix:** HANDOFF §8 item 1, spec §8.1's "File kinds that can import but are not lexed" (M6, probe 3), which names `.vue`.
- **Status:** `fixed in d6e55d8 and e152c77` (DECISIONS 48). `packages-private/sfc-playground/src/App.vue` and `packages-private/vite-debug/App.vue` each have an uncertain node of their own, which every importer reaches, and so do the `?raw` `index.html` and `README.md` of the download template (sample 16). No test reaches any of them, so no test is forced.

### 3. `require` as a value in compiler-sfc's style preprocessors

- **What:** `packages/compiler-sfc/src/style/preprocessors.ts:25`, `:85` and `:118` give the parameter `load` the default `require` (`(source, map, options, load = require) =>`), then call `load('sass')` (line 26), `load('url')` (36), `load('less')` (86) and `load('stylus')` (119). The lexer gave no record for a call through `load`, and no uncertainty.
- **Where it bit:** nowhere on this pin.
  - `sass`: line 26's annotation `typeof import('sass')` gives a dynamic record (DECISIONS 14), so the file has an edge to `p:npm:packages/compiler-sfc/node_modules/sass` (sample 32). The 17 tests that reach the file by their own imports reach that node.
  - `url` is a builtin, which gets no edge.
  - `less` and `stylus` are declared by no `package.json` in the repository. `pnpm-lock.yaml` names them only as optional peers of `vite@8.3.8` (`peerDependencies` at lines 3343 and 3346, `peerDependenciesMeta` at 3360 and 3366), with no package entry or snapshot, so nothing installs them, and `load` throws for them unless a caller passes `preprocessCustomRequire`. The tests ask only for `scss` (`compileStyle.spec.ts:477`, `:501` and `:529`, and `cssVars.spec.ts`).
- **Why unsafe in general:** a runtime load that the lexer missed without marking the file uncertain (spec §2). The oracle does not track it either, so the check reported nothing, and there is no `accepted.json` entry. Without line 26's annotation, a bump of `sass` would not have selected the 17 tests.
- **The planned fix:** HANDOFF §8 item 6, `require` used as a value (DECISIONS 52).
- **Status:** `fixed in 6aff4fe` (DECISIONS 52). Each of the three value uses is a non-literal `require` record, so the file is uncertain (Uncertain causes) and the 17 tests run on every plan: a precision cost (item 4).

### 4. `createRequire` not bound to `require` (M6, probe 7)

- **What:** `scripts/release.js:24`, `createRequire(import.meta.url)('../package.json').version`, which spec §5 names. Before DECISIONS 41 this gave no record.
- **Where:** in the release script and the build scripts. No test reaches any of the four files.
- **Why unsafe in general:** a runtime import that the lexer missed without marking the file uncertain (spec §2).
- **The planned fix:** spec §8.1's `createRequire` under another name.
- **Status:** `fixed in fa858af and 90488ea` (DECISIONS 41). `scripts/release.js:24` is a `require` record of `../package.json`, with an edge to the root `package.json`. The seven calls through a bound `require` in `rollup.config.js`, `scripts/dev.js` and `scripts/utils.js` are records too, and the four non-literal ones make their files uncertain. The check compares the sites of the one file that is not uncertain, `scripts/release.js`, and finds no disagreement.

### 5. The e2e suites load a build and HTML pages at run time

- **What and where:**
  - The 11 tests of e2e drive Chromium through puppeteer (`e2eUtils.ts`). Six of them (`commits`, `grid`, `markdown`, `svg`, `todomvc`, `tree`) open `packages/vue/examples/{classic,composition}/<name>.html` as `file://` pages (for example `todomvc.spec.ts:29-30`). `hydrationStrategies.spec.ts:17` opens `packages/vue/__tests__/e2e/hydration-strat-*.html`, and `trusted-types.spec.ts:11` and `:15` serve `packages/vue/` and `trusted-types.html`. Each page loads `../../dist/vue.global.js`, and `memory-leak.spec.ts:9`, `ssr-custom-element.spec.ts:8` and `vModel.spec.ts:9` inject that file with `addScriptTag`.
  - The two `markdown.html` pages also load installed packages from the root `node_modules`: `../../../../node_modules/marked/marked.min.js` and `../../../../node_modules/lodash/lodash.min.js` (lines 1 and 2). The root declares `marked: 13.0.3` and `lodash: ^4.18.1` (`pnpm-lock.yaml:290` and `:281`). So `markdown.spec.ts`, which opens both pages, also reads packages that no import names, and a bump of either selects it through no import. `git grep -n '<script[^>]*src' 7de9e41 -- 'packages/vue/examples/*' 'packages/vue/__tests__/e2e/*'` finds one more such load, lodash in `packages/vue/examples/transition/list.html:1`, a page no test opens.
  - `dist/vue.global.js` is the global build, which `test-e2e` makes first (`node scripts/build.js vue -f global -d`) from the sources under `packages/*/src`, with `rollup.config.js` and `scripts/`.
  - None of these files is reached through an import: `path.resolve(__dirname, …)` and a page's `<script src>` are none of the import kinds the engine models.
  - The 2 tests of e2e-browser differ: `e2eBrowserUtils.ts:6` names the build with `new URL(…, import.meta.url)`, which the map records. The file is absent, so `e2eBrowserUtils.ts` is uncertain and both tests run on every plan (Precision costs, item 5).
- **Why not blocking M1:** a file read through a browser or `fs` at run time is none of the import kinds the engine models. What static analysis cannot see by design does not block M1 (spec §2): each such skip is an unproven would-skip, and M2's records close it.
- **Hidden today:** all 11 reach `scripts/aliases.js`, which is uncertain, through the global input `vitest.config.ts`, so they run on every plan and none of these would-skips is live. By its own imports only `vModel.spec.ts` reaches an uncertain file, through `import { nextTick } from 'vue'` (line 5); the other 10 reach none.
- **Worth knowing:** without the uncertainty, `scripts/aliases.js:13`'s directory URL would still make every test reach every file under `packages/`: the example pages, the e2e pages and the sources of the build. The build's scripts outside `packages/` (`rollup.config.js`, `scripts/build.js`, `scripts/inline-enums.js`) are reached by no test, so DECISIONS 29 makes an edit to one an unmapped input, which escalates the root and runs every test.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it

### 6. Tests that read repository files through a tool or the runner (found in the final pass)

- **What and where:**
  - `packages/compiler-sfc/__tests__/compileStyle.spec.ts:470-481` hands Sass the source `@import "./import.scss"` with `filename: path.resolve(__dirname, './fixture/test.scss')`, so Sass reads `packages/compiler-sfc/__tests__/fixture/import.scss` at run time, and the test asserts that file among the dependencies.
  - Vitest reads each test's snapshots: 34 `.snap` files in `__snapshots__` directories, all under `packages/` (`git ls-tree -r --name-only 7de9e41 | grep '__snapshots__/.*\.snap$'`).
  - No import names these files. In the map each is reached only through the directory URLs of `scripts/aliases.js:13` and `rollup.config.js:32`.
- **Why not blocking M1:** a file read by a tool or the runner is none of the import kinds the engine models. What static analysis cannot see by design does not block M1 (spec §2).
- **Hidden today:** every test runs on every plan (Uncertain causes). Without the uncertainty, `scripts/aliases.js:13` would still make every test reach every file under `packages/`, these among them, so an edit to one would select every test.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it
