# honojs/hono: review (first pass)

- **Pin:** commit `75ff8e3ea18485589816881c6278bc9783e56602`, tree `8b92624c4bf568f56ebf8b4532458432b40f7e6b`. The golden commit `4576c6860b096c2f2c79657f64bef98aa467b9f3` (tree `3470e395d0f048073645b100ebc5c0d262869239`) adds only `trommel.config.json`.
- **Engine:** `trommel-static-6`.
- **The map:** 586 files, 458 lexed, 147 tests, 3,047 nodes, 8,189 edges (8,028 static, 161 declared), 84 uncertain files, 28 tests that reach one.
- **The check:** 374 files, 0 unparsed, 770 sites, 3,063 resolutions, 0 disagreements. `accepted.json` is empty.
- **Who:** the builder wrote this first pass on 2026-11-24. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **Corrected on 2026-12-06:** Runner aliases now lists all seven Deno import maps, not six, and Known-gap patterns says which 21 files the JSX count covers. An outside review of the six first passes found the second error; the first turned up while it was checked at the pin. Each claim that something is absent now names the command that found nothing. This review was written before that rule bound the six; every claim held when re-run.
- **Corrected on 2026-12-07:** Finding 1 is fixed (DECISIONS 44). The map now has 2,177 nodes, 5,100 edges (4,939 static), 84 uncertain files and 28 tests that reach one; the check compares 374 files, 770 sites and 3,063 resolutions. Finding 1 says where the 12 new uncertain files come from. The first-pass numbers above and below are left as they were.
- **Corrected on 2026-12-07:** the lockfile node of DECISIONS 45 moved the engine to `trommel-static-6`. `summary.json` now has 3,031 nodes (2,002 `p:`), 7,999 edges (7,838 static) and a SMAP file of 165,615 bytes; apart from the map's hashes and the sample, nothing else in it moved. 5 of the 100 sampled edges are new, each right by construction: 2 from the lockfile node to a name node, 3 from a name node, now in the map, to an entry of that name. The sample numbers below are those of the `trommel-static-5` summary, at `e0afef9`.
- **Corrected on 2026-12-10:** nested project lockfiles (DECISIONS 47): the 22 files below `benchmarks/jsx`, `benchmarks/query-param` and `benchmarks/routers`, each a project with its own lockfile and already uncertain, gain the reason `<name>: <dir> has its own lockfile`, and an edge to that lockfile. Nothing else in `summary.json` moved.
- **Corrected on 2026-12-07:** Finding 2 is fixed (DECISIONS 46, engine `trommel-static-6`): every bare import of `hono` also has the edge of the lockfile's lookup. The 34 importers in `adapters/*` gain an edge to their own link lookup, and the root's scope gains one to the name node `p:pnpm:hono@*`, which depends on `hono@4.13.9`. The engine and map counts in this header are still the first pass's: with the fix the map has 2,162 nodes and 5,014 edges (4,853 static).
- **Corrected on 2026-12-11:** DECISIONS 45 to 50 merged together on `fix/handoff8-combined`, onto `main` at `0b64b83` (which has DECISIONS 44), in merge commits `3708c16`, `52ffb52` and `bd5756f`, with `756c64e` for the imports the engine adds below a nested project. The engine is `trommel-static-6`, one bump for all of them, and the header lines above follow this `summary.json`. Against `main`: static edges 4,939 → 8,028, `p:` nodes 1,132 → 2,002, uncertain files 84 → 84; the tests that reach an uncertain file stay 28. The numbers in the corrections above are each fix's own, on its own branch.
- **How:** every source was read at the pin with `git -C .trommel/golden/honojs__hono show 75ff8e3:<path>`. A scratch script rebuilt the map through the CLI (same SHA-256 as `summary.json`), then re-ran the lexer and the resolver on each importer to find the import line behind each edge. Lockfile edges were read in `pnpm-lock.yaml`.

## Config

**The inclusion rule** (the same for all six): the suites of the root runner config and of each workspace's `test` script, Vitest and Jest only, minus type tests.

**The runner.** Vitest 5.0.1 (root devDependency `vitest: 5.0.1`), run through vite-plus 1.0.0. The root `test` script is `tsc -p tsconfig.spec.json && vp test --run`. Each adapter's is `tsc -p tsconfig.json && vp test --run`, except `adapters/bun`'s, which is `tsc -p tsconfig.json && bun test`. The `tsc` steps are type checks, not suites. vite-plus is not in git, so the Vitest 5 defaults are assumed to hold under it.

**Where the projects come from.**
- The root `vitest.config.ts` sets `test.projects`. Its glob `./runtime-tests/*/vitest.config.ts` matches fastly, node and workerd; `runtime-tests/bun`, `runtime-tests/deno` and `runtime-tests/deno-jsx` have no Vitest config (`git ls-tree -r --name-only 75ff8e3 runtime-tests` lists a `vitest.config.ts` for the other three only). It also has three inline projects with `extends: true`. With `projects` set, the root runs no tests of its own.
- The root `vite.config.ts` has no `test` block.
- `pnpm-workspace.yaml` lists `.` and `adapters/*`. Seven of the eight adapters run Vitest through their `test` script, each with its own `vite.config.ts`.

**The projects.** Vitest 5's default include `**/*.{test,spec}.?(c|m)[jt]s?(x)` is written `**/*.{test,spec}.{js,ts,jsx,tsx,cjs,cts,mjs,mts,cjsx,ctsx,mjsx,mtsx}`. Its default exclude, `configDefaults.exclude`, is `**/node_modules/**` and `**/.git/**`.

| Project | Runner config | `root` | `include` | `exclude` | Tests | Reason |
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

The 9 files of the two jsx-runtime projects are among main's 125, so the map has 3 + 125 + 19 = 147 tests. Task 10 computed the set three ways (the runner's matching emulated, the oracle's matcher, Trommel's `discoverTests`) and got 147 each, and its final review recounted it. Counting the map's tests by directory gives the same.

