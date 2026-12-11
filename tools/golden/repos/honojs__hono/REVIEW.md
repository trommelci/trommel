# honojs/hono: review (final pass)

- **Pin:** commit `75ff8e3ea18485589816881c6278bc9783e56602`, tree `8b92624c4bf568f56ebf8b4532458432b40f7e6b`. The golden commit `4576c6860b096c2f2c79657f64bef98aa467b9f3` (tree `3470e395d0f048073645b100ebc5c0d262869239`) adds only `trommel.config.json`.
- **Engine:** `trommel-static-6`.
- **The map:** 586 files, 458 lexed, 147 tests, 3,047 nodes, 8,189 edges (8,028 static, 161 declared), 84 uncertain files, 28 tests that reach one.
- **The check:** 374 files, 0 unparsed, 770 sites, 3,063 resolutions, 0 disagreements. `accepted.json` is empty.
- **Who:** the builder wrote this final pass on 2026-12-11. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **How:**
  - This pass replaces the first pass of 2026-11-24 and its dated corrections of 2026-12-06 to 2026-12-11, which git keeps. The pin and the golden config did not move, so every source citation of the first pass still holds at the pin.
  - Every source was read at the pin with `git -C .trommel/golden/honojs__hono show 75ff8e3:<path>`, and every claim of absence below names its command, run at the pin.
  - A scratch script rebuilt the map of the golden commit through the CLI's `graph --rev`. Its SHA-256 equals `summary.json`'s `map.jsonSha256` (`bff62d60…`). From that map it counted, for each uncertain class, the tests that reach a file of the class, once on the map and once with the edges of `g:inputs.global` left out.
  - A second script diffed the summary's sample against the first pass's table. 87 of the 100 edges were in it: their reasons are carried over, renumbered, and checked against the current map (each edge and provenance exists, and each reason that calls a file uncertain matches its `u:` node). The 13 new edges were read in the source and in `pnpm-lock.yaml`.

## Config

**The inclusion rule** (the same for all six): the suites of the root runner config and of each workspace's `test` script, Vitest and Jest only, minus type tests.

**The runner.** Vitest 5.0.1 (root devDependency `vitest: 5.0.1`), run through vite-plus 1.0.0. The root `test` script is `tsc -p tsconfig.spec.json && vp test --run`. Each adapter's is `tsc -p tsconfig.json && vp test --run`, except `adapters/bun`'s, which is `tsc -p tsconfig.json && bun test`. The `tsc` steps are type checks, not suites. vite-plus is not in git, so the Vitest 5 defaults are assumed to hold under it.

**Where the projects come from.**
- The root `vitest.config.ts` sets `test.projects`. Its glob `./runtime-tests/*/vitest.config.ts` matches fastly, node and workerd; `runtime-tests/bun`, `runtime-tests/deno` and `runtime-tests/deno-jsx` have no Vitest config (`git ls-tree -r --name-only 75ff8e3 runtime-tests` lists a `vitest.config.ts` for the other three only). It also has three inline projects with `extends: true`. With `projects` set, the root runs no tests of its own.
- The root `vite.config.ts` has no `test` block.
- `pnpm-workspace.yaml` lists `.` and `adapters/*`. Seven of the eight adapters run Vitest through their `test` script, each with its own `vite.config.ts`.

**The projects.** Vitest 5's default include `**/*.{test,spec}.?(c|m)[jt]s?(x)` is written `**/*.{test,spec}.{js,ts,jsx,tsx,cjs,cts,mjs,mts,cjsx,ctsx,mjsx,mtsx}`. Its default exclude, `configDefaults.exclude`, is `**/node_modules/**` and `**/.git/**`.

| Project | Runner config | root | include | exclude | Tests | Reason |
|---|---|---|---|---|---|---|
| fastly | `runtime-tests/fastly/vitest.config.ts` | `runtime-tests/fastly` | Vitest default | Vitest default | 1 | A project given by a config file globs from that file's directory. Its `defineProject` sets no include or exclude. |
| node | `runtime-tests/node/vitest.config.ts` | `runtime-tests/node` | Vitest default | Vitest default | 1 | As fastly. |
| workerd | `runtime-tests/workerd/vitest.config.ts` | `runtime-tests/workerd` | Vitest default | Vitest default | 1 | As fastly. |
| main | `vitest.config.ts`, inline | the repository root | `src/**/*.{spec,test}.{ts,tsx,js}`, and the same under `scripts/` and `build/` | `**/node_modules/**`, `**/.git/**`, `**/sandbox/**`, `**/*.case.test.*` | 125 | The config's `(*.)+(spec\|test).+(ts\|tsx\|js)` is rewritten without extglobs. The exclude is `[...configDefaults.exclude, '**/sandbox/**', '**/*.case.test.*']`. `scripts/` does not exist at the pin. |
| jsx-runtime-default | `vitest.config.ts`, inline | the repository root | `src/jsx/dom/**/*.{spec,test}.{ts,tsx,js}`, `src/jsx/hooks/dom.test.tsx` | Vitest default | 9 | Rewritten the same way. No exclude of its own, and the root's `test` sets none. |
| jsx-runtime-dom | `vitest.config.ts`, inline | the repository root | as jsx-runtime-default | Vitest default | 9 | The same 9 files again; only `oxc.jsx.importSource` differs (Runner aliases). |
| @hono/aws-lambda | `adapters/aws-lambda/vite.config.ts` | `adapters/aws-lambda` | Vitest default | Vitest default | 5 | The workspace's `test` script. Its `test` block sets only `globals`. The configs name no project, so each adapter's is named after its package. |
| @hono/cloudflare-workers | `adapters/cloudflare-workers/vite.config.ts` | `adapters/cloudflare-workers` | Vitest default | Vitest default | 5 | As aws-lambda. |
| @hono/deno | `adapters/deno/vite.config.ts` | `adapters/deno` | `src/**/*.test.ts` | Vitest default | 2 | Its `test.include`, with the comment "test/ holds Deno tests". |
| @hono/lambda-edge | `adapters/lambda-edge/vite.config.ts` | `adapters/lambda-edge` | Vitest default | Vitest default | 3 | As aws-lambda. |
| @hono/netlify | `adapters/netlify/vite.config.ts` | `adapters/netlify` | Vitest default | Vitest default | 1 | As aws-lambda. |
| @hono/service-worker | `adapters/service-worker/vite.config.ts` | `adapters/service-worker` | Vitest default | Vitest default | 1 | As aws-lambda. |
| @hono/vercel | `adapters/vercel/vite.config.ts` | `adapters/vercel` | Vitest default | Vitest default | 2 | As aws-lambda. |

The 9 files of the two jsx-runtime projects are among main's 125, so the map has 3 + 125 + 19 = 147 tests. Task 10 computed the set three ways (the runner's matching emulated, the oracle's matcher, Trommel's `discoverTests`) and got 147 each. The map's `tests` holds 147.

**The environment.** No runner config here depends on it. The node project's `test.env.NAME` sets a variable for the tests and does not touch discovery.

**`inputs.global`:** none in the golden config. No config sets `setupFiles` or `globalSetup` (`git grep -n -E "setupFiles|globalSetup" 75ff8e3` finds nothing), and every runner config already matches the default global input `**/{vite,vitest}.config.*`. With the default `package.json`, `g:inputs.global` links 14 files.

**`aliases`:** none. No runner config has an alias (Runner aliases).