**The environment.** No runner config here depends on it. The node project's `test.env.NAME` sets a variable for the tests and does not touch discovery.

**`inputs.global`:** none. No config sets `setupFiles` or `globalSetup` (`git grep -n -E "setupFiles|globalSetup" 75ff8e3` finds nothing), and every runner config already matches the default global input `**/{vite,vitest}.config.*`.

**Left out:**
- `adapters/bun` and `runtime-tests/bun`: Bun suites (`bun test`), which Trommel does not plan.
- `runtime-tests/deno`, `runtime-tests/deno-jsx` and `adapters/deno/test`: Deno suites (the root's and `@hono/deno`'s `test:deno`).
- `src/helper/css/common.case.test.tsx` and `src/router/common.case.test.ts`: main excludes `**/*.case.test.*`. Other tests import them as modules.
- `benchmarks/*` and `perf-measures/*`: no test runner. `git ls-tree -r --name-only 75ff8e3 benchmarks perf-measures | grep -E '\.(test|spec)\.|vitest|jest'` finds nothing. Of the five `benchmarks/*/package.json`, three have scripts, all of them `bench` scripts, and `perf-measures` has no `package.json`.
- Type tests: hono has none. No config enables `typecheck`, and there is no `*.test-d.ts` (`git grep -n -w typecheck 75ff8e3 -- '*.config.*'` and `git ls-tree -r --name-only 75ff8e3 | grep -E '\.test-d\.'` find nothing). The `src/**/types.test.ts` files are runtime tests that call `expectTypeOf`, and they are in.

## Runner aliases

**None.** This review read every runner config that Vitest reads for the golden config's projects, and the two it does not:
- `vitest.config.ts`: `test.globals`, `test.coverage`, `test.projects`; in the inline projects, `oxc.jsx` and `test.include`, `test.exclude` and `test.name`.
- `runtime-tests/fastly/vitest.config.ts`: `plugins: [fastlyCompute()]`, `test.globals`, `test.name`.
- `runtime-tests/node/vitest.config.ts`: `test.env`, `test.globals`, `test.name`.
- `runtime-tests/workerd/vitest.config.ts`: `test.globals`, `test.name`.
- `adapters/{aws-lambda,cloudflare-workers,deno,lambda-edge,netlify,service-worker,vercel}/vite.config.ts`: `pack` (the build) and `test.globals`; `@hono/deno` adds `test.include`.
- Not read by Vitest for these suites: the root `vite.config.ts` (`fmt`, `lint`, `pack`) and `adapters/bun/vite.config.ts` (`pack`).

None of them has a `resolve` key, `test.alias`, `test.deps` or `server.deps`. `git grep -n -E "alias|moduleNameMapper|conditions|mainFields|dedupe|resolve:" 75ff8e3 -- '*.config.*'` finds only the lint rule name `typescript/no-this-alias` at `vite.config.ts:294`. There is no Jest config, so no `moduleNameMapper` (`git ls-tree -r --name-only 75ff8e3 | grep -E '(^|/)jest\.config\.'` finds nothing). No tsconfig sets `paths` or `baseUrl` (Governing tsconfig), and neither the root's nor any adapter's `package.json` has an `imports` field (`git grep -n '"imports"' 75ff8e3 -- '*package.json'` finds nothing).

Three things change what a test loads without being runner aliases:
- **`oxc.jsx`** in `vitest.config.ts` sets `runtime: 'automatic'`, with `importSource: './src/jsx'` for main and jsx-runtime-default and `'./src/jsx/dom'` for jsx-runtime-dom. It adds an implicit import to every file with JSX. Each test file with JSX carries its own `@jsxImportSource` pragma. This is Finding 1.
- **The fastly plugin** `vite-plugin-fastly-js-compute` is an installed package (root devDependency `^0.4.2`, locked at 0.4.2), so any resolve hook it has is not in git. The fastly test imports `crypto` and four relative paths into `src/`. Every test reaches the plugin's `p:` node through `g:inputs.global` and `runtime-tests/fastly/vitest.config.ts`, so a change of the plugin reruns every test.
- **Deno's import maps** (`adapters/deno/deno.json`, `adapters/deno/test/deno.json`, `adapters/netlify/deno.json`, `runtime-tests/deno/deno.json` and the two `runtime-tests/deno-jsx/deno.*.json`) map `hono` and `@std/*` for Deno only. A seventh (2026-12-06), `benchmarks/routers-deno/deno.json`, maps only `npm/` to `https://unpkg.com/`, for a Deno benchmark (`git grep -l '"imports"' 75ff8e3 -- '*.json'` lists all seven). Vitest reads none of them: under Vitest, `adapters/deno/src/*.test.ts` load `hono` through the pnpm link, as Trommel resolves it.

## Governing tsconfig

Trommel reads only the nearest `tsconfig.json` (HANDOFF §11). Of the 458 lexed files:
- **342 are governed by the root `tsconfig.json`:** all of `src/`, `build/*.ts`, `vite.config.ts`, `vitest.config.ts`, `perf-measures/bundle-check`, `perf-measures/type-check` outside `scripts/`, `runtime-tests/deno`, `runtime-tests/deno-jsx`, and `benchmarks/{http-server,jsx-dom,query-param,routers-deno,utils}`. That file is a solution config: `"files": []` and 7 `references`, to `tsconfig.build.json`, `tsconfig.spec.json`, `perf-measures/type-check/scripts/tsconfig.json` and `runtime-tests/{bun,fastly,node,workerd}/tsconfig.json`.
- **116 have a nearer `tsconfig.json`:** the eight adapters (71), `benchmarks/fetch` (3), `benchmarks/jsx` (7), `benchmarks/jsx/src/react-jsx` (9), `benchmarks/routers` (13), the two `build/fixtures/*` (1 each), `perf-measures/type-check/scripts` (2) and `runtime-tests/{bun,fastly,node,workerd}` (2, 2, 2, 3).

**No `paths` anywhere.** None of the referenced configs sets `paths`, `baseUrl`, `rootDirs`, `customConditions` or `moduleSuffixes`. Nor does `tsconfig.base.json`, which most of them extend, nor any other JSON file at the pin (`git grep -n -E '"(paths|baseUrl|rootDirs|customConditions|moduleSuffixes)"' 75ff8e3 -- '*.json'` finds nothing). So reading only the nearest file changes no resolution here. The `include` lists that leave files out (`adapters/{deno,netlify,service-worker,vercel}` include only `src/**/*.ts`) cannot change one either.

**What the referenced configs do set:** `moduleResolution: Bundler` (`tsconfig.base.json`), `module`, `rootDir`, `types`, and, in `tsconfig.spec.json` and `runtime-tests/bun/tsconfig.json`, `jsx: react-jsx` with `jsxImportSource: hono/jsx`. The JSX settings bear on Finding 1, not on resolution.

## Sampled edges

The summary's 100 edges, in its order. Provenance 1 is static and 4 is declared. A ⊥ target is a path or name that does not exist, recorded so that its appearing changes the importer. The sample covers 11 strata (from-kind > to-kind), 9 or 10 edges each.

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
| 17 | `f:adapters/cloudflare-workers/src/websocket.ts` | `u:adapters/cloudflare-workers/src/websocket.ts` | 1 | right | Line 1 imports `hono/ws`. `exports["./ws"]` names only `dist/` files. |
| 18 | `f:adapters/lambda-edge/src/conninfo.test.ts` | `c:adapters/lambda-edge/src` | 1 | right | Its own directory's config hub. |
| 19 | `f:adapters/lambda-edge/src/handler.test.ts` | `d:__mocks__` | 1 | right | Line 5 imports `vitest`, a package. The resolver records the root `__mocks__` listing (absent, ⊥), where Jest finds a manual mock of a package without a `mock` call. |
| 20 | `f:adapters/vercel/src/handler.test.ts` | `u:adapters/vercel/src/handler.test.ts` | 1 | right | Line 1 imports `hono`, as in 13. |
| 21 | `f:adapters/vercel/vite.config.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vite-plus`, as in 19. |
| 22 | `f:benchmarks/fetch/bench.mts` | `f:src/helper/conninfo/index.ts` | 1 | right | Line 21, `new URL('../../src', import.meta.url)`, names the directory `src`, so the file depends on every file below it (DECISIONS 26). Lines 27 and 28 load `${src}/index.ts` and `${src}/router/reg-exp-router/index.ts` from it at run time. |
| 23 | `f:benchmarks/fetch/bench.mts` | `f:src/utils/stream.ts` | 1 | right | As 22. |
| 24 | `f:benchmarks/jsx/src/benchmark.ts` | `p:npm:node_modules/node-html-parser` | 1 | right | Line 2. `benchmarks/jsx` is no pnpm workspace member, and its `yarn.lock` is not a root lockfile, so `pnpm-lock.yaml` does not know the name: a ⊥ lookup, and the file is uncertain. |
| 25 | `f:benchmarks/jsx/src/nano.ts` | `p:npm:node_modules/nano-jsx` | 1 | right | Line 1, as 24. |
| 26 | `f:benchmarks/jsx/src/nano.ts` | `u:benchmarks/jsx/src/nano.ts` | 1 | right | "line 1: nano-jsx is not in pnpm-lock.yaml", as 24. |
| 27 | `f:benchmarks/jsx/src/react-jsx/benchmark.ts` | `d:benchmarks/jsx/__mocks__` | 1 | right | Lines 1 and 2 import packages. The importer's nearest `package.json` is `benchmarks/jsx`'s, so that directory's `__mocks__` is recorded with the root's. |
| 28 | `f:benchmarks/jsx/src/react-jsx/benchmark.ts` | `u:benchmarks/jsx/src/react-jsx/benchmark.ts` | 1 | right | `benchmark` and `node-html-parser` are unknown to `pnpm-lock.yaml`, as 24. |
| 29 | `f:benchmarks/jsx/src/react-jsx/preact.ts` | `p:npm:node_modules/preact-render-to-string` | 1 | right | Line 1, as 24. |
| 30 | `f:benchmarks/jsx/src/react.ts` | `p:npm:node_modules/react` | 1 | right | Line 1, as 24. |
| 31 | `f:benchmarks/routers-deno/src/bench.mts` | `c:benchmarks/routers-deno/src` | 1 | right | Its own config hub. Its `npm:` imports are virtual modules and read no config. |
| 32 | `f:benchmarks/routers-deno/src/koa-tree-router.mts` | `u:benchmarks/routers-deno/src/koa-tree-router.mts` | 1 | right | Line 1 imports `npm:koa-tree-router`, Deno's npm specifier, which Trommel reads as a virtual module. |
| 33 | `f:benchmarks/routers/src/bench.mts` | `f:package.json` | 1 | right | Line 1 imports `mitata`. The workspace map is read from the root `package.json` and `pnpm-workspace.yaml`, so both are evidence of every bare import. |
| 34 | `f:benchmarks/routers/src/koa-router.mts` | `d:benchmarks/routers/__mocks__` | 1 | right | Line 1 imports `koa-router`. The importer's package directory is `benchmarks/routers`, as in 27. |
| 35 | `f:benchmarks/routers/src/koa-router.mts` | `g:workspaces` | 1 | right | Line 1, as 11. |
| 36 | `f:build/declaration-emit.test.ts` | `f:adapters/service-worker/src/types.ts` | 1 | right | Line 11, `new URL('..', import.meta.url)`, names the repository root, so the test depends on every file (DECISIONS 26). The test symlinks that directory into a temporary `node_modules/hono` (line 21) and runs tsc there (line 24). A precision cost (item 3). |
| 37 | `f:build/declaration-emit.test.ts` | `f:benchmarks/jsx/src/page.tsx` | 1 | right | As 36. |
| 38 | `f:build/declaration-emit.test.ts` | `f:src/http-exception.test.ts` | 1 | right | As 36. |
| 39 | `f:build/declaration-emit.test.ts` | `f:src/jsx/dom/server.ts` | 1 | right | As 36. |
| 40 | `f:build/dts-plugins.ts` | `p:npm:node_modules/rolldown` | 1 | right | Lines 3 and 4 import `rolldown` and `rolldown/utils`. The root importer declares `rolldown: ^1.2.10`; the lookup's hash is `rolldown@1.2.10`. Line 5 is `import type`. |
| 41 | `f:build/fixtures/declaration-emit/index.ts` | `f:dist/helper/testing/index.js` | 1 | right | Line 3 imports `hono/testing`. The file's package scope is the root's, whose `exports["./testing"]` names only `dist/` files (⊥). |
| 42 | `f:perf-measures/type-check/client.ts` | `r:src/client` | 1 | right | Line 1, `import { hc } from '../../src/client'`, a directory; the hub lands on `src/client/index.ts`. |
| 43 | `f:runtime-tests/deno-jsx/jsx.test.tsx` | `p:npm:node_modules/@std/assert` | 1 | right | Line 2. `@std/assert` comes from Deno's import maps (`jsr:@std/assert`). `pnpm-lock.yaml` does not know it (⊥). A Deno test, not in the test set. |
| 44 | `f:runtime-tests/deno/middleware.test.tsx` | `g:workspaces` | 1 | right | Line 1 imports `@std/assert`, as 11. |
| 45 | `f:runtime-tests/deno/middleware.test.tsx` | `u:runtime-tests/deno/middleware.test.tsx` | 1 | right | As 43. |
| 46 | `f:runtime-tests/deno/stream.test.ts` | `u:runtime-tests/deno/stream.test.ts` | 1 | right | Line 1 imports `@std/assert`, as 43. |
| 47 | `f:runtime-tests/node/vitest.config.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest/config`, as 19. |
| 48 | `f:src/adapter/aws-lambda/types.ts` | `c:src/adapter/aws-lambda` | 1 | right | Its own config hub. `types.ts` is a module, not a declaration file, so it is lexed. |
| 49 | `f:src/adapter/service-worker/handler.ts` | `c:src/adapter/service-worker` | 1 | right | Its own config hub. |
| 50 | `f:src/client/client.test.ts` | `p:npm:node_modules/vitest` | 1 | right | Line 6, `import { expectTypeOf, vi } from 'vitest'`, a runtime import. The root declares `vitest: 5.0.1`. |
| 51 | `f:src/client/types.test.ts` | `d:__mocks__` | 1 | right | Line 2 imports `vitest`, as 19. |
| 52 | `f:src/client/utils.test.ts` | `p:npm:node_modules/msw` | 1 | right | Lines 1 and 2 import `msw` and `msw/node`. The root declares `msw: ^2.6.0`, locked at `msw@2.15.0(…)`. |
| 53 | `f:src/helper/ssg/ssg.ts` | `r:src/utils/mime` | 1 | right | Line 5, `import { getExtension } from '../../utils/mime'`. |
| 54 | `f:src/helper/streaming/sse.test.tsx` | `c:src/helper/streaming` | 1 | right | Its own config hub. |
| 55 | `f:src/helper/streaming/stream.ts` | `r:src/utils/stream` | 1 | right | Line 2, `import { StreamingApi } from '../../utils/stream'`. Line 1 is `import type`. |
| 56 | `f:src/http-exception.ts` | `c:src` | 1 | right | Its own config hub. |
| 57 | `f:src/jsx/dom/context.test.tsx` | `p:npm:node_modules/jsdom` | 1 | right | Line 2, `import { JSDOM } from 'jsdom'`. The root declares `jsdom: 22.1.0`. |
| 58 | `f:src/jsx/index.test.tsx` | `g:inputs.global` | 4 | right | A test of main. |
| 59 | `f:src/jsx/intrinsic-element/components.test.tsx` | `g:inputs.global` | 4 | right | A test of main. |
| 60 | `f:src/middleware/bearer-auth/index.test.ts` | `d:__mocks__` | 1 | right | Line 1 imports `vitest`, as 19. |
| 61 | `f:src/middleware/context-storage/index.test.ts` | `g:inputs.global` | 4 | right | A test of main. |
| 62 | `f:src/middleware/ip-restriction/index.ts` | `r:src/utils/ipaddr` | 1 | right | Line 10 starts `import { convertIPv4MappedIPv6ToIPv4, … } from '../../utils/ipaddr'`. Line 9's import of the same file is `import type`. |
| 63 | `f:src/middleware/jwk/index.test.ts` | `d:__mocks__` | 1 | right | Lines 1 and 2 import `msw` and `msw/node`, as 19. |
| 64 | `f:src/middleware/jwt/index.ts` | `r:src/middleware/jwt/jwt` | 1 | right | Line 3, `export { jwt, verifyWithJwks, verify, decode, sign } from './jwt'`, a runtime re-export. Lines 1 and 2 are type-only. |
| 65 | `f:src/middleware/logger/index.test.ts` | `r:src/hono` | 1 | right | Line 2, `import { Hono } from '../../hono'`. |
| 66 | `f:src/middleware/method-override/index.test.ts` | `g:inputs.global` | 4 | right | A test of main. |
| 67 | `f:src/middleware/request-id/index.test.ts` | `r:src/middleware/request-id` | 1 | right | Line 1, `import { requestId } from '.'`: the directory, whose `index.ts` the hub finds. |
| 68 | `f:src/middleware/secure-headers/index.test.ts` | `g:inputs.global` | 4 | right | A test of main. |
| 69 | `f:src/router/linear-router/router.ts` | `r:src/utils/url` | 1 | right | Line 3, `import { checkOptionalParameter } from '../../utils/url'`. |
| 70 | `f:src/router/reg-exp-router/index.ts` | `c:src/router/reg-exp-router` | 1 | right | Its own config hub. |
| 71 | `f:src/types.test.ts` | `d:__mocks__` | 1 | right | Line 2 imports `vitest`, as 19. |
| 72 | `f:src/utils/jwt/jwa.ts` | `c:src/utils/jwt` | 1 | right | Its own config hub. |
| 73 | `f:src/utils/jwt/jws.ts` | `r:src/utils/encode` | 1 | right | Line 8, `import { decodeBase64 } from '../encode'`. |
| 74 | `g:inputs.global` | `f:adapters/bun/vite.config.ts` | 4 | right | It matches the default global input `**/{vite,vitest}.config.*`. No Vitest suite reads it (`adapters/bun` runs `bun test`): a precision cost (item 4). |
| 75 | `g:inputs.global` | `f:adapters/cloudflare-workers/vite.config.ts` | 4 | right | The default global input; the adapter's own Vitest config. |
| 76 | `g:inputs.global` | `f:adapters/lambda-edge/vite.config.ts` | 4 | right | As 75. |
| 77 | `g:inputs.global` | `f:adapters/service-worker/vite.config.ts` | 4 | right | As 75. |
| 78 | `g:inputs.global` | `f:adapters/vercel/vite.config.ts` | 4 | right | As 75. |
| 79 | `g:inputs.global` | `f:runtime-tests/node/vitest.config.ts` | 4 | right | The default global input; the node project's config. |
| 80 | `g:inputs.global` | `f:runtime-tests/workerd/vitest.config.ts` | 4 | right | The default global input; the workerd project's config. |
| 81 | `g:inputs.global` | `f:vite.config.ts` | 4 | right | The default global input. It configures `fmt`, `lint` and `pack`, and no test. |
| 82 | `g:inputs.global` | `f:vitest.config.ts` | 4 | right | The default global input; the root runner config. |
| 83 | `p:pnpm:@bytecodealliance/jco-transpile@0.14.0` | `p:pnpm:binaryen@130.0.0` | 1 | right | Its snapshot (`pnpm-lock.yaml:5644`) lists `binaryen: 130.0.0` under `dependencies`. |
| 84 | `p:pnpm:@inquirer/editor@5.3.3(@types/node@24.13.6)` | `p:pnpm:@types/node@24.13.6` | 1 | right | Its snapshot (`pnpm-lock.yaml:6277`) lists `'@types/node': 24.13.6` under `optionalDependencies`. |
| 85 | `p:pnpm:@vitest/browser@5.0.1(@voidzero-dev/vite-plus-core@1.0.0(@types/node@24.13.6)(esbuild@0.27.7)(publint@0.3.15)(typescript@6.0.3))(msw@2.15.0(@types/node@24.13.6)(typescript@6.0.3))(vitest@5.0.1)` | `p:pnpm:vitest@5.0.1(@types/node@24.13.6)(@vitest/browser-preview@5.0.1)(@vitest/coverage-v8@5.0.1)(@vitest/ui@5.0.1)(jsdom@22.1.0(supports-color@10.2.2))(msw@2.15.0(@types/node@24.13.6)(typescript@6.0.3))(vite@8.3.0(@types/node@24.13.6)(esbuild@0.27.7))` | 1 | right | Its snapshot (`pnpm-lock.yaml:7190`) gives `vitest` exactly that id under `dependencies`. |
| 86 | `p:pnpm:clipboardy@5.3.2` | `p:pnpm:is-wsl@3.1.1` | 1 | right | Its snapshot (`pnpm-lock.yaml:7646`) lists `is-wsl: 3.1.1`. |
| 87 | `p:pnpm:esbuild@0.27.7` | `p:pnpm:@esbuild/freebsd-arm64@0.27.7` | 1 | right | One of the 26 `optionalDependencies` in its snapshot (`pnpm-lock.yaml:7915`). Each platform package is an edge, installed or not. |
| 88 | `p:pnpm:listr-update-renderer@0.5.0(listr@0.14.3)` | `p:pnpm:listr@0.14.3` | 1 | right | Its snapshot (`pnpm-lock.yaml:8569`) lists `listr: 0.14.3`. |
| 89 | `p:pnpm:tough-cookie@4.1.4` | `p:pnpm:psl@1.15.0` | 1 | right | Its snapshot (`pnpm-lock.yaml:9591`) lists `psl: 1.15.0`. |
| 90 | `p:pnpm:vite-plus@*` | `p:pnpm:vite-plus@1.0.0(@types/node@24.13.6)(@vitest/coverage-v8@5.0.1)(@vitest/ui@5.0.1)(esbuild@0.27.7)(jsdom@22.1.0(supports-color@10.2.2))(msw@2.15.0(@types/node@24.13.6)(typescript@6.0.3))(publint@0.3.15)(typescript@6.0.3)` | 1 | right | The name node of `vite-plus`. The eight `adapters/*/vite.config.ts` import `vite-plus`, which no adapter declares, so they link to the name node, and it links to every entry of the name. The lockfile has one (`pnpm-lock.yaml:9748`). |
| 91 | `p:pnpm:vite@5.4.21(@types/node@24.13.6)(lightningcss@1.33.0)` | `p:pnpm:esbuild@0.21.5` | 1 | right | Its snapshot (`pnpm-lock.yaml:9803`) lists `esbuild: 0.21.5`. |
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