**Left out:**
- `adapters/bun` and `runtime-tests/bun`: Bun suites (`bun test`), which Trommel does not plan.
- `runtime-tests/deno`, `runtime-tests/deno-jsx` and `adapters/deno/test`: Deno suites (the root's and `@hono/deno`'s `test:deno`).
- `src/helper/css/common.case.test.tsx` and `src/router/common.case.test.ts`: main excludes `**/*.case.test.*`. Other tests import them as modules.
- `benchmarks/*` and `perf-measures/*`: no test runner. `git ls-tree -r --name-only 75ff8e3 benchmarks perf-measures | grep -E '\.(test|spec)\.|vitest|jest'` finds nothing. Of the five `benchmarks/*/package.json`, three have scripts, all of them `bench` scripts, and `perf-measures` has no `package.json`.
- Type tests: hono has none. No config enables `typecheck`, and there is no `*.test-d.ts` (`git grep -n -w typecheck 75ff8e3 -- '*.config.*'` and `git ls-tree -r --name-only 75ff8e3 | grep -E '\.test-d\.'` find nothing). The `src/**/types.test.ts` files are runtime tests that call `expectTypeOf`, and they are in.

## Runner aliases

**No runner alias.** This review read every runner config that Vitest reads for the golden config's projects, and the two it does not:
- `vitest.config.ts`: `test.globals`, `test.coverage`, `test.projects`; in the inline projects, `oxc.jsx` and `test.include`, `test.exclude` and `test.name`.
- `runtime-tests/fastly/vitest.config.ts`: `plugins: [fastlyCompute()]`, `test.globals`, `test.name`.
- `runtime-tests/node/vitest.config.ts`: `test.env`, `test.globals`, `test.name`.
- `runtime-tests/workerd/vitest.config.ts`: `test.globals`, `test.name`.
- `adapters/{aws-lambda,cloudflare-workers,deno,lambda-edge,netlify,service-worker,vercel}/vite.config.ts`: `pack` (the build) and `test.globals`; `@hono/deno` adds `test.include`.
- Not read by Vitest for these suites: the root `vite.config.ts` (`fmt`, `lint`, `pack`) and `adapters/bun/vite.config.ts` (`pack`).

None of them has a `resolve` key, `test.alias`, `test.deps` or `server.deps`. `git grep -n -E "alias|moduleNameMapper|conditions|mainFields|dedupe|resolve:" 75ff8e3 -- '*.config.*'` finds only the lint rule name `typescript/no-this-alias` at `vite.config.ts:294`. There is no Jest config, so no `moduleNameMapper` (`git ls-tree -r --name-only 75ff8e3 | grep -E '(^|/)jest\.config\.'` finds nothing). No tsconfig sets `paths` or `baseUrl` (Governing tsconfig), and neither the root's nor any adapter's `package.json` has an `imports` field (`git grep -n '"imports"' 75ff8e3 -- '*package.json'` finds nothing). So the golden config declares no `aliases`, and DECISIONS 49's limit, an undeclared alias, does not occur here.

**What else changes what a test loads:**
- **The JSX automatic runtime.** `oxc.jsx` in `vitest.config.ts` sets `runtime: 'automatic'`, with `importSource: './src/jsx'` for main and jsx-runtime-default (lines 30 and 48) and `'./src/jsx/dom'` for jsx-runtime-dom (line 61). A pragma in the file wins over that option. Since DECISIONS 44 the engine adds `<source>/jsx-runtime` and `<source>/jsx-dev-runtime` for every `@jsxImportSource` pragma in a `.tsx` file, and, unless the pragma is certain, the tsconfig chain's `jsxImportSource`, else `react`.
  - Each of the 21 `src/**/*.test.tsx` files with JSX has a pragma naming `src/jsx`: 16 at line 1, 4 at line 2 and `src/jsx/index.test.tsx` at line 13. The 22nd, `src/helper/ssg/plugins.test.tsx`, has no JSX and no pragma. `src/` has no other `.tsx` or `.jsx` file (`git ls-tree -r --name-only 75ff8e3 src | grep -E '\.(tsx|jsx)$'`, each file checked with `git show … | grep -n @jsxImportSource`).
  - All 9 tests of the two jsx-runtime projects have a pragma at line 1, which oxc reads, so jsx-runtime-dom's `importSource: './src/jsx/dom'` decides nothing they load. Where oxc does not read the pragma, after the imports in `src/helper/streaming/sse.test.tsx:2` and `src/jsx/index.test.tsx:13`, main's `importSource: './src/jsx'` decides, the directory the pragma names. Trommel does not read `oxc.jsx` before M2 (HANDOFF §11). It links the pragma's source and adds `react`, which makes both files uncertain.
  - 21 tests now reach `src/jsx/jsx-dev-runtime.ts`: the 20 pragma tests in the set and `build/declaration-emit.test.ts`. This was Finding 1.
- **The fastly plugin** `vite-plugin-fastly-js-compute` is an installed package (root devDependency `^0.4.2`, locked at 0.4.2), so any resolve hook it has is not in git. The fastly test imports `crypto` and four relative paths into `src/`. Every test reaches the plugin's `p:` node through `g:inputs.global` and `runtime-tests/fastly/vitest.config.ts`, so a change of the plugin reruns every test.
- **Deno's import maps** (`adapters/deno/deno.json`, `adapters/deno/test/deno.json`, `adapters/netlify/deno.json`, `runtime-tests/deno/deno.json` and the two `runtime-tests/deno-jsx/deno.*.json`) map `hono` and `@std/*` for Deno only. A seventh, `benchmarks/routers-deno/deno.json`, maps only `npm/` to `https://unpkg.com/`, for a Deno benchmark (`git grep -l '"imports"' 75ff8e3 -- '*.json'` lists all seven). Vitest reads none of them: under Vitest, `adapters/deno/src/*.test.ts` load `hono` through the pnpm link, as Trommel resolves it.
- **Mocks.** No `__mocks__` directory exists (`git ls-tree -r --name-only 75ff8e3 | grep __mocks__` finds nothing). Every bare import still records the absent root `__mocks__` listing, and its own package's.
- **Stylesheets.** hono has no stylesheet: `git ls-tree -r --name-only 75ff8e3 | grep -cE '\.(css|scss|sass|less|pcss|styl)$'` prints 0. So DECISIONS 48's limit, Sass and Less load paths, does not occur here.

## Governing tsconfig

Trommel reads only the nearest `tsconfig.json` (HANDOFF §11). Of the 458 lexed files:
- **342 are governed by the root `tsconfig.json`:** all of `src/`, `build/*.ts`, `vite.config.ts`, `vitest.config.ts`, `perf-measures/bundle-check`, `perf-measures/type-check` outside `scripts/`, `runtime-tests/deno`, `runtime-tests/deno-jsx`, and `benchmarks/{http-server,jsx-dom,query-param,routers-deno,utils}`. That file is a solution config: `"files": []` and 7 `references`, to `tsconfig.build.json`, `tsconfig.spec.json`, `perf-measures/type-check/scripts/tsconfig.json` and `runtime-tests/{bun,fastly,node,workerd}/tsconfig.json`.
- **116 have a nearer `tsconfig.json`:** the eight adapters (71), `benchmarks/fetch` (3), `benchmarks/jsx` (7), `benchmarks/jsx/src/react-jsx` (9), `benchmarks/routers` (13), the two `build/fixtures/*` (1 each), `perf-measures/type-check/scripts` (2) and `runtime-tests/{bun,fastly,node,workerd}` (2, 2, 2, 3).