72 files are uncertain, with 97 reasons in four classes. Five files fall in two classes: `benchmarks/fetch/bench.mts`, and the four Bun tests under `adapters/bun`. "Tests reaching" counts the tests that reach a file with a reason of the class. "Alone" counts the tests whose uncertain files all have reasons of that class only.

| Class | Reasons | Files | Tests reaching | Alone | Safe? |
|---|---|---|---|---|---|
| `<name> is unresolved (not found)` | 46 | 35 | 18 | 17 | Safe |
| `<name> is not in pnpm-lock.yaml` | 37 | 29 | 1 | 0 | Safe |
| `<name> is unresolved (virtual module)` | 11 | 11 | 1 | 0 | Safe |
| `a dynamic import with a non-literal specifier is unresolved (non-literal)` | 3 | 2 | 7 | 6 | Safe |

**24 of the 147 tests reach an uncertain file** and run on every plan: 17 through the first class, 6 through the fourth, and `build/declaration-emit.test.ts`, which reaches all 72 (Precision costs, item 3). All four classes are safe for one reason: an uncertain file is a seed of every plan, so every test that reaches it runs.

**`<name> is unresolved (not found)`: self-imports into `dist/`.**
- **What:** 43 imports of `hono` and its subpaths in 34 files under `adapters/*`, and 3 in `build/fixtures/declaration-emit/index.ts`. Each goes through the workspace link (`adapters/*` declare `"hono": "workspace:*"`, locked `link:../..`) or the root's own name to the root `package.json`. Its `exports` name only `./dist/…` files for `import` and `require`. `types` is skipped, and `dist/` is build output, not in git. Each target is recorded as a ⊥ file node (22 of them), and the import is unresolved.
- **At run time:** CI runs `pnpm run build` before `test:adapters` (`ci-adapters.yml`), and Vitest loads `dist/`.
- **Tests:** 17 of the 19 adapter tests in the set: all of `@hono/aws-lambda` (5), `@hono/deno` (2), `@hono/lambda-edge` (3), `@hono/netlify` (1), `@hono/service-worker` (1) and `@hono/vercel` (2), and 3 of `@hono/cloudflare-workers`'s 5. The two it does not force are `adapters/cloudflare-workers/src/utils.test.ts` and `adapters/cloudflare-workers/test/websocket.test.ts`. Plus `build/declaration-emit.test.ts`.

**`<name> is not in pnpm-lock.yaml`: packages of other lockfiles.**
- **What:** 33 imports in 25 files under `benchmarks/` (`fetch` 1, `jsx` 8, `query-param` 3, `routers` 11, `utils` 2), and `@std/assert` in 4 Deno tests (`runtime-tests/deno/{hono,stream}.test.ts`, `runtime-tests/deno/middleware.test.tsx`, `runtime-tests/deno-jsx/jsx.test.tsx`).
- **Why:** the benchmark packages are no pnpm workspace members. Their dependencies come from lockfiles of their own (`benchmarks/jsx/yarn.lock`, `benchmarks/query-param/package-lock.json` and `bun.lockb`, `benchmarks/routers/bun.lock`) or from none (`benchmarks/fetch`, `benchmarks/utils`), and Trommel reads only root lockfiles (HANDOFF §11). `@std/assert` comes from Deno's import maps.
- **Tests:** none in the set imports these files. Only `build/declaration-emit.test.ts` reaches them.

**`<name> is unresolved (virtual module)`: Bun and Deno specifiers.**
- **What:** `bun:test` in 5 Bun tests (`adapters/bun/src/{conninfo,server,websocket}.test.ts`, `adapters/bun/test/index.test.ts`, `runtime-tests/bun/color.test.ts`), and Deno's `npm:` specifiers in 6 files of `benchmarks/routers-deno/src/`.
- **Tests:** none of these files is in the test set. Only `build/declaration-emit.test.ts` reaches them.