**No `paths` anywhere.** None of the referenced configs sets `paths`, `baseUrl`, `rootDirs`, `customConditions` or `moduleSuffixes`. Nor does `tsconfig.base.json`, which most of them extend, nor any other JSON file at the pin (`git grep -n -E '"(paths|baseUrl|rootDirs|customConditions|moduleSuffixes)"' 75ff8e3 -- '*.json'` finds nothing). So reading only the nearest file changes no resolution here. The `include` lists that leave files out (`adapters/{deno,netlify,service-worker,vercel}` include only `src/**/*.ts`) cannot change one either.

**JSX settings.** `jsxImportSource: hono/jsx` is set in `tsconfig.spec.json:5`, `runtime-tests/bun/tsconfig.json:5` and `build/fixtures/jsx-types/tsconfig.json:4` (`git grep -n jsxImportSource 75ff8e3 -- '*tsconfig*.json'`). `tsconfig.spec.json` is no file's nearest config, so its setting governs nothing in the map. The other two are nearest configs, of `runtime-tests/bun/index.test.tsx` (a Bun test) and `build/fixtures/jsx-types/index.tsx`. `hono/jsx` is the root's own name, whose `exports` name `dist/` files only, so both files are uncertain (Uncertain causes).

## Sampled edges

The summary's 100 edges, in its order. Provenance 1 is static and 4 is declared. A ⊥ target is a path or name that does not exist, recorded so that its appearing changes the importer.

**Verdict: 100 right, 0 wrong.**