**`a dynamic import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** `src/utils/color.ts:48`, `await import(cfWorkers)`, where `cfWorkers` is the constant `'cloudflare:workers'` (line 40). And `benchmarks/fetch/bench.mts:27-28`, which import `${src}/index.ts` and `${src}/router/reg-exp-router/index.ts`, with `src` taken from `HONO_SRC` or the URL of line 21.
- **Tests:** `src/utils/color.ts` forces 6: `src/helper/dev/index.test.ts`, `src/hono.test.ts`, `src/middleware/logger/index.test.ts`, `src/preset/quick.test.ts`, `src/preset/tiny.test.ts` and `src/utils/color.test.ts`. Plus `build/declaration-emit.test.ts`.

## Known-gap patterns

The five counts of spec §6, from `summary.json`'s `patterns`:

| Pattern | Count | Where it falls |
|---|---|---|
| `unlexedImports`: imports of `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet files | 0 | Nowhere: hono imports no such file (`git grep -n -E "(from\|import\|import\() *['\"][^'\"]+\.(vue\|svelte\|astro\|mdx\|css\|scss\|sass\|less\|styl)['\"]" 75ff8e3` finds nothing). |
| `fileLinks`: `file:` dependencies outside the workspace | 0 | Nowhere: no `package.json` has a `file:` dependency (`git grep -n '"file:' 75ff8e3 -- '*package.json'` finds nothing). |
| `createRequireSites` | 2 | `build/declaration-emit.test.ts:9` and `build/jsx-types.test.ts:6`, both `createRequire(import.meta.url).resolve('typescript/bin/tsc')`. Since DECISIONS 41 each is a `require-resolve` record, and both tests have an edge to `p:npm:node_modules/typescript` (locked at `typescript@6.0.3`). The coarse rule makes neither uncertain: each names `createRequire` only in its import and in that chained call. Finding 3. |
| `globBars`: `import.meta.glob` patterns containing `\|` | 0 | Nowhere: hono has no `import.meta.glob` (`git grep -n 'import\.meta\.glob' 75ff8e3` finds nothing). |
| `shadowedWorkspaces` | 1 | `hono`: the root package and a workspace member, also installed as `hono@4.13.9`. No import on this pin goes through that copy. Finding 2, fixed by DECISIONS 46. |

Two more gaps on M1's fix list:
- **`require` as a value** (`const r = require; r('./x')`, `foo(require)`), which gives no record and no uncertainty: **none on this pin.** `git grep -n -w require 75ff8e3` over every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` file gives 20 lines, none in a declaration file. Each is a call (`adapters/aws-lambda/test/mock.ts:15`, `require('stream')`), a method call (`src/jsx/context.ts:53`, `mainModule?.require?.('node:async_hooks')`, a builtin), a type or an object key (`src/jsx/context.ts:43`, `src/jsx/context-isolation.test.ts:146`, `vite.config.ts:168`), a comment or a string.
- **The JSX automatic runtime:** present in the 21 `src/**/*.test.tsx` files that Vitest loads with a `@jsxImportSource` pragma. Finding 1. (Scope added 2026-12-06: `git grep -l @jsxImportSource 75ff8e3` lists 26 files. The other 5 are four `benchmarks/jsx/src/react-jsx/page-*.tsx` and `runtime-tests/deno-jsx/jsx.test.tsx`, which no Vitest suite here runs.)

## Precision costs for M4

Largest first: ordered by the tests a cost makes run on every plan, then by the tests one edit reruns.

1. **Self-imports through `exports` into `dist/`: 17 tests on every plan.**
   - 46 imports in 35 files are unresolved (Uncertain causes, first class), so 17 of the 19 adapter tests always run.
   - Resolving them needs the build's mapping from `dist/` back to `src/` (the `pack` blocks of the root and adapter `vite.config.ts`, with `unbundle: true`), which no file Trommel reads states.
   - HANDOFF §11 records this cost.
2. **`src/utils/color.ts:48`, `import(cfWorkers)`: 6 tests on every plan.**
   - Reading the same-file constant would give `cloudflare:workers`, which is a virtual module and uncertain too. Both readings need work before these 6 tests can skip.
3. **`build/declaration-emit.test.ts:11`, `new URL('..', import.meta.url)`: 1 test on every plan, and on any edit to any file.**
   - The URL names the repository root, so the test depends on all 586 files (DECISIONS 26) and reaches all 72 uncertain files.
   - What it reads is the root `package.json`, `dist/types` (built from `src/`) and its fixture.
   - It also takes away DECISIONS 29's backstop on hono (Finding 4).
4. **The default global inputs: all 147 tests on an edit to any of 14 files.**
   - `package.json` and the 13 `**/{vite,vitest}.config.*` files are inputs of every test. Of the 13, `adapters/bun/vite.config.ts` configures no Vitest run, the root `vite.config.ts` has no `test` block, and each other adapter's config configures only its own tests.
   - A version bump in the root `package.json` reruns every test (HANDOFF §11).
   - The configs carry their packages to every test too. Through the eight adapter configs, every test reaches `vite-plus`'s name node (sample 90), which changes when any copy of `vite-plus` or any package that depends on it changes (HANDOFF §11). Each such change reruns all 147.
   - A golden config cannot narrow these: `rulesOf` (`packages/cli/src/config.ts`) adds the defaults to the config's own.
5. **A file depends on its whole nearest `package.json`.**
   - A version bump in an adapter's `package.json` reruns all of that adapter's tests.
   - Today that adds 2 tests beyond item 1, the two `@hono/cloudflare-workers` tests it does not force.
6. **Uncertain files that no test needs: 0 tests beyond item 3.**
   - 48 reasons of the second and third classes, in 40 files under `benchmarks/`, `runtime-tests/{bun,deno,deno-jsx}` and `adapters/bun`.
   - Only item 3's test reaches them.
7. **Package `__mocks__` probes: 0 tests today.**
   - Every bare import of a package depends on the root `__mocks__` listing and on its own package directory's. hono has neither: `git ls-tree -r --name-only 75ff8e3 | grep __mocks__` finds nothing.
   - A `__mocks__` directory added at the root would rerun every importer of a package.
8. **The coarse `createRequire` rule (DECISIONS 41): 0 files on hono.**
   - `git grep -n -w createRequire 75ff8e3` finds 4 lines, in the two tests of Known-gap patterns. `build/declaration-emit.test.ts` imports it from `node:module` at line 3 and calls `createRequire(import.meta.url).resolve(…)` at line 9, and `build/jsx-types.test.ts` does the same at lines 2 and 6. DECISIONS 41 reads that call, and no uncertain reason names `createRequire` (Uncertain causes).

## Findings

### 1. Imports added by the JSX automatic runtime are invisible

- **What:** Vitest's transform adds an import of `<source>/jsx-dev-runtime` to every file with JSX. The three inline projects of the root `vitest.config.ts` set `oxc.jsx` to `runtime: 'automatic'`. 21 of the 22 `src/**/*.test.tsx` files carry a `@jsxImportSource` pragma that names `src/jsx` relative to the file, for example `/** @jsxImportSource ../../jsx */` at `src/helper/css/index.test.tsx:1` and `/** @jsxImportSource ../ */` at `src/jsx/dom/index.test.tsx:1`. The 22nd, `src/helper/ssg/plugins.test.tsx`, has no JSX. So Vitest loads `src/jsx/jsx-dev-runtime.ts` for each of the 21. One of them, `src/helper/css/common.case.test.tsx`, is excluded by main and imported by two tests.
- **Where it bites:** in the map, 2 tests reach `src/jsx/jsx-dev-runtime.ts`: `src/jsx/jsx-runtime.test.tsx`, through `./jsx-runtime`, and `build/declaration-emit.test.ts`. The other 19 test files that load it reach neither it nor an uncertain file, so an edit to it would skip all 19.
- **Why unsafe:** a runtime import that the lexer misses without marking the file uncertain (spec §2). The oracle does not see it either, so the check reports nothing, and there is no `accepted.json` entry.
- **The planned fix:** HANDOFF §8, the JSX automatic-runtime entry of M1's fix list, with a design of its own: tsconfig `jsx`/`jsxImportSource` and the `@jsxImportSource` pragma become implicit imports of `<source>/jsx-runtime` and `<source>/jsx-dev-runtime`.
  - On hono the pragma does all the work. The root `tsconfig.json` is a solution config with no `jsx`. `tsconfig.spec.json`'s `jsxImportSource: hono/jsx` is in no file's nearest `tsconfig.json`. The runner's `oxc.jsx.importSource` is not read before M2.
- **The fix (2026-12-07, DECISIONS 44).** Each pragma test now reaches `src/jsx/jsx-runtime.ts` and `src/jsx/jsx-dev-runtime.ts`. A plan from the golden commit to an edit of `src/jsx/jsx-dev-runtime.ts` selected 25 of 147 tests and skipped 19 of the 20 pragma tests in the map; it now selects 45 and skips none.
  - Two pragmas follow imports (`src/helper/streaming/sse.test.tsx:2`, `src/jsx/index.test.tsx:13`), where TypeScript does not read them, nor the oxc this repository installs (rolldown 1.2.19). `src/jsx/jsx-runtime.test.tsx:2` writes `/** @jsxImportSource . **/`, which Babel does not read. For these three, and for `src/helper/ssg/plugins.test.tsx` (no JSX, no pragma), the engine adds the configured source too: `react`, which `pnpm-lock.yaml` lacks, so each is uncertain and always runs. That is 4 more tests on every plan, a precision cost until M2 reads the runner's `oxc.jsx`.
  - The other 8 new uncertain files are no Vitest test's: six under `benchmarks/jsx`, whose `react`, `preact` and `nano-jsx` are not root packages, and `build/fixtures/jsx-types/index.tsx` and `runtime-tests/bun/index.test.tsx`, whose tsconfig names `hono/jsx`, exported from `dist/`.
- **Status:** `fixed in 043e9f0` (DECISIONS 44).

### 2. `hono` is both a workspace and an installed package (M6, probe 6)

- **What:** `hono` is the root package's name and a pnpm workspace member (`pnpm-workspace.yaml` lists `.`). `pnpm-lock.yaml` also installs `hono@4.13.9`, as the peer of the root devDependency `@hono/node-server` (`@hono/node-server@2.1.1(hono@4.13.9)`). `patterns.shadowedWorkspaces` counts it.
- **Where:** no import on this pin goes through the installed copy.
  - The 43 bare imports of `hono` and its subpaths in `adapters/*` are declared `workspace:*` and locked `link:../..`, so the root is their target, as Trommel has it.
  - The 3 in `build/fixtures/declaration-emit/index.ts` are self-references from the root's own scope.
  - So it can skip no hono test today. The oracle links every member repository-wide, so it could not show such a case as a disagreement anyway.
- **Why unsafe in general:** a workspace name wins even where a nearer installed copy shadows it for the importer (HANDOFF §11). That is a wrong target.
- **The planned fix:** §8.1, "A workspace package shadowed by a nearer installed copy".
- **Status:** `fixed in 0ac8ac4` (DECISIONS 46, corrected 2026-12-07). Each bare import of `hono` keeps its edges to the root's files and also has the edge of `locate`'s answer, so a copy nearer than the link would be in the map.

### 3. `createRequire` not bound to `require` (M6, probe 7)

- **What:** `build/declaration-emit.test.ts:9` and `build/jsx-types.test.ts:6` call `createRequire(import.meta.url).resolve('typescript/bin/tsc')`. Before DECISIONS 41 this gave no record, so a TypeScript bump did not select either test (spec §5).
- **Now:** each site is a `require-resolve` record of `typescript/bin/tsc`, and each test has an edge to `p:npm:node_modules/typescript`. The check compares both sites and finds no disagreement.
- **Status:** `fixed in fa858af and 90488ea` (DECISIONS 41).

### 4. Tests that hand a repository path to a tool at run time

- **What and where:**
  - `runtime-tests/workerd/index.test.ts:8` and `:44` call `unstable_dev('./runtime-tests/workerd/index.ts', …)`. wrangler bundles that file, which imports `src/helper/adapter`, `src/hono` and `src/utils/color`. The test imports only `wrangler` and reaches none of them in the map.
  - `adapters/cloudflare-workers/test/websocket.test.ts:8` calls `unstable_dev('./test/worker.ts', …)`. `test/worker.ts` imports `hono` and is uncertain, but the test does not reach it, so nothing forces the test.
  - `build/jsx-types.test.ts:12` runs tsc on `build/fixtures/jsx-types/tsconfig.json` (the URL at line 7). tsc reads `index.tsx` beside it, and the declarations of `hono/jsx` in `dist/types`, built from `src/jsx`. The map has the URL's edge to the tsconfig only.
  - `build/declaration-emit.test.ts` does the same with its fixture and `dist/types`. It reaches every file (Precision costs, item 3) and always runs.
- **Why not blocking M1:** a path handed to a tool at run time is none of the import kinds the engine models. Like a fixture read through `fs`, what static analysis cannot see by design does not block M1 (spec §2): each such skip is an unproven would-skip, and M2's records close it.
- **Live today:** on hono these three would-skips are live and unproven. None of the three tests reaches an uncertain file, so nothing forces them. vuejs/core's e2e and typescript-eslint's integration-tests differ: every test there reaches an uncertain file, so uncertainty hides their would-skips.
- **Worth knowing:** DECISIONS 29's backstop does not catch these on hono.
  - `build/declaration-emit.test.ts:11` makes every file a node that one test reaches, and its glob `g:glob:**` matches every added file, so no changed or added file is ever unreached.
  - Without that line, an edit to `runtime-tests/workerd/index.ts`, which no other test reaches, would be an unmapped input and escalate the root package.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it