| # | From | To | Prov. | Verdict | Reason |
|---|---|---|---|---|---|
| 1 | `c:adapters/aws-lambda` | `f:adapters/aws-lambda/tsconfig.json` | 1 | right | The directory's nearest `tsconfig.json`. The hub also holds `tsconfig.base.json`, which it extends, and `adapters/aws-lambda/package.json`. |
| 2 | `c:adapters/bun` | `f:adapters/bun/tsconfig.json` | 1 | right | The directory's nearest `tsconfig.json`. |
| 3 | `c:adapters/netlify` | `f:adapters/netlify/package.json` | 1 | right | The nearest `package.json`. Its `"type": "module"` decides how Node loads the directory's files. |
| 4 | `c:benchmarks/fetch` | `f:benchmarks/fetch/package.json` | 1 | right | The nearest `package.json` (no `name`, no `type`). |
| 5 | `c:benchmarks/jsx-dom` | `f:tsconfig.json` | 1 | right | `benchmarks/jsx-dom/tsconfig.json` and `benchmarks/tsconfig.json` are absent, and recorded so. The root's is next. |
| 6 | `c:benchmarks/jsx/src` | `f:benchmarks/jsx/tsconfig.json` | 1 | right | `benchmarks/jsx/src/tsconfig.json` is absent (recorded); the parent's is next. |
| 7 | `c:src` | `f:tsconfig.json` | 1 | right | `src/tsconfig.json` is absent (recorded); the root's solution config is next. |
| 8 | `c:src/helper/accepts` | `f:tsconfig.json` | 1 | right | Three absent levels, recorded, then the root's. |
| 9 | `c:src/middleware/context-storage` | `f:package.json` | 1 | right | No `package.json` below the root. |
| 10 | `c:src/router/pattern-router` | `f:package.json` | 1 | right | No `package.json` below the root. |
| 11 | `f:adapters/aws-lambda/src/conninfo.test.ts` | `g:workspaces` | 1 | right | Line 1 imports `hono`. A bare name is looked up in the workspace map, so the map's set of names is evidence. |
| 12 | `f:adapters/aws-lambda/test/index.test.ts` | `g:inputs.global` | 4 | right | A test of `@hono/aws-lambda` (the default include under `adapters/aws-lambda`). Every test depends on the global inputs. |
| 13 | `f:adapters/aws-lambda/test/stream-backpressure.test.ts` | `u:adapters/aws-lambda/test/stream-backpressure.test.ts` | 1 | right | Line 2 imports `hono`. It goes through the workspace link to the root, whose `exports["."]` names only `./dist/index.js` and `./dist/cjs/index.js`, build output that is not in git. |
| 14 | `f:adapters/bun/src/ssg.ts` | `f:dist/cjs/helper/ssg/index.js` | 1 | right | Line 2 imports `hono/ssg`. The root's `exports["./ssg"]` names `./dist/helper/ssg/index.js` for `import` and `./dist/cjs/helper/ssg/index.js` for `require`. The resolver takes the targets of every condition but `types`, since the runner decides which applies, so both are probed and both edges are in the map; the sample holds the `require` one. Both are absent (⊥), so the file is uncertain. Line 3 is `import type`. |
| 15 | `f:adapters/cloudflare-workers/src/websocket.test.ts` | `u:adapters/cloudflare-workers/src/websocket.test.ts` | 1 | right | Line 1 imports `hono`, as in 13. |
| 16 | `f:adapters/cloudflare-workers/src/websocket.ts` | `c:adapters/cloudflare-workers/src` | 1 | right | Every lexed file links its own directory's config hub. Line 1's bare `hono/ws` reads the same hub for `paths`. |
| 17 | `f:adapters/deno/src/serve-static.ts` | `p:npm:adapters/deno/node_modules/hono` | 1 | right | Line 3 imports `hono/serve-static` (line 2 is `import type`). `@hono/deno` declares `"hono": "workspace:*"` (`adapters/deno/package.json:36`), so besides the root's files the import has the edge of the lockfile's lookup for the importer's package, its link lookup (DECISIONS 46). Its hash changes only when a declaration changes. |
| 18 | `f:adapters/lambda-edge/src/conninfo.test.ts` | `c:adapters/lambda-edge/src` | 1 | right | Its own directory's config hub. |
| 19 | `f:adapters/lambda-edge/src/handler.test.ts` | `d:__mocks__` | 1 | right | Line 5 imports `vitest`, a package. The resolver records the root `__mocks__` listing (absent, ⊥), where Jest finds a manual mock of a package without a `mock` call. |
| 20 | `f:adapters/vercel/src/handler.test.ts` | `u:adapters/vercel/src/handler.test.ts` | 1 | right | Line 1 imports `hono`, as in 13. |
| 21 | `f:adapters/vercel/vite.config.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vite-plus`, as in 19. |
| 22 | `f:benchmarks/fetch/bench.mts` | `f:src/helper/conninfo/index.ts` | 1 | right | Line 21, `new URL('../../src', import.meta.url)`, names the directory `src`, so the file depends on every file below it (DECISIONS 26). Lines 27 and 28 load `${src}/index.ts` and `${src}/router/reg-exp-router/index.ts` from it at run time. |
| 23 | `f:benchmarks/fetch/bench.mts` | `f:src/utils/stream.ts` | 1 | right | As 22. |
| 24 | `f:benchmarks/fetch/bench.mts` | `g:glob:d090e8a6c94f86b9646229a18fec95aa793bab78e7976b0733fd7d0e6c440012` | 1 | right | Line 21, `new URL('../../src', import.meta.url)`, names the directory `src`. The glob node holds `["src/**"]` (DECISIONS 26, keyed by `globKey`, DECISIONS 57), so a file added below `src/` changes it. |
| 25 | `f:benchmarks/jsx/src/benchmark.ts` | `p:npm:node_modules/node-html-parser` | 1 | right | Line 2. `benchmarks/jsx` is no pnpm workspace member, and its `yarn.lock` is not a root lockfile, so `pnpm-lock.yaml` does not know the name: a ⊥ lookup, and the file is uncertain. |
| 26 | `f:benchmarks/jsx/src/nano.ts` | `p:npm:node_modules/nano-jsx` | 1 | right | Line 1, as 25. |
| 27 | `f:benchmarks/jsx/src/nano.ts` | `u:benchmarks/jsx/src/nano.ts` | 1 | right | "line 1: nano-jsx is not in pnpm-lock.yaml", as 25. |
| 28 | `f:benchmarks/jsx/src/react-jsx/benchmark.ts` | `d:benchmarks/jsx/__mocks__` | 1 | right | Lines 1 and 2 import packages. The importer's nearest `package.json` is `benchmarks/jsx`'s, so that directory's `__mocks__` is recorded with the root's. |
| 29 | `f:benchmarks/jsx/src/react-jsx/benchmark.ts` | `u:benchmarks/jsx/src/react-jsx/benchmark.ts` | 1 | right | `benchmark` and `node-html-parser` are unknown to `pnpm-lock.yaml`, as 25. |
| 30 | `f:benchmarks/jsx/src/react-jsx/page-nano.tsx` | `p:npm:node_modules/react` | 1 | right | The JSX automatic runtime (DECISIONS 44). Line 1's `/** @jsxImportSource nano-jsx/lib **/` is not in Babel's exact form, so the pragma is not certain, and the configured source is added: `benchmarks/jsx/src/react-jsx/tsconfig.json` sets `jsx` only, so `react`, at the first JSX element (line 5). `pnpm-lock.yaml` does not know `react`: a ⊥ lookup. |
| 31 | `f:benchmarks/jsx/src/react-jsx/page-nano.tsx` | `u:benchmarks/jsx/src/react-jsx/page-nano.tsx` | 1 | right | "line 1: JSX automatic runtime: nano-jsx is not in pnpm-lock.yaml" and the same for `react` at line 5, as 30. Since DECISIONS 47 each package also gives "benchmarks/jsx has its own lockfile". |
| 32 | `f:benchmarks/jsx/src/react-jsx/page-preact.tsx` | `u:benchmarks/jsx/src/react-jsx/page-preact.tsx` | 1 | right | Line 1's `/** @jsxImportSource preact **/` is not certain, as 30, so `preact` and `react` are both sources, and `pnpm-lock.yaml` knows neither. Four reasons, two of them for `benchmarks/jsx`'s own lockfile. |
| 33 | `f:benchmarks/jsx/src/react-jsx/page-react.tsx` | `p:npm:node_modules/react` | 1 | right | Line 1's `/** @jsxImportSource react **/` names `react`, which is also the configured default, as 30. A ⊥ lookup. |
| 34 | `f:benchmarks/jsx/src/react-jsx/preact.ts` | `p:npm:node_modules/preact-render-to-string` | 1 | right | Line 1, as 25. |
| 35 | `f:benchmarks/routers-deno/src/bench.mts` | `c:benchmarks/routers-deno/src` | 1 | right | Its own config hub. Its `npm:` imports are virtual modules and read no config. |
| 36 | `f:benchmarks/routers-deno/src/koa-tree-router.mts` | `u:benchmarks/routers-deno/src/koa-tree-router.mts` | 1 | right | Line 1 imports `npm:koa-tree-router`, Deno's npm specifier, which Trommel reads as a virtual module. |
| 37 | `f:benchmarks/routers/src/bench.mts` | `f:package.json` | 1 | right | Line 1 imports `mitata`. The workspace map is read from the root `package.json` and `pnpm-workspace.yaml`, so both are evidence of every bare import. |
| 38 | `f:benchmarks/routers/src/koa-router.mts` | `d:benchmarks/routers/__mocks__` | 1 | right | Line 1 imports `koa-router`. The importer's package directory is `benchmarks/routers`, as in 28. |
| 39 | `f:benchmarks/routers/src/koa-router.mts` | `g:workspaces` | 1 | right | Line 1, as 11. |
| 40 | `f:build/declaration-emit.test.ts` | `f:adapters/service-worker/src/types.ts` | 1 | right | Line 11, `new URL('..', import.meta.url)`, names the repository root, so the test depends on every file (DECISIONS 26). The test symlinks that directory into a temporary `node_modules/hono` (line 21) and runs tsc there (line 24). A precision cost (item 4). |
| 41 | `f:build/declaration-emit.test.ts` | `f:benchmarks/jsx/src/page.tsx` | 1 | right | As 40. |
| 42 | `f:build/declaration-emit.test.ts` | `f:src/http-exception.test.ts` | 1 | right | As 40. |
| 43 | `f:build/declaration-emit.test.ts` | `f:src/jsx/dom/server.ts` | 1 | right | As 40. |
| 44 | `f:build/declaration-emit.test.ts` | `g:glob:e01c54acc7332e20ea10cf20b7c0b0a88a9beec2ef30e3b2d96b29510c9b9f83` | 1 | right | Line 10, `new URL('./fixtures/declaration-emit', import.meta.url)`, names the fixture directory. The glob node holds `["build/fixtures/declaration-emit/**"]`. Line 11's URL names the root and has a glob node of its own. |
| 45 | `f:build/fixtures/declaration-emit/index.ts` | `f:dist/helper/testing/index.js` | 1 | right | Line 3 imports `hono/testing`. The file's package scope is the root's, whose `exports["./testing"]` names only `dist/` files (⊥). |
| 46 | `f:perf-measures/type-check/client.ts` | `r:src/client` | 1 | right | Line 1, `import { hc } from '../../src/client'`, a directory; the hub lands on `src/client/index.ts`. |
| 47 | `f:runtime-tests/bun/index.test.tsx` | `p:pnpm:hono@*` | 1 | right | The JSX automatic runtime: the file's own `tsconfig.json` sets `jsxImportSource: hono/jsx`, and its first JSX element is at line 114, so it imports `hono/jsx/jsx-runtime` and `hono/jsx/jsx-dev-runtime`. `hono` is the root's own name, so besides the root's files the import has the lockfile's lookup (DECISIONS 46). `runtime-tests/bun` has no `package.json`, and the root does not declare `hono`, so the lookup is the name node. A Bun test, not in the test set. |
| 48 | `f:runtime-tests/deno-jsx/jsx.test.tsx` | `p:npm:node_modules/@std/assert` | 1 | right | Line 2. `@std/assert` comes from Deno's import maps (`jsr:@std/assert`). `pnpm-lock.yaml` does not know it (⊥). A Deno test, not in the test set. |
| 49 | `f:runtime-tests/deno/middleware.test.tsx` | `g:workspaces` | 1 | right | Line 1 imports `@std/assert`, as 11. |
| 50 | `f:runtime-tests/deno/middleware.test.tsx` | `u:runtime-tests/deno/middleware.test.tsx` | 1 | right | As 48. |
| 51 | `f:runtime-tests/node/vitest.config.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest/config`, as 19. |
| 52 | `f:src/adapter/aws-lambda/types.ts` | `c:src/adapter/aws-lambda` | 1 | right | Its own config hub. `types.ts` is a module, not a declaration file, so it is lexed. |
| 53 | `f:src/adapter/service-worker/handler.ts` | `c:src/adapter/service-worker` | 1 | right | Its own config hub. |
| 54 | `f:src/client/types.test.ts` | `d:__mocks__` | 1 | right | Line 2 imports `vitest`, as 19. |
| 55 | `f:src/helper/ssg/ssg.ts` | `r:src/utils/mime` | 1 | right | Line 5, `import { getExtension } from '../../utils/mime'`. |
| 56 | `f:src/helper/streaming/sse.test.tsx` | `c:src/helper/streaming` | 1 | right | Its own config hub. |
| 57 | `f:src/helper/streaming/stream.ts` | `r:src/utils/stream` | 1 | right | Line 2, `import { StreamingApi } from '../../utils/stream'`. Line 1 is `import type`. |
| 58 | `f:src/http-exception.ts` | `c:src` | 1 | right | Its own config hub. |
| 59 | `f:src/jsx/dom/context.test.tsx` | `p:npm:node_modules/jsdom` | 1 | right | Line 2, `import { JSDOM } from 'jsdom'`. The root declares `jsdom: 22.1.0`. |
| 60 | `f:src/jsx/intrinsic-element/components.test.tsx` | `g:inputs.global` | 4 | right | A test of main. |
| 61 | `f:src/middleware/bearer-auth/index.test.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`, as 19. |
| 62 | `f:src/middleware/context-storage/index.test.ts` | `g:inputs.global` | 4 | right | A test of main. |
| 63 | `f:src/middleware/ip-restriction/index.ts` | `r:src/utils/ipaddr` | 1 | right | Line 10 starts `import { convertIPv4MappedIPv6ToIPv4, … } from '../../utils/ipaddr'`. Line 9's import of the same file is `import type`. |
| 64 | `f:src/middleware/jwk/index.test.ts` | `d:__mocks__` | 1 | right | Lines 1 and 2 import `msw` and `msw/node`, as 19. |
| 65 | `f:src/middleware/jwt/index.ts` | `r:src/middleware/jwt/jwt` | 1 | right | Line 3, `export { jwt, verifyWithJwks, verify, decode, sign } from './jwt'`, a runtime re-export. Lines 1 and 2 are type-only. |
| 66 | `f:src/middleware/logger/index.test.ts` | `r:src/hono` | 1 | right | Line 2, `import { Hono } from '../../hono'`. |
| 67 | `f:src/middleware/request-id/index.test.ts` | `r:src/middleware/request-id` | 1 | right | Line 1, `import { requestId } from '.'`: the directory, whose `index.ts` the hub finds. |
| 68 | `f:src/middleware/secure-headers/index.test.ts` | `g:inputs.global` | 4 | right | A test of main. |
| 69 | `f:src/router/linear-router/router.ts` | `r:src/utils/url` | 1 | right | Line 3, `import { checkOptionalParameter } from '../../utils/url'`. |
| 70 | `f:src/router/reg-exp-router/index.ts` | `c:src/router/reg-exp-router` | 1 | right | Its own config hub. |
| 71 | `f:src/types.test.ts` | `d:__mocks__` | 1 | right | Line 2 imports `vitest`, as 19. |
| 72 | `f:src/utils/jwt/jwa.ts` | `c:src/utils/jwt` | 1 | right | Its own config hub. |
| 73 | `f:src/utils/jwt/jws.ts` | `r:src/utils/encode` | 1 | right | Line 8, `import { decodeBase64 } from '../encode'`. |
| 74 | `g:inputs.global` | `f:adapters/bun/vite.config.ts` | 4 | right | It matches the default global input `**/{vite,vitest}.config.*`. No Vitest suite reads it (`adapters/bun` runs `bun test`): a precision cost (item 6). |
| 75 | `g:inputs.global` | `f:adapters/cloudflare-workers/vite.config.ts` | 4 | right | The default global input; the adapter's own Vitest config. |
| 76 | `g:inputs.global` | `f:adapters/lambda-edge/vite.config.ts` | 4 | right | As 75. |
| 77 | `g:inputs.global` | `f:adapters/service-worker/vite.config.ts` | 4 | right | As 75. |
| 78 | `g:inputs.global` | `f:adapters/vercel/vite.config.ts` | 4 | right | As 75. |
| 79 | `g:inputs.global` | `f:runtime-tests/node/vitest.config.ts` | 4 | right | The default global input; the node project's config. |
| 80 | `g:inputs.global` | `f:runtime-tests/workerd/vitest.config.ts` | 4 | right | The default global input; the workerd project's config. |
| 81 | `g:inputs.global` | `f:vite.config.ts` | 4 | right | The default global input. It configures `fmt`, `lint` and `pack`, and no test. |
| 82 | `g:inputs.global` | `f:vitest.config.ts` | 4 | right | The default global input; the root runner config. |
| 83 | `p:pnpm:#lockfile` | `p:pnpm:@bytecodealliance/wizer-linux-arm64@*` | 1 | right | The lockfile node links every name node (DECISIONS 45). `pnpm-lock.yaml` has two entries of the name, `10.0.0` and `7.0.5` (`:5703`, `:5706`), each an optional dependency of the `@bytecodealliance/wizer` of the same version. |
| 84 | `p:pnpm:#lockfile` | `p:pnpm:@bytecodealliance/wizer@*` | 1 | right | As 83. Two entries, `10.0.0` and `7.0.5` (`pnpm-lock.yaml:5727`, `:5736`). |
| 85 | `p:pnpm:@inquirer/type@*` | `p:pnpm:@inquirer/type@4.1.1(@types/node@24.13.6)` | 1 | right | A name node links every entry of its name. `pnpm-lock.yaml` has one, `'@inquirer/type@4.1.1(@types/node@24.13.6)'` (`:6362`). Before DECISIONS 45 a name node existed only where an unresolved reference or a peer pointed at it. |
| 86 | `p:pnpm:@rolldown/pluginutils@*` | `p:pnpm:@rolldown/pluginutils@1.0.1` | 1 | right | As 85. One entry, `'@rolldown/pluginutils@1.0.1': {}` (`pnpm-lock.yaml:6923`). |
| 87 | `p:pnpm:@vitest/browser@5.0.1(@voidzero-dev/vite-plus-core@1.0.0(@types/node@24.13.6)(esbuild@0.27.7)(publint@0.3.15)(typescript@6.0.3))(msw@2.15.0(@types/node@24.13.6)(typescript@6.0.3))(vitest@5.0.1)` | `p:pnpm:vitest@5.0.1(@types/node@24.13.6)(@vitest/browser-preview@5.0.1)(@vitest/coverage-v8@5.0.1)(@vitest/ui@5.0.1)(jsdom@22.1.0(supports-color@10.2.2))(msw@2.15.0(@types/node@24.13.6)(typescript@6.0.3))(vite@8.3.0(@types/node@24.13.6)(esbuild@0.27.7))` | 1 | right | Its snapshot (`pnpm-lock.yaml:7190`) gives `vitest` exactly that id under `dependencies`. |
| 88 | `p:pnpm:abab@*` | `p:pnpm:abab@2.0.6` | 1 | right | As 85. One entry, `abab@2.0.6: {}` (`pnpm-lock.yaml:7417`). |
| 89 | `p:pnpm:clipboardy@5.3.2` | `p:pnpm:is-wsl@3.1.1` | 1 | right | Its snapshot (`pnpm-lock.yaml:7646`) lists `is-wsl: 3.1.1`. |
| 90 | `p:pnpm:listr-update-renderer@0.5.0(listr@0.14.3)` | `p:pnpm:listr@0.14.3` | 1 | right | Its snapshot (`pnpm-lock.yaml:8569`) lists `listr: 0.14.3`. |
| 91 | `p:pnpm:vite-plus@*` | `p:pnpm:vite-plus@1.0.0(@types/node@24.13.6)(@vitest/coverage-v8@5.0.1)(@vitest/ui@5.0.1)(esbuild@0.27.7)(jsdom@22.1.0(supports-color@10.2.2))(msw@2.15.0(@types/node@24.13.6)(typescript@6.0.3))(publint@0.3.15)(typescript@6.0.3)` | 1 | right | The name node of `vite-plus`. The eight `adapters/*/vite.config.ts` import `vite-plus`, which no adapter declares, so they link to the name node, and it links to every entry of the name. The lockfile has one (`pnpm-lock.yaml:9748`). |
| 92 | `r:adapters/cloudflare-workers/src/utils` | `f:adapters/cloudflare-workers/src/utils.ts` | 1 | right | The bare path is not a file; of the extensions probed, only `.ts` exists. The hub records the others and the directory as absent. Imported as `./utils` by `serve-static.ts` and `utils.test.ts`. |
| 93 | `r:benchmarks/jsx/src/nano` | `f:benchmarks/jsx/src/nano.ts` | 1 | right | As 92; imported by `benchmark.ts`. |
| 94 | `r:build/dts-plugins` | `f:build/dts-plugins.ts` | 1 | right | As 92; imported by `vite.config.ts:5` and the eight adapter configs. |
| 95 | `r:src/adapter/bun/ssg` | `f:src/adapter/bun/ssg.ts` | 1 | right | As 92; imported by `src/adapter/bun/index.ts`. |
| 96 | `r:src/helper/ssg` | `f:src/helper/ssg/index.ts` | 1 | right | A directory with no `package.json`; `index.ts` is the one index file. Imported by `src/adapter/bun/ssg.ts`. |
| 97 | `r:src/jsx/dom/context` | `f:src/jsx/dom/context.ts` | 1 | right | As 92; four importers. |
| 98 | `r:src/jsx/dom/jsx-dev-runtime` | `f:src/jsx/dom/jsx-dev-runtime.ts` | 1 | right | As 92; imported by `src/jsx/dom/jsx-runtime.ts`. |
| 99 | `r:src/jsx/dom/server` | `f:src/jsx/dom/server.ts` | 1 | right | As 92; imported by `src/jsx/dom/server.test.tsx`. |
| 100 | `r:src/router/utils` | `f:src/router/utils.ts` | 1 | right | As 92. There is no `src/router/utils/` directory. |

## Uncertain causes

84 files are uncertain, with 152 reasons in nine classes. 34 files fall in two or more classes, most of them below a nested project, where each import gives one reason of the lockfile class and one of its project's. "Tests reaching" counts the tests that reach a file with a reason of the class; "By own imports" leaves out the edges of `g:inputs.global`, which here changes no count.

| Class (`summary.json` key) | Reasons | Files | Tests reaching | By own imports | Safe? |
|---|---|---|---|---|---|
| `<name> is unresolved (not found)` | 46 | 35 | 18 | 18 | Safe |
| `<name> is not in pnpm-lock.yaml` | 37 | 29 | 1 | 1 | Safe |
| `<name>: benchmarks/jsx has its own lockfile` | 20 | 14 | 1 | 1 | Safe |
| `<name>: benchmarks/routers has its own lockfile` | 15 | 11 | 1 | 1 | Safe |
| `JSX automatic runtime: <name> is not in pnpm-lock.yaml` | 13 | 11 | 5 | 5 | Safe |
| `<name> is unresolved (virtual module)` | 11 | 11 | 1 | 1 | Safe |
| `JSX automatic runtime: <name> is unresolved (not found)` | 4 | 2 | 1 | 1 | Safe |
| `a dynamic import with a non-literal specifier is unresolved (non-literal)` | 3 | 2 | 7 | 7 | Safe |
| `<name>: benchmarks/query-param has its own lockfile` | 3 | 3 | 1 | 1 | Safe |

`<name>` stands for a specifier, or in the own-lockfile classes also a `p:` key: an import the engine adds below a nested project, such as the JSX runtime's `react`, gives the package's key (`p:npm:node_modules/react: benchmarks/jsx has its own lockfile`). The two `JSX automatic runtime` classes keep their prefix, so they are classes of their own (DECISIONS 44).

**28 of the 147 tests reach an uncertain file** and run on every plan: 17 adapter tests through the first class, 6 through the non-literal class, 4 through the JSX `react` class, and `build/declaration-emit.test.ts`, which reaches all 84 uncertain files (Precision costs, item 4). All nine classes are safe for one reason: an uncertain file is a seed of every plan, so every test that reaches it runs.

**`<name> is unresolved (not found)`: self-imports into `dist/`.**
- **What:** 43 imports of `hono` and its subpaths in 34 files under `adapters/*`, and 3 in `build/fixtures/declaration-emit/index.ts`. Each goes through the workspace link (`adapters/*` declare `"hono": "workspace:*"`, locked `link:../..`) or the root's own name to the root `package.json`, whose `exports` name only `./dist/…` files for `import` and `require`. `types` is skipped, and `dist/` is build output, not in git. Each target is a ⊥ file node, and the import is unresolved.
- **Why:** an unresolved import may load anything. At run time CI runs `pnpm run build` before `test:adapters` (`ci-adapters.yml`), and Vitest loads `dist/`. Since DECISIONS 46 each import also has the lockfile's lookup edge (sample 17).
- **Tests:** 17 of the 19 adapter tests in the set: all of `@hono/aws-lambda` (5), `@hono/deno` (2), `@hono/lambda-edge` (3), `@hono/netlify` (1), `@hono/service-worker` (1) and `@hono/vercel` (2), and 3 of `@hono/cloudflare-workers`'s 5. It does not force `adapters/cloudflare-workers/src/utils.test.ts` and `adapters/cloudflare-workers/test/websocket.test.ts`. Plus `build/declaration-emit.test.ts`.

**`<name> is not in pnpm-lock.yaml`: packages of other lockfiles.**
- **What:** 33 imports in 25 files under `benchmarks/` (`fetch` 1, `jsx` 8, `query-param` 3, `routers` 11, `utils` 2), and `@std/assert` in 4 Deno tests (`runtime-tests/deno/{hono,stream}.test.ts`, `runtime-tests/deno/middleware.test.tsx`, `runtime-tests/deno-jsx/jsx.test.tsx`).
- **Why:** the benchmark packages are no pnpm workspace members. Their dependencies come from lockfiles of their own or from none (`benchmarks/fetch`, `benchmarks/utils`), and Trommel reads only the root lockfile. `@std/assert` comes from Deno's import maps. An import of a name the lockfile does not know may load anything.
- **Tests:** none in the set imports these files. Only `build/declaration-emit.test.ts` reaches them.

**The three own-lockfile classes: nested project lockfiles (DECISIONS 47).**
- **What:** `benchmarks/jsx/yarn.lock`, `benchmarks/query-param/package-lock.json` and `bun.lockb`, and `benchmarks/routers/bun.lock` make those three directories nested projects: none is the root or a workspace member (`git ls-tree -r --name-only 75ff8e3 | grep -E '(^|/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$'` lists these four and the root's `pnpm-lock.yaml`). Every bare import below them, 38 reasons in 28 files, is uncertain, and each file depends on its project's lockfiles. 8 of those reasons name a `p:` key, for a package that the JSX runtime adds.
- **Why:** an install in such a directory loads its own copies, which the root lockfile does not describe. Each of the 28 files also has a reason of another class.
- **Tests:** none in the set. Only `build/declaration-emit.test.ts` reaches them.

**`JSX automatic runtime: <name> is not in pnpm-lock.yaml`.**
- **What:** 13 reasons in 11 files. Four Vitest tests: `src/helper/ssg/plugins.test.tsx` (no JSX and no pragma, so the default `react`), `src/helper/streaming/sse.test.tsx` and `src/jsx/index.test.tsx` (pragmas after imports, at lines 2 and 13, so not certain), and `src/jsx/jsx-runtime.test.tsx` (`/** @jsxImportSource . **/`, not Babel's exact form). Six `benchmarks/jsx` files whose pragmas name `react`, `preact` or `nano-jsx`, or that take the default `react` (samples 30 to 33). And `runtime-tests/deno/middleware.test.tsx`.
- **Why:** the engine adds the configured source wherever the pragma is not certain, and `react` is not a root package. Where a runner config names another source, Trommel cannot tell before M2, so only uncertainty is sound.
- **Tests:** the four Vitest tests above, each forced by itself, and `build/declaration-emit.test.ts`. A precision cost (item 3): oxc loads `src/jsx`'s runtime for the three files with JSX, through the pragma or main's `importSource`, and adds nothing to `plugins.test.tsx`.

**`<name> is unresolved (virtual module)`: Bun and Deno specifiers.**
- **What:** `bun:test` in 5 Bun tests (`adapters/bun/src/{conninfo,server,websocket}.test.ts`, `adapters/bun/test/index.test.ts`, `runtime-tests/bun/color.test.ts`), and Deno's `npm:` specifiers in 6 files of `benchmarks/routers-deno/src/`.
- **Why:** a scheme that no Node resolver knows is treated as a virtual module, which may load anything.
- **Tests:** none of these files is in the test set. Only `build/declaration-emit.test.ts` reaches them.

**`JSX automatic runtime: <name> is unresolved (not found)`.**
- **What:** `hono/jsx/jsx-runtime` and `hono/jsx/jsx-dev-runtime` in `build/fixtures/jsx-types/index.tsx` (JSX at line 13) and `runtime-tests/bun/index.test.tsx` (JSX at line 114). Each file's nearest `tsconfig.json` sets `jsxImportSource: hono/jsx`, and the root's `exports` name `dist/` files only.
- **Why:** as the first class.
- **Tests:** only `build/declaration-emit.test.ts`.

**`a dynamic import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** `src/utils/color.ts:48`, `await import(cfWorkers)`, where `cfWorkers` is the constant `'cloudflare:workers'` (line 40). And `benchmarks/fetch/bench.mts:27-28`, which import `${src}/index.ts` and `${src}/router/reg-exp-router/index.ts`, with `src` taken from `HONO_SRC` or the URL of line 21.
- **Why:** a computed specifier may name any module.
- **Tests:** `src/utils/color.ts` forces 6: `src/helper/dev/index.test.ts`, `src/hono.test.ts`, `src/middleware/logger/index.test.ts`, `src/preset/quick.test.ts`, `src/preset/tiny.test.ts` and `src/utils/color.test.ts`. Plus `build/declaration-emit.test.ts`.

## Known-gap patterns

The five counts of spec §6, from `summary.json`'s `patterns`:

| Pattern | Count | Where it falls |
|---|---|---|
| `unlexedImports`: imports of `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet files | 0 | Nowhere: hono imports no such file (`git grep -n -E "(from\|import\|import\() *['\"][^'\"]+\.(vue\|svelte\|astro\|mdx\|css\|scss\|sass\|less\|styl)['\"]" 75ff8e3` finds nothing). |
| `fileLinks`: `file:` dependencies outside the workspace | 0 | Nowhere: no `package.json` has a `file:`, `link:` or `portal:` dependency (`git grep -n -E '"(file\|link\|portal):' 75ff8e3 -- '*package.json'` finds nothing). |
| `createRequireSites` | 2 | `build/declaration-emit.test.ts:9` and `build/jsx-types.test.ts:6`, both `createRequire(import.meta.url).resolve('typescript/bin/tsc')`. Each is a `require-resolve` record with an edge to `p:npm:node_modules/typescript`. The coarse rule makes neither file uncertain. Finding 3. |
| `globBars`: `import.meta.glob` patterns containing `\|` | 0 | Nowhere: hono has no `import.meta.glob` (`git grep -n 'import\.meta\.glob' 75ff8e3` finds nothing). |
| `shadowedWorkspaces` | 1 | `hono`: the root package and a workspace member, also installed as `hono@4.13.9`, the peer of the root devDependency `@hono/node-server`. Since DECISIONS 46 each bare import of `hono` has the lockfile's lookup edge, so the count marks no gap. Finding 2. |

**The other gaps of M1's fix list (HANDOFF §8), none open:**
- **`require` as a value** (DECISIONS 52): none on this pin. `git grep -n -w require 75ff8e3` over every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` file gives 20 lines, none in a declaration file. Each is a call (`adapters/aws-lambda/test/mock.ts:15`, `require('stream')`), a method call (`src/jsx/context.ts:53`, `mainModule?.require?.('node:async_hooks')`, a builtin), a type or an object key (`src/jsx/context.ts:43`, `src/jsx/context-isolation.test.ts:146`, `vite.config.ts:168`), a comment or a string. No file has a `require` reason (`summary.json`'s `causes` has none).
- **The JSX automatic runtime** (DECISIONS 44): 26 files carry a pragma (`git grep -l @jsxImportSource 75ff8e3`), and each `.tsx` file now imports its sources. Finding 1.
- **Nested project lockfiles** (DECISIONS 47): three projects, under `benchmarks/` (Uncertain causes).
- **Phantom dependencies** (DECISIONS 45): `p:pnpm:#lockfile` links every name node of `pnpm-lock.yaml`, and 147 of 147 tests reach it.

**Limits that still apply here:**
- **Suspended to M2** (HANDOFF §10 item 19, DECISIONS 59). A third-party package that requires a workspace name it does not declare loads repository files with no edge: the names here are `hono` and the eight `@hono/*` members. Installed packages' code is not in git, so no command at the pin can find such a require. The two other suspended gaps, Sass or Less load paths and undeclared aliases, do not occur (Runner aliases).
- **Would-skips by design:** the three tests of Finding 4 hand a repository path to a tool. They are live and unproven.
- **Every would-skip is unproven** until M2's records: anything a test reads through `fs` is invisible statically (HANDOFF §11).

## Precision costs for M4

Ordered by the tests a cost makes run on every plan, then by the tests one edit reruns. Items 5 and 6 tie at 147 tests; the inputs that trigger each decide their order.

1. **Self-imports through `exports` into `dist/`: 17 tests on every plan.**
   - 46 imports in 35 files are unresolved (Uncertain causes, first class), so 17 of the 19 adapter tests always run.
   - Resolving them needs the build's mapping from `dist/` back to `src/` (the `pack` blocks of the root and adapter `vite.config.ts`, with `unbundle: true`), which no file Trommel reads states.
2. **`src/utils/color.ts:48`, `import(cfWorkers)`: 6 tests on every plan.**
   - Reading the same-file constant would give `cloudflare:workers`, a virtual module, uncertain too. Both readings need work before these 6 tests can skip.
3. **The JSX runtime's configured source where oxc reads the pragma: 4 tests on every plan.**
   - `src/helper/ssg/plugins.test.tsx`, `src/helper/streaming/sse.test.tsx`, `src/jsx/index.test.tsx` and `src/jsx/jsx-runtime.test.tsx` (Uncertain causes). Reading the runner's transformer in M2 would narrow it (DECISIONS 44).
4. **`build/declaration-emit.test.ts:11`, `new URL('..', import.meta.url)`: 1 test on every plan, and on an edit to any file.**
   - The URL names the repository root, so the test depends on all 586 files (DECISIONS 26) and reaches all 84 uncertain files.
   - What it reads is the root `package.json`, `dist/types` (built from `src/`) and its fixture.
   - It also takes away DECISIONS 29's backstop on hono (Finding 4).
5. **The lockfile node: all 147 tests on any change to the resolved `pnpm-lock.yaml`.**
   - Every test reaches `p:pnpm:#lockfile` (DECISIONS 45), 36 through their own imports and the rest through the runner configs of `g:inputs.global`. Any entry of the lockfile triggers it.
   - Under DECISIONS 29 nearly every real bump ran everything already (HANDOFF §10 item 18). M2's records narrow it.
6. **The default global inputs: all 147 tests on an edit to any of 14 files.**
   - `package.json` and the 13 `**/{vite,vitest}.config.*` files are inputs of every test. Of the 13, `adapters/bun/vite.config.ts` configures no Vitest run, the root `vite.config.ts` has no `test` block, and each other adapter's config configures only its own tests.
   - A version bump in the root `package.json` reruns every test (HANDOFF §11).
   - A golden config cannot narrow these: `rulesOf` (`packages/cli/src/config.ts`) adds the defaults to the config's own.
7. **A file depends on its whole nearest `package.json`: 2 tests beyond item 1.**
   - A version bump in an adapter's `package.json` reruns all of that adapter's tests. That adds the two `@hono/cloudflare-workers` tests that item 1 does not force.
8. **Uncertain files that no test needs: 0 tests beyond item 4.**
   - 57 of the 84 uncertain files: 37 under `benchmarks/`, 7 in `adapters/bun`, 4 in `adapters/deno` (its Deno tests and the two sources only they import), 6 under `runtime-tests/`, 2 under `build/fixtures` and `adapters/cloudflare-workers/test/worker.ts`. Only item 4's test reaches them.
9. **Package `__mocks__` probes: 0 tests today.**
   - Every bare import of a package depends on the root `__mocks__` listing and on its own package directory's. hono has neither (Runner aliases). A `__mocks__` directory added at the root would rerun every importer of a package.
10. **The coarse `createRequire` rule (DECISIONS 41): 0 files on hono.**
    - `git grep -n -w createRequire 75ff8e3` finds 4 lines, in the two tests of Known-gap patterns, an import and a chained call in each. No uncertain reason names `createRequire`.

## Findings

### 1. Imports added by the JSX automatic runtime were invisible (found by Task 10's final review)

- **What:** Vitest's transform adds an import of `<source>/jsx-dev-runtime` to every file with JSX. 21 of the 22 `src/**/*.test.tsx` files carry a `@jsxImportSource` pragma that names `src/jsx` relative to the file, such as `/** @jsxImportSource ../../jsx */` at `src/helper/css/index.test.tsx:1`. The 22nd, `src/helper/ssg/plugins.test.tsx`, has no JSX. So Vitest loads `src/jsx/jsx-dev-runtime.ts` for each of the 21. One of them, `src/helper/css/common.case.test.tsx`, is excluded by main and imported by two tests.
- **Where:** before the fix, a plan from the golden commit to an edit of `src/jsx/jsx-dev-runtime.ts` selected 25 of 147 tests and skipped 19 of the 20 pragma tests in the map. Now it skips none: 21 tests reach the file (Runner aliases).
- **Why unsafe:** a runtime import that the lexer missed without marking the file uncertain (spec §2). No oracle sees it.
- **The planned fix:** HANDOFF §8 item 7, the JSX automatic runtime (DECISIONS 44).
- **Status:** `fixed in a236bb6` (DECISIONS 44).

### 2. `hono` is both a workspace and an installed package (M6, probe 6)

- **What:** `hono` is the root package's name and a pnpm workspace member (`pnpm-workspace.yaml` lists `.`). `pnpm-lock.yaml` also installs `hono@4.13.9` (`:3850`), as the peer of the root devDependency `@hono/node-server` (`@hono/node-server@2.1.1(hono@4.13.9)`). `patterns.shadowedWorkspaces` counts it.
- **Where:** no import on this pin went through the installed copy. The 43 bare imports in `adapters/*` are declared `workspace:*` and locked `link:../..`, and the 3 in `build/fixtures/declaration-emit/index.ts` are self-references from the root's own scope. So no hono test could skip. The oracle links every member repository-wide, so it could not show such a case anyway.
- **Why unsafe in general:** a workspace name won even where a nearer installed copy shadows it for the importer: a wrong target (spec §2).
- **The planned fix:** HANDOFF §8 item 3, spec §8.1's "A workspace package shadowed by a nearer installed copy" (DECISIONS 46).
- **Status:** `fixed in 30ccdbe` (DECISIONS 46). Each bare import of `hono` keeps its edges to the root's files and also has the edge of `locate`'s answer: the importer's link lookup in `adapters/*` (sample 17), else the name node `p:pnpm:hono@*` (sample 47).

### 3. `createRequire` not bound to `require` (M6, probe 7)

- **What:** `build/declaration-emit.test.ts:9` and `build/jsx-types.test.ts:6` call `createRequire(import.meta.url).resolve('typescript/bin/tsc')`.
- **Where:** before DECISIONS 41 this gave no record, so a TypeScript bump did not select either test (spec §5).
- **Why unsafe:** a runtime import that the lexer missed without marking the file uncertain (spec §2).
- **The planned fix:** spec §8.1's `createRequire` under another name.
- **Status:** `fixed in fa858af and 90488ea` (DECISIONS 41). Each site is a `require-resolve` record of `typescript/bin/tsc`, each test has an edge to `p:npm:node_modules/typescript`, and the check compares both sites with no disagreement.

### 4. Tests that hand a repository path to a tool at run time

- **What:**
  - `runtime-tests/workerd/index.test.ts:8` and `:44` call `unstable_dev('./runtime-tests/workerd/index.ts', …)`. wrangler bundles that file, which imports `src/helper/adapter`, `src/hono` and `src/utils/color`. The test imports only `wrangler` and reaches none of them in the map.
  - `adapters/cloudflare-workers/test/websocket.test.ts:8` calls `unstable_dev('./test/worker.ts', …)`. `test/worker.ts` imports `hono` and is uncertain, but the test does not reach it.
  - `build/jsx-types.test.ts:12` runs tsc on `build/fixtures/jsx-types/tsconfig.json` (the URL at line 7). tsc reads `index.tsx` beside it, and the declarations of `hono/jsx` in `dist/types`, built from `src/jsx`. The map has the URL's edges to the fixture directory only.
  - `build/declaration-emit.test.ts` does the same with its fixture and `dist/types`. It reaches every file (Precision costs, item 4) and always runs.
- **Where:** the first three tests. None of them reaches an uncertain file.
- **Why not blocking M1:** a path handed to a tool at run time is none of the import kinds the engine models. Like a fixture read through `fs`, what static analysis cannot see by design does not block M1 (spec §2).
- **Live today:** nothing forces the three tests, so their would-skips are live and unproven.
- **Worth knowing:** DECISIONS 29's backstop does not catch these on hono. `build/declaration-emit.test.ts:11` makes every file a node that one test reaches, and its glob matches every added file, so no changed or added file is ever unreached. Without that line, an edit to `runtime-tests/workerd/index.ts`, which no other test reaches, would be an unmapped input and escalate the root package.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it
