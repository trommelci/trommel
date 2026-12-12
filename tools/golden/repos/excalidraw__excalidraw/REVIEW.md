# excalidraw/excalidraw: review (final pass)

- **Pin:** commit `2c3dcc06ec807e81ab9437eceb1a8f7a3c590743`, tree `879e10749e4dbfb941b24e862f9ba000564ae803`. The golden commit `39d3f8ffe6beca5b14e5b593c59bad376be3da24` (tree `b6b6f0edb8412e501608035dc71a706ec7d938bf`) adds only `trommel.config.json`.
- **Engine:** `trommel-static-6`.
- **The map:** 1,343 files, 722 lexed, 154 tests, 4,548 nodes, 18,703 edges (18,540 static, 163 declared), 21 uncertain files, 154 tests that reach one.
- **The check:** 701 files, 0 unparsed, 4,175 sites, 12,433 resolutions, 0 disagreements. `accepted.json` is empty.
- **Who:** the builder wrote this final pass on 2026-12-11. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **How:**
  - This pass replaces the first pass of 2026-11-24 and its dated corrections of 2026-12-06 to 2026-12-11, which git keeps. The pin and the golden config did not move, so every source citation of the first pass still holds at the pin.
  - Every source was read at the pin with `git -C .trommel/golden/excalidraw__excalidraw show 2c3dcc0:<path>`, and every claim of absence below names its command, run at the pin.
  - A scratch script rebuilt the map of the golden commit through the CLI's `graph --rev`. Its SHA-256 equals `summary.json`'s `map.jsonSha256`. From that map it counted, for each uncertain class, the tests that reach a file of the class, once on the map and once with the edges of `g:inputs.global` left out.
  - For the runner aliases a second script took every import site that the check's own TypeScript scan (`tools/golden/src/oracle/sites.ts`) finds in the 722 lexed files, applied each alias as Vite does, and looked for the alias's file among what the importer reaches in the map: by a direct edge, or through one `r:` or `c:` hub.
  - A third script diffed the summary's sample against the first pass's table. 83 of the 100 edges were in it: their reasons are carried over, renumbered, and checked against the current map (each edge and provenance exists, and each reason that calls a file uncertain matches its `u:` node). The 17 new edges were read in the source and in `yarn.lock`.

## Config

**The inclusion rule** (the same for all six): the suites of the root runner config and of each workspace's `test` script, Vitest and Jest only, minus type tests.

**The runner.** Vitest 3.0.6 (root devDependency `vitest: 3.0.6`). The root `test` script is `yarn test:app`, and `test:app` is `vitest`. CI runs `yarn test:app` (`test.yml`) and `yarn test:coverage`, which is `vitest --coverage` on the same config (`test-coverage-pr.yml`). No workspace has a `test` script: not `excalidraw-app`, the seven `packages/*` or the two `examples/*`. The other `test:*` scripts are not suites: `test:typecheck` is `tsc`, `test:code` is eslint and `test:other` is prettier. Vitest 3 is not in git, so its defaults are taken from its documentation, as in Task 10.

**Where the project comes from.** `vitest.config.mts` at the root is the only runner config. It sets no `test.projects`, `include`, `exclude`, `dir` or `root`, and there is no `vitest.workspace.*`. `git ls-tree -r --name-only 2c3dcc0 | grep -E '(^|/)(vite|vitest|jest)\.config\.|vitest\.workspace'` lists only it and the three nested Vite configs below. Vitest takes `vitest.config.mts` over a `vite.config.*`, and the root has none. The three nested Vite configs (`excalidraw-app/vite.config.mts`, `examples/with-script-in-browser/vite.config.mts`, `scripts/stats/vite.config.mts`) configure dev servers and builds. No Vitest run reads them.

**The project.** Vitest 3's default include `**/*.{test,spec}.?(c|m)[jt]s?(x)` is written `**/*.{test,spec}.{js,ts,jsx,tsx,cjs,cts,mjs,mts,cjsx,ctsx,mjsx,mtsx}`.

| Project | Runner config | `root` | `include` | `exclude` | Tests | Reason |
|---|---|---|---|---|---|---|
| default | `vitest.config.mts` | the repository root | Vitest default | Vitest 1–3 default: `**/node_modules/**`, `**/dist/**`, `**/cypress/**`, `**/.{idea,git,cache,output,temp}/**`, `**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build,eslint,prettier}.config.*` | 154 | The config names no project and sets no include or exclude. |

The tree has exactly 154 files that the include matches, and the exclude removes none. `packages/excalidraw/components/Sidebar/siderbar.test.helpers.tsx` is not one of them: it ends in `.test.helpers.tsx`. By directory: `packages/excalidraw` 98, `packages/element` 32, `packages/math` 9, `packages/common` 7, `excalidraw-app` 5, `packages/utils` 3. Task 10 computed the set three ways (the runner's matching emulated, the oracle's matcher, Trommel's `discoverTests`) and got 154 each, and its final review recounted it.

**The environment.** No runner config here depends on it. Vite loads `.env.test` for mode `test`, and `setupTests.ts:24` reads its `VITE_DEBUG_DOM` to shorten error output. Neither touches discovery.

**`inputs.global: ["setupTests.ts"]`**, from `test.setupFiles: ["./setupTests.ts"]`, which runs before every test file. The default global input `**/vitest.{workspace,setup}.*` does not match its name. `vitest.config.mts`, `package.json` and the `.env*` files are default global inputs already. No config sets `globalSetup`.

**No `aliases`.** The golden config declares none (DECISIONS 49): every alias of `vitest.config.mts` is mirrored by a tsconfig `paths` entry, and every import site it matches lands on the alias's file (Runner aliases).

**Left out:** nothing the runner runs.
- Type tests: excalidraw has none. No config enables `typecheck`, and there is no `*.test-d.*` (`git grep -n -w typecheck 2c3dcc0 -- '*.config.*'` and `git ls-tree -r --name-only 2c3dcc0 | grep -E '\.test-d\.'` find nothing). `test:typecheck` is a `tsc` type check, not a suite.
- No other suite exists. `scripts/stats/perf.mjs` (`stats:perf`) drives Playwright as a benchmark, and `dev-docs` and `examples/*` have no tests.

## Runner aliases

**The runner config's `resolve.alias`:** 14 entries in `vitest.config.mts`, each `{ find: RegExp, replacement: path.resolve(__dirname, …) }`.
- Vite tries them in order, and the first whose `find` matches wins. It replaces only the matched part (`importee.replace(find, replacement)`).
- The subpath forms end in a lazy `(.*?)` with no `$`. They match the prefix alone, `$1` is empty, and the rest of the specifier stays: `@excalidraw/element/binding` becomes `<root>/packages/element/src/binding`.
- Vite then resolves that path with its default `resolve.extensions` (`.mjs`, `.js`, `.mts`, `.ts`, `.jsx`, `.tsx`, `.json`) and index files.

**Trommel's side.** Trommel reads no runner config before M2 (HANDOFF §11), and the golden config declares no `aliases`. It resolves these specifiers through `paths`, which mirror the aliases:
- the root `tsconfig.json`, with `baseUrl: "."`, for `excalidraw-app` and the root's own files;
- `packages/tsconfig.base.json`, with no `baseUrl`, so relative to `packages/`, for every file under `packages/*` through its package's `tsconfig.json` and `extends`.

Each of these specifiers is also a workspace name, so since DECISIONS 46 each import also has the lockfile's lookup edge, such as `p:npm:packages/excalidraw/node_modules/@excalidraw/common` (sample 44), and probes the member's `package.json` and its absent `dist/` targets. None of these is another existing module.

**The comparison.** The check's TypeScript scan finds 1,083 import sites in 406 of the 722 lexed files that an alias matches. Each was resolved as Vite would, and the file Vite lands on was looked for among what the importer reaches in the map.
- **All 1,076 sites outside `dev-docs` and `examples`:** the map has the file. 14 of them are in three files that are uncertain for other reasons (`actions/actionProperties.tsx`, `components/main-menu/DefaultItems.tsx` and `i18n.ts`), and those have the edges too.
- **The other 7** are in files that are uncertain because of these very imports (rows 5 and 6).
- **By governing tsconfig:** 941 sites are in `packages/*` files (the base's `paths`), 135 under the root `tsconfig.json` (134 in `excalidraw-app`, 1 in `setupTests.ts`), and 7 in `dev-docs` and `examples`. 1,072 are in files that some test reaches.

| # | `find` | Replacement | Sites | Static resolution | Verdict |
|---|---|---|---|---|---|
| 1 | `/^@excalidraw\/common$/` | `packages/common/src/index.ts` | 362 in 346 files: 357 imports, 1 re-export, 4 `vi.mock` | `paths` `@excalidraw/common`: the same file | same |
| 2 | `/^@excalidraw\/common\/(.*?)/` | `packages/common/src/$1` | 1: `@excalidraw/common/utility-types` at `packages/excalidraw/scene/export.ts:43` | `@excalidraw/common/*`: `packages/common/src/utility-types.ts` | same |
| 3 | `/^@excalidraw\/element$/` | `packages/element/src/index.ts` | 391 in 151 files: 377 imports, 14 re-exports | the same file | same |
| 4 | `/^@excalidraw\/element\/(.*?)/` | `packages/element/src/$1` | 7 in 6 files: `binding`, `bounds`, `frame`, `newElement`, `renderEnvironment` (2), `types` | `@excalidraw/element/*`: the same files | same |
| 5 | `/^@excalidraw\/excalidraw$/` | `packages/excalidraw/index.tsx` | 29 in 28 files | 25 through `paths` to the same file. The other 4 are in files whose tsconfigs have no such `paths`: unresolved, and the files are uncertain | same, or uncertain |
| 6 | `/^@excalidraw\/excalidraw\/(.*?)/` | `packages/excalidraw/$1` | 165 in 56 files, 52 specifiers | 162 through `@excalidraw/excalidraw/*` to the same files. The other 3 are `@excalidraw/excalidraw/index.css` in the same uncertain files | same, or uncertain |
| 7 | `/^@excalidraw\/math$/` | `packages/math/src/index.ts` | 111 in 109 files | the same file | same |
| 8 | `/^@excalidraw\/math\/(.*?)/` | `packages/math/src/$1` | 3 in 3 files: `curve`, `ellipse` (2) | `@excalidraw/math/*`: the same files | same |
| 9 | `/^@excalidraw\/utils$/` | `packages/utils/src/index.ts` | 2 in 2 files | the same file | same |
| 10 | `/^@excalidraw\/utils\/(.*?)/` | `packages/utils/src/$1` | 8 in 8 files: `shape` (3), and `test-utils` (5 side-effect imports) | `@excalidraw/utils/*`: the same files | same |
| 11 | `/^@excalidraw\/fractional-indexing$/` | `packages/fractional-indexing/src/index.ts` | 2 in 2 files | the same file | same |
| 12 | `/^@excalidraw\/fractional-indexing\/(.*?)/` | `packages/fractional-indexing/src/$1` | 0 | `@excalidraw/fractional-indexing/*`: the same directory | no site |
| 13 | `/^@excalidraw\/laser-pointer$/` | `packages/laser-pointer/src/index.ts` | 2 in 2 files | the same file | same |
| 14 | `/^@excalidraw\/laser-pointer\/(.*?)/` | `packages/laser-pointer/src/$1` | 0 | `@excalidraw/laser-pointer/*`: the same directory | no site |

**The 7 sites where the map lacks the alias's file:**
- `dev-docs/src/theme/ReactLiveScope/index.js:6` and `:10`, `examples/with-nextjs/src/excalidrawWrapper.tsx:2`, `:3` and `:5`, `examples/with-script-in-browser/index.tsx:4` and `examples/with-script-in-browser/utils.ts:1`.
- Their tsconfigs (`dev-docs/tsconfig.json`, `examples/with-nextjs/tsconfig.json`, `examples/with-script-in-browser/tsconfig.json`) map no `@excalidraw/*` name. So Trommel follows the workspace name to `packages/excalidraw/package.json`, whose `exports` name only `dist/` files for `.` and `./index.css`. Each import is `unresolved (not found)`, and each file is uncertain (Uncertain causes).
- No test reaches these files, and no Vitest run loads them. Next.js and the example's alias-free Vite config load the workspace's `dist/`, as Trommel's targets say, and Docusaurus loads the npm copy. For `@excalidraw/excalidraw/index.css` the alias would name `packages/excalidraw/index.css`, which does not exist.
- So each is marked uncertain, which is what §10 asks for when the static resolution cannot match the alias.

**Names under `@excalidraw/` that no alias matches.** `@excalidraw/mermaid-to-excalidraw` (6 sites) and `@excalidraw/random-username` (2) are installed packages (`yarn.lock:1484`, `:1498` and `:1503`). No alias and no `paths` entry matches them, so Vite and Trommel both take the package. Trommel's edge is to its `p:` node.

**The root `tsconfig.json`'s two extra `paths`,** `@excalidraw/excalidraw/common/*` → `packages/common/src/*` and `@excalidraw/excalidraw/element/*` → `packages/element/src/*`, have no alias. Vite would send `@excalidraw/excalidraw/common/x` to `packages/excalidraw/common/x`, which does not exist.
- Three imports use the `element/` prefix, all `import type` in `examples/with-script-in-browser`: `components/ExampleApp.tsx:13-16` (`@excalidraw/excalidraw/element/types`) and `initialData.tsx:1` and `:2` (`…/element/transform`, `…/element/types`). They are not runtime imports, and the root `paths` do not govern them: that package's own `tsconfig.json` has no `paths`.
- No runtime import, and no import from a file the root `tsconfig.json` governs, uses either prefix (`git grep -n -E "@excalidraw/excalidraw/(common|element)" 2c3dcc0` finds only these three, `packages/excalidraw/README.md` and the root `tsconfig.json` itself). So no resolution differs on this pin.
- An import of one from a root-governed file would land in `packages/common/src/` or `packages/element/src/` for Trommel and in `packages/excalidraw/common/` or `packages/excalidraw/element/` for Vite. That is the third gap suspended to M2 (HANDOFF §10 item 19, DECISIONS 49): an alias the golden config does not declare, on a specifier that also resolves without it. Declaring the 14 aliases would add Vite's target and keep the static one.

**The nested configs' aliases.**
- `excalidraw-app/vite.config.mts` has 12: the root's entries 1 to 11 and 13, with replacements written `../packages/…` from `excalidraw-app`, so the same files. It lacks entries 12 and 14, which have no site anywhere.
- `scripts/stats/vite.config.mts` merges the app's config (`mergeConfig`), so it has the same 12.
- `examples/with-script-in-browser/vite.config.mts` has none.
- They configure `yarn start`, `yarn build` and `yarn stats:bundle`, not a test run.

**Nothing else maps a specifier.**
- `vitest.config.mts` has no plugin, and no `test.alias`, `test.deps`, `server.deps`, `resolve.conditions`, `resolve.extensions`, `resolve.mainFields` or `resolve.dedupe`. Its `test` block sets `sequence`, `setupFiles`, `globals`, `environment: "jsdom"`, `hideSkippedTests` and `coverage`.
- `git grep -n -E "alias|moduleNameMapper|conditions|mainFields|dedupe|resolve:" 2c3dcc0 -- '*.config.*'` finds the two `resolve.alias` blocks and `dev-docs/docusaurus.config.js:161`, a Docusaurus webpack rule's `resolve: { fullySpecified: false }`.
- There is no Jest config, so no `moduleNameMapper` (the `git ls-tree` above lists no `jest.config.*`). No `package.json` has an `imports` field (`git grep -n '"imports"' 2c3dcc0 -- '*package.json'` finds nothing).
- No stylesheet load path or preprocessor option: `git grep -n -E 'preprocessorOptions|includePaths|loadPaths|additionalData' 2c3dcc0` finds nothing, and the only non-relative `@use`, `@import` or `@forward` in a stylesheet is Sass's built-in `sass:color`, in 5 files (`git grep -n -E '@(use|import|forward) +["'"'"'][^./]' 2c3dcc0 -- '*.scss' '*.css' '*.sass' '*.less'`).

Three things change what a test loads without being runner aliases:
- **`vi.mock`.** `setupTests.ts:35` mocks `@excalidraw/common` for every test, and `setupTests.ts:102` mocks `./packages/excalidraw/fonts/ExcalidrawFontFace` with `importOriginal`. Vitest resolves a mock's path through the same aliases. Trommel records each as a mock site with the same resolution: row 1 counts the 4 `vi.mock` sites of `@excalidraw/common`.
- **JSX.** With no plugin, Vite's esbuild transform takes `jsx: react-jsx` from each file's tsconfig and adds an import from `react`. Finding 1, fixed.
- **Stylesheets.** Vitest empties any stylesheet that `test.css` does not include. The config sets no `test.css`, and the default includes none. Finding 2, fixed.

## Governing tsconfig

Trommel reads only the nearest `tsconfig.json` (HANDOFF §11). Of the 722 lexed files:
- **631 are governed by their package's `packages/<pkg>/tsconfig.json`:** `packages/excalidraw` 482, `packages/element` 87, `packages/common` 26, `packages/math` 25, `packages/utils` 6, `packages/laser-pointer` 4, `packages/fractional-indexing` 1. Each extends `../tsconfig.base.json`, which holds the `paths` (Runner aliases).
- **68 by the root `tsconfig.json`:** 47 in `excalidraw-app`, and 21 outside its `include`: `setupTests.ts`, `vitest.config.mts`, `.lintstagedrc.js`, `public/service-worker.js` and 17 files under `scripts/`.
- **23 by the tsconfigs of `dev-docs` (10), `examples/with-nextjs` (5) and `examples/with-script-in-browser` (8).**

**No solution configs.** No tsconfig at the pin has `references` or `files`: `git grep -n -E '"(references|files)"' 2c3dcc0 -- '*tsconfig*.json'` finds nothing in the 12 tsconfigs. Over every `*.json` the same grep finds 11 `"files"` lines, none in a tsconfig: 7 in `packages/*/package.json`, 2 in ESLint configs and 2 in `.codesandbox/tasks.json` files. None sets `rootDirs`, `customConditions` or `moduleSuffixes`: `git grep -n -E '"(rootDirs|customConditions|moduleSuffixes)"' 2c3dcc0 -- '*.json'` finds nothing. `dev-docs/tsconfig.json` extends `@tsconfig/docusaurus/tsconfig.json`, an installed base, which the resolver reads as setting no `paths`.

**`include` leaves the tests out of their nearest config.**
- Each `packages/<pkg>/tsconfig.json` excludes `**/*.test.*`, `tests`, `types`, `examples` and `dist`. All but `packages/excalidraw`'s include only `src/**/*` and `global.d.ts`.
- So 163 lexed files lie outside their nearest config: the 149 tests under `packages/`, `packages/common/debug.ts`, `packages/excalidraw/components/Sidebar/siderbar.test.helpers.tsx`, and 12 helpers under `packages/excalidraw/tests/` (`fixtures/`, `helpers/`, `queries/` and `test-utils.ts`).
- The config that includes them is the root `tsconfig.json` (`include: ["packages", "excalidraw-app"]`; its `exclude` entries are relative to the root, so its `tests` is `./tests`). `yarn test:typecheck` runs `tsc` on it.
- Its `paths` are the base's plus the two entries above (`@excalidraw/excalidraw/common/*`, `@excalidraw/excalidraw/element/*`), and it adds `baseUrl: "."`. A scratch script applied both tables to every bare import site in the 163 files. No specifier matches either extra entry, and no specifier that `paths` leaves unmatched names a repository file from the root, so `baseUrl` lands nowhere. The 68 root-governed files give the same: `baseUrl` lands nowhere, and leaves only absent `r:` probes such as `r:react/jsx-dev-runtime` (sample 22).
- So reading only the nearest file changes no resolution here. Vite, the runner, reads no `paths` at all: what it resolves is the aliases.

**What the configs set that bears on loading:** `moduleResolution: bundler` and `jsx: react-jsx` in the root `tsconfig.json` and `packages/tsconfig.base.json`, with no `jsxImportSource`, so the runtime is `react`'s (Finding 1). The examples' tsconfigs set `jsx: react-jsx` (`with-script-in-browser`) and `jsx: preserve` (`with-nextjs`), for runners that are not Vitest.

## Sampled edges

The summary's 100 edges, in its order. Provenance 1 is static and 4 is declared. A ⊥ target is a path or name that does not exist, recorded so that its appearing changes the importer. The sample covers 11 strata (from-kind > to-kind), 9 or 10 edges each.

**Verdict: 100 right, 0 wrong.**

| # | From | To | Prov. | Verdict | Reason |
|---|---|---|---|---|---|
| 1 | `c:packages/common/src` | `f:packages/common/tsconfig.json` | 1 | right | `packages/common/src/tsconfig.json` is absent (recorded); the package's is next. The hub also holds `packages/tsconfig.base.json`, which it extends, and `packages/common/package.json`. |
| 2 | `c:packages/excalidraw` | `f:packages/excalidraw/package.json` | 1 | right | The directory's own `package.json`. Its `"type": "module"` decides how Node loads the directory's `.js` files. |
| 3 | `c:packages/excalidraw/actions` | `f:packages/excalidraw/package.json` | 1 | right | `actions/package.json` is absent (recorded); the parent's is next. |
| 4 | `c:packages/excalidraw/charts` | `f:packages/excalidraw/tsconfig.json` | 1 | right | `charts/tsconfig.json` is absent (recorded); the package's is next. |
| 5 | `c:packages/excalidraw/components/Minimap` | `f:packages/excalidraw/tsconfig.json` | 1 | right | Two absent levels (`Minimap/`, `components/`), recorded, then the package's. |
| 6 | `c:packages/excalidraw/components/TTDDialog/utils` | `f:packages/excalidraw/tsconfig.json` | 1 | right | Three absent levels, recorded, then the package's. |
| 7 | `c:packages/excalidraw/components/hoc` | `f:packages/tsconfig.base.json` | 1 | right | `packages/excalidraw/tsconfig.json` extends `../tsconfig.base.json`, so the hub holds both. The base sets the `paths`. |
| 8 | `c:packages/excalidraw/components/hyperlink` | `f:packages/excalidraw/tsconfig.json` | 1 | right | Two absent levels, then the package's. |
| 9 | `c:packages/excalidraw/data/ai` | `f:packages/tsconfig.base.json` | 1 | right | As 7. |
| 10 | `c:packages/math/src` | `f:packages/math/package.json` | 1 | right | `packages/math/src/package.json` is absent (recorded); the package's is next. |
| 11 | `f:dev-docs/babel.config.js` | `u:dev-docs/babel.config.js` | 1 | right | Line 2, `require.resolve("@docusaurus/core/lib/babel/preset")`. `dev-docs` is no workspace member (the root's `workspaces` are `excalidraw-app`, `packages/*` and `examples/*`). Its packages come from `dev-docs/yarn.lock`, which is not a root lockfile, so the root `yarn.lock` does not know the name (⊥), and the file is uncertain. |
| 12 | `f:dev-docs/docusaurus.config.js` | `u:dev-docs/docusaurus.config.js` | 1 | right | "line 126: prism-react-renderer is not in yarn.lock", from `require("prism-react-renderer/themes/dracula")`, as 11. |
| 13 | `f:dev-docs/src/components/Highlight.js` | `u:dev-docs/src/components/Highlight.js` | 1 | right | "line 1: react: dev-docs has its own lockfile". Line 1, `import React from "react"`, is a bare import below `dev-docs`, which holds `dev-docs/yarn.lock` and is no workspace member, so the file is uncertain and depends on that lockfile (DECISIONS 47). This was Finding 4. |
| 14 | `f:dev-docs/src/components/Homepage/index.js` | `u:dev-docs/src/components/Homepage/index.js` | 1 | right | Lines 9, 16 and 26, `require("@site/static/img/….svg")`. `@site` is Docusaurus's webpack alias for the site directory, which no lockfile knows. |
| 15 | `f:dev-docs/src/pages/index.tsx` | `u:dev-docs/src/pages/index.tsx` | 1 | right | Lines 1 to 4: `@docusaurus/Link` and `@docusaurus/useDocusaurusContext` (Docusaurus's client aliases), `@site/src` and `@theme/Layout`, as 14. |
| 16 | `f:dev-docs/src/theme/MDXComponents.js` | `u:dev-docs/src/theme/MDXComponents.js` | 1 | right | Lines 2 and 3, `@site/src` and `@theme-original/MDXComponents`, as 14. |
| 17 | `f:examples/with-script-in-browser/components/sidebar/ExampleSidebar.tsx` | `g:workspaces` | 1 | right | Line 1 imports `react`. A bare name is looked up in the workspace map, so the map's set of names is evidence. |
| 18 | `f:examples/with-script-in-browser/utils.ts` | `u:examples/with-script-in-browser/utils.ts` | 1 | right | Line 1 imports `@excalidraw/excalidraw`. Its `tsconfig.json` has no `paths`, so the name goes to the workspace `packages/excalidraw`, whose `exports["."]` names only `./dist/dev/index.js` and `./dist/prod/index.js` besides `types`. `dist/` is build output, not in git. |
| 19 | `f:excalidraw-app/collab/Portal.tsx` | `p:npm:excalidraw-app/node_modules/react` | 1 | right | The JSX automatic runtime (DECISIONS 44). Every lexed `.tsx` file imports `react/jsx-runtime` and `react/jsx-dev-runtime`, since the root `tsconfig.json` sets `jsx: react-jsx` and no `jsxImportSource`, whether or not it holds JSX; this one holds none. `excalidraw-app/package.json:36` declares `react: 19.0.0`, so the lookup is the package's own install location, locked at `react@19.0.0` (`yarn.lock:8044`). |
| 20 | `f:excalidraw-app/components/AppSidebar.tsx` | `f:packages/excalidraw/index.tsx` | 1 | right | Line 1 imports `@excalidraw/excalidraw`. The root `tsconfig.json` maps it to `./packages/excalidraw/index.tsx`, an exact file, so the edge is direct. The Vitest alias names the same file (Runner aliases, row 5). |
| 21 | `f:excalidraw-app/components/ExcalidrawPlusPromoBanner.tsx` | `p:yarn:@excalidraw/excalidraw@*` | 1 | right | Lines 1 to 10 import `@excalidraw/excalidraw/components/icons` and `…/i18n`. Besides the member's files, a workspace import gets the lockfile's lookup (DECISIONS 46). `excalidraw-app/package.json` does not declare the name, so the lookup is the name node, which the model knows from `examples/with-script-in-browser/package.json:6`. `yarn.lock` installs no copy (`grep -n '@excalidraw/excalidraw' yarn.lock` finds nothing), so the node has no edge, and a copy that appeared would change it. |
| 22 | `f:excalidraw-app/tests/LanguageList.test.tsx` | `r:react/jsx-dev-runtime` | 1 | right | The JSX runtime's `react/jsx-dev-runtime` (DECISIONS 44; JSX from line 21). The root `tsconfig.json` governs the file and sets `baseUrl: "."`, so the specifier is also probed as a path from the root. The hub records every candidate absent and has no edge; a file that appeared there would change it. |
| 23 | `f:excalidraw-app/vite.config.mts` | `p:npm:excalidraw-app/node_modules/vite-plugin-sitemap` | 1 | right | Line 9. `excalidraw-app/package.json` declares `vite-plugin-sitemap: 0.7.1`, so the lookup is its own install location. Its hash names `vite-plugin-sitemap@0.7.1` (`yarn.lock:9426`). |
| 24 | `f:packages/element/src/textMeasurements.ts` | `f:packages/common/src/index.ts` | 1 | right | Line 1 imports `@excalidraw/common`. `packages/tsconfig.base.json` maps it to `./common/src/index.ts`, relative to `packages/`. |
| 25 | `f:packages/element/src/textMeasurements.ts` | `g:workspaces` | 1 | right | Line 1, as 17. |
| 26 | `f:packages/element/tests/cropElement.test.tsx` | `g:inputs.global` | 4 | right | A test of the default project. Every test depends on the global inputs. |
| 27 | `f:packages/element/tests/delta.test.tsx` | `c:packages/element/tests` | 1 | right | Its own directory's config hub. Lines 1 to 3 import workspace names, and read the same hub for `paths`. |
| 28 | `f:packages/element/tests/flowchart.test.tsx` | `r:packages/excalidraw/tests/helpers/api` | 1 | right | Line 5, `@excalidraw/excalidraw/tests/helpers/api`. `@excalidraw/excalidraw/*` maps it to `packages/excalidraw/tests/helpers/api`; the hub lands on `api.ts`. The alias gives the same path. |
| 29 | `f:packages/excalidraw/actions/actionBoundText.tsx` | `f:packages/common/dist/prod/index.js` | 1 | right | Line 1 imports `@excalidraw/common`. Besides `paths`, the resolver follows the workspace name to `packages/common`, whose `exports["."]` names `./dist/dev/index.js` (`development`) and `./dist/prod/index.js` (`production`, `default`). Both are absent (⊥). The import resolves through `paths`, as in 24. |
| 30 | `f:packages/excalidraw/actions/actionDuplicateSelection.tsx` | `c:packages/excalidraw/actions` | 1 | right | Its own config hub. |
| 31 | `f:packages/excalidraw/actions/actionFlip.ts` | `c:packages/excalidraw/actions` | 1 | right | As 30. |
| 32 | `f:packages/excalidraw/actions/actionToggleViewMode.tsx` | `c:packages/excalidraw/actions` | 1 | right | As 30. |
| 33 | `f:packages/excalidraw/clients.ts` | `r:packages/excalidraw/renderer/roundRect` | 1 | right | Line 8, `import { roundRect } from "./renderer/roundRect"`. |
| 34 | `f:packages/excalidraw/components/App.tsx` | `r:packages/excalidraw/actions/actionElementLink` | 1 | right | Line 288, `import { actionCopyElementLink } from "../actions/actionElementLink"`. |
| 35 | `f:packages/excalidraw/components/App.tsx` | `r:packages/excalidraw/components/App.duplicate` | 1 | right | Line 393, `import { AppDuplicate } from "./App.duplicate"`. `.duplicate` is no extension a runner knows, so the hub appends each one and lands on `App.duplicate.ts`. |
| 36 | `f:packages/excalidraw/components/ColorPicker/CustomColorList.tsx` | `r:packages/excalidraw/components/ColorPicker/colorTopPicksDnD` | 1 | right | Line 12, `from "./colorTopPicksDnD"`. |
| 37 | `f:packages/excalidraw/components/ColorPicker/PickerColorList.tsx` | `d:__mocks__` | 1 | right | Lines 1 and 2 import `clsx` and `react`. The resolver records the root `__mocks__` listing (absent, ⊥), where Jest finds a manual mock of a package without a `mock` call. |
| 38 | `f:packages/excalidraw/components/ColorPicker/PickerHeading.tsx` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 is `import type`, but the JSX runtime adds `react/jsx-runtime` (JSX at line 4), a package import, as 40. |
| 39 | `f:packages/excalidraw/components/CursorHint.tsx` | `f:pnpm-workspace.yaml` | 1 | right | Lines 1, 2 and 4 are bare imports. The workspace map is read from the root `package.json` and `pnpm-workspace.yaml`. The latter is absent (⊥), and recorded. |
| 40 | `f:packages/excalidraw/components/DefaultSidebar.test.tsx` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 imports `react`. The importer's nearest `package.json` is `packages/excalidraw`'s, so that directory's `__mocks__` is recorded with the root's. Both are absent. |
| 41 | `f:packages/excalidraw/components/DefaultSidebar.tsx` | `p:yarn:react@*` | 1 | right | The JSX runtime's `react/jsx-runtime`. `packages/excalidraw/package.json` lists `react` only under `peerDependencies` (line 77), so the import takes the name node, which links every copy. There is one, `react@19.0.0` (`yarn.lock:8044`). |
| 42 | `f:packages/excalidraw/components/DiagramToCodePlugin/DiagramToCodePlugin.tsx` | `g:workspaces` | 1 | right | Line 1 imports `react`, as 17. |
| 43 | `f:packages/excalidraw/components/ElementCanvasButtons.tsx` | `c:packages/excalidraw/components` | 1 | right | Its own config hub. |
| 44 | `f:packages/excalidraw/components/ImageExportDialog.tsx` | `p:npm:packages/excalidraw/node_modules/@excalidraw/common` | 1 | right | Lines 3 to 9 import `@excalidraw/common`, a workspace name. Besides the `paths` target, the import gets the lockfile's lookup (DECISIONS 46): `packages/excalidraw/package.json:87` declares `@excalidraw/common: 0.18.0`, so the lookup is the package's own install location. Its hash changes only when a declaration or a copy changes. |
| 45 | `f:packages/excalidraw/components/LibraryMenuBrowseButton.tsx` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 imports `@excalidraw/common`, and the JSX runtime adds `react/jsx-runtime`, as 40. |
| 46 | `f:packages/excalidraw/components/LockButton.tsx` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 imports `clsx`, as 40. |
| 47 | `f:packages/excalidraw/components/MagicButton.tsx` | `c:packages/excalidraw/components` | 1 | right | Its own config hub. |
| 48 | `f:packages/excalidraw/components/PasteChartDialog.tsx` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 imports `react`, as 40. |
| 49 | `f:packages/excalidraw/components/ProjectName.tsx` | `p:npm:packages/excalidraw/node_modules/@excalidraw/common` | 1 | right | Line 3 imports `@excalidraw/common`, as 44. |
| 50 | `f:packages/excalidraw/components/SearchMenu.tsx` | `p:yarn:react@*` | 1 | right | Line 3 imports `react`, as 41. |
| 51 | `f:packages/excalidraw/components/Sidebar/SidebarTabs.tsx` | `c:packages/excalidraw/components/Sidebar` | 1 | right | Its own config hub. Line 1's bare `radix-ui` reads the same hub for `paths`. |
| 52 | `f:packages/excalidraw/components/TTDDialog/TTDDialog.tsx` | `d:packages/excalidraw/__mocks__/@excalidraw` | 1 | right | Line 54, `import("@excalidraw/mermaid-to-excalidraw")`, a scoped package. Its manual mock would sit in `__mocks__/@excalidraw/`, so that listing (absent) is recorded too. No alias and no `paths` entry matches the name. |
| 53 | `f:packages/excalidraw/components/TTDDialog/useTTDChatStorage.ts` | `g:workspaces` | 1 | right | Lines 1 and 2, as 17. |
| 54 | `f:packages/excalidraw/components/dropdownMenu/DropdownMenuItemLink.tsx` | `p:yarn:react@*` | 1 | right | Line 1 imports `react`, as 41. |
| 55 | `f:packages/excalidraw/components/dropdownMenu/DropdownMenuItemLink.tsx` | `r:packages/excalidraw/components/dropdownMenu/common` | 1 | right | Line 6, `from "./common"`; the hub lands on `common.ts`. |
| 56 | `f:packages/excalidraw/components/dropdownMenu/DropdownMenuTrigger.tsx` | `p:npm:packages/excalidraw/node_modules/radix-ui` | 1 | right | Line 3. `packages/excalidraw` declares `radix-ui: 1.4.3`, so the lookup is its own install location, locked at `radix-ui@1.4.3` (`yarn.lock:7922`). |
| 57 | `f:packages/excalidraw/components/dropdownMenu/dropdownMenuUtils.ts` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 imports `react`, as 40. |
| 58 | `f:packages/excalidraw/components/main-menu/MainMenu.tsx` | `r:packages/excalidraw/i18n` | 1 | right | Line 7, `from "../../i18n"`; the hub lands on `i18n.ts`. |
| 59 | `f:packages/excalidraw/components/welcome-screen/WelcomeScreen.Hints.tsx` | `g:workspaces` | 1 | right | Its own imports are relative (lines 1 to 7). The JSX runtime adds `react/jsx-runtime` (JSX from line 12), a bare name, as 17. |
| 60 | `f:packages/excalidraw/fonts/Xiaolai/index.ts` | `f:packages/excalidraw/fonts/Xiaolai/Xiaolai-Regular-a7accba310e821da5505f71c03b76bdb.woff2` | 1 | right | Line 198, `import _191 from "./Xiaolai-Regular-a7accba310e821da5505f71c03b76bdb.woff2"`, an exact file. Vite gives the test its asset URL, and `setupTests.ts:119` reads the file through `fs` when a test loads the font. |
| 61 | `f:packages/excalidraw/hooks/useStable.ts` | `f:package.json` | 1 | right | Line 1 imports `react`. The root `package.json` holds `workspaces`, so it is evidence of every bare import. |
| 62 | `f:packages/excalidraw/renderer/interactiveScene.ts` | `r:packages/excalidraw/renderer/roundRect` | 1 | right | Line 85, `from "../renderer/roundRect"`, its own directory. |
| 63 | `f:packages/excalidraw/renderer/staticSvgScene.ts` | `c:packages/excalidraw/renderer` | 1 | right | Its own config hub. |
| 64 | `f:packages/excalidraw/tests/MermaidToExcalidraw.test.tsx` | `f:packages/math/dist/dev/index.js` | 1 | right | Line 4 imports `@excalidraw/math`. As 29, with `packages/math`'s `exports`. |
| 65 | `f:packages/excalidraw/tests/arrowBinding.test.tsx` | `f:packages/math/dist/prod/index.js` | 1 | right | Line 7, as 64. |
| 66 | `f:packages/excalidraw/tests/colorTargets.test.ts` | `f:packages/common/src/index.ts` | 1 | right | Line 1, as 24. |
| 67 | `f:packages/excalidraw/tests/minimap.test.tsx` | `g:workspaces` | 1 | right | Lines 1, 2 and 4, as 17. |
| 68 | `f:packages/excalidraw/tests/wrap.test.tsx` | `g:inputs.global` | 4 | right | A test of the default project. |
| 69 | `f:packages/excalidraw/wysiwyg/textWysiwyg.test.tsx` | `c:packages/excalidraw/wysiwyg` | 1 | right | Its own config hub. |
| 70 | `f:packages/utils/src/shape.ts` | `d:packages/utils/__mocks__` | 1 | right | Line 14 imports `points-on-curve`. The importer's package directory is `packages/utils`, as 40. |
| 71 | `f:scripts/build-locales-coverage.js` | `u:scripts/build-locales-coverage.js` | 1 | right | Line 24, ``require(`${__dirname}/../packages/excalidraw/locales/${currentLocale}`)``, a template with substitutions. |
| 72 | `f:scripts/buildUtils.js` | `g:workspaces` | 1 | right | Lines 3 and 4 require `esbuild` and `esbuild-sass-plugin`, as 17. |
| 73 | `f:scripts/release.js` | `u:scripts/release.js` | 1 | right | Lines 78 and 113, `require(getPackageJsonPath(…))`. |
| 74 | `g:inputs.global` | `f:.env.development` | 4 | right | It matches the default global input `.env*`. Vitest runs in mode `test` and does not load it: a precision cost (item 5). |
| 75 | `g:inputs.global` | `f:.env.production` | 4 | right | As 74. |
| 76 | `g:inputs.global` | `f:.env.test` | 4 | right | `.env*`. Vite loads it for mode `test`; it sets `VITE_DEBUG_DOM`, which `setupTests.ts:24` reads. |
| 77 | `g:inputs.global` | `f:examples/with-script-in-browser/vite.config.mts` | 4 | right | It matches the default global input `**/{vite,vitest}.config.*`. No Vitest run reads it (item 5). |
| 78 | `g:inputs.global` | `f:excalidraw-app/vite.config.mts` | 4 | right | As 77. Its 12 aliases are the app build's (Runner aliases). |
| 79 | `g:inputs.global` | `f:package.json` | 4 | right | The default global input. |
| 80 | `g:inputs.global` | `f:scripts/stats/vite.config.mts` | 4 | right | As 77. |
| 81 | `g:inputs.global` | `f:setupTests.ts` | 4 | right | The golden config's `inputs.global`, from `test.setupFiles`. |
| 82 | `g:inputs.global` | `f:vitest.config.mts` | 4 | right | `**/{vite,vitest}.config.*`; the runner config. |
| 83 | `p:yarn:#lockfile` | `p:yarn:side-channel-weakmap@*` | 1 | right | The lockfile node links every name node (DECISIONS 45). One copy, `side-channel-weakmap@^1.0.2` at 1.0.2 (`yarn.lock:8493`). |
| 84 | `p:yarn:@babel/eslint-parser@7.26.8` | `p:yarn:eslint-visitor-keys@2.1.0` | 1 | right | Its entry (`yarn.lock:69`) lists `eslint-visitor-keys "^2.1.0"`, which `yarn.lock:5550` locks at 2.1.0. |
| 85 | `p:yarn:@rollup/rollup-linux-arm-gnueabihf@4.34.9` | `p:yarn:#lockfile` | 1 | right | Every entry depends on the lockfile node (DECISIONS 45). The entry is `yarn.lock:3033`, listed under the `optionalDependencies` of the `rollup@^4.2.0, rollup@^4.30.1` entry at `yarn.lock:8256`. |
| 86 | `p:yarn:@swc/helpers@0.5.2` | `p:yarn:#lockfile` | 1 | right | As 85. The entry is `yarn.lock:3296`. |
| 87 | `p:yarn:@types/aria-query@*` | `p:yarn:@types/aria-query@5.0.4` | 1 | right | A name node links every entry of its name. One, `"@types/aria-query@^5.0.1"` at 5.0.4 (`yarn.lock:3342`). Before DECISIONS 45 a name node existed only where an unresolved reference or a peer pointed at it. |
| 88 | `p:yarn:chalk@4.1.2` | `p:yarn:ansi-styles@4.3.0` | 1 | right | Its entry (`yarn.lock:4469`) lists `ansi-styles "^4.1.0"`, locked at 4.3.0 (`yarn.lock:3952`). |
| 89 | `p:yarn:cli-cursor@*` | `p:yarn:cli-cursor@3.1.0` | 1 | right | As 87. One entry, `cli-cursor@^3.1.0` (`yarn.lock:4533`). |
| 90 | `p:yarn:data-view-byte-length@*` | `p:yarn:data-view-byte-length@1.0.2` | 1 | right | As 87. One entry, `data-view-byte-length@^1.0.2` (`yarn.lock:4793`). |
| 91 | `p:yarn:typed-array-byte-length@*` | `p:yarn:typed-array-byte-length@1.0.3` | 1 | right | As 87. One entry, `typed-array-byte-length@^1.0.3` (`yarn.lock:9151`). |
| 92 | `r:excalidraw-app/components/EncryptedIcon` | `f:excalidraw-app/components/EncryptedIcon.tsx` | 1 | right | The bare path is not a file; of the extensions probed, only `.tsx` exists. The hub records the others and the directory as absent. Imported as `./EncryptedIcon` by `excalidraw-app/components/AppFooter.tsx:7`. |
| 93 | `r:packages/excalidraw/components/FontPicker/FontPickerTrigger` | `f:packages/excalidraw/components/FontPicker/FontPickerTrigger.tsx` | 1 | right | As 92; imported by `FontPicker.tsx`. |
| 94 | `r:packages/excalidraw/components/RadioGroup` | `f:packages/excalidraw/components/RadioGroup.tsx` | 1 | right | As 92; imported by `ImageExportDialog.tsx` and `dropdownMenu/DropdownMenuItemContentRadio.tsx`. |
| 95 | `r:packages/excalidraw/components/Stats/Collapsible` | `f:packages/excalidraw/components/Stats/Collapsible.tsx` | 1 | right | As 92; imported by `IconPicker.tsx:10` and `Stats/index.tsx:25`. |
| 96 | `r:packages/excalidraw/components/Trans` | `f:packages/excalidraw/components/Trans.tsx` | 1 | right | As 92; 9 importers, `excalidraw-app/App.tsx` among them. |
| 97 | `r:packages/excalidraw/components/dropdownMenu/DropdownMenuSeparator` | `f:packages/excalidraw/components/dropdownMenu/DropdownMenuSeparator.tsx` | 1 | right | As 92; imported by `DropdownMenu.tsx`. |
| 98 | `r:packages/excalidraw/fonts` | `f:packages/excalidraw/fonts/index.ts` | 1 | right | A directory with no `package.json`; `index.ts` is the one index file. 5 importers, `components/App.tsx` among them. |
| 99 | `r:packages/excalidraw/fonts/Emoji` | `f:packages/excalidraw/fonts/Emoji/index.ts` | 1 | right | As 98; imported as `./Emoji` by `fonts/Fonts.ts:37`. |
| 100 | `r:packages/utils/src` | `f:packages/utils/src/index.ts` | 1 | right | As 98; imported as `../src` by `packages/utils/tests/export.test.ts:12` and `packages/utils/tests/utils.unmocked.test.ts:7`. |

## Uncertain causes

21 files are uncertain, with 133 reasons in nine classes. 8 files fall in two or more: `packages/excalidraw/actions/actionProperties.tsx` in the three lexer classes, and 7 files below `dev-docs`, where each bare import gives a reason of the own-lockfile class and, for a name the root's `yarn.lock` does not know or a target that does not exist, one of the lockfile or the not-found class too. "Tests reaching" counts the tests that reach a file with a reason of the class; "By own imports" leaves out the edges of `g:inputs.global`.

| Class (`summary.json` key) | Reasons | Files | Tests reaching | By own imports | Safe? |
|---|---|---|---|---|---|
| `lexer jsx-syntax` | 52 | 2 | 105 | 105 | Safe |
| `<name>: dev-docs has its own lockfile` | 27 | 8 | 0 | 0 | Safe |
| `<name> is not in yarn.lock` | 18 | 8 | 0 | 0 | Safe |
| `lexer unterminated-jsx` | 16 | 1 | 105 | 105 | Safe |
| `<name> is unresolved (not found)` | 7 | 4 | 0 | 0 | Safe |
| `a require import with a non-literal specifier is unresolved (non-literal)` | 7 | 5 | 154 | 107 | Safe |
| `lexer unbalanced` | 4 | 1 | 105 | 105 | Safe |
| `<name> is unresolved (virtual module)` | 1 | 1 | 0 | 0 | Safe |
| `a dynamic import with a non-literal specifier is unresolved (non-literal)` | 1 | 1 | 107 | 107 | Safe |

**All 154 tests reach an uncertain file** and run on every plan.
- Each reaches `packages/excalidraw/subset/woff2/woff2-bindings.ts` through the global input `setupTests.ts`. Its `vi.mock` of `./packages/excalidraw/fonts/ExcalidrawFontFace` (line 102) is a mock site, and `fonts/ExcalidrawFontFace.ts` → `subset/subset-main.ts` → `subset/subset-shared.chunk.ts` → `subset/woff2/woff2-loader.ts` → `woff2-bindings.ts`.
- By their own imports alone, 108 tests reach an uncertain file. 105 reach all four reached files. `packages/excalidraw/data/library.test.ts` reaches `i18n.ts` and `woff2-bindings.ts`, `packages/excalidraw/components/TTDDialog/common.test.ts` reaches `woff2-bindings.ts` only, and `packages/excalidraw/components/Trans.test.tsx` reaches `i18n.ts` only. The other 46 reach none.
- 17 of the 21 uncertain files are reached by no test (Precision costs, item 7).
- All nine classes are safe for one reason: an uncertain file is a seed of every plan, so every test that reaches it runs.

**`lexer jsx-syntax`, `lexer unterminated-jsx` and `lexer unbalanced`: JSX elements with type arguments.**
- **What:** 72 diagnostics in two files. `packages/excalidraw/actions/actionProperties.tsx` has 61, from `<RadioSelection<StrokeWidthKey>` at line 737 and the same form at lines 886, 1604 and 1703. `packages/excalidraw/components/main-menu/DefaultItems.tsx` has 11, from `<DropdownMenuItemContentRadio<"contain" | "overlap">` at line 455 and `<DropdownMenuItemContentRadio<Exclude<InputDevice, "auto">>` at line 488.
- **Why:** TSX allows type arguments on a JSX element, and the lexer does not read them (spec §5). Its diagnostics run on from there, and any diagnostic makes the file uncertain.
- **Tests:** 105 reach both files, through `packages/excalidraw/index.tsx` and the actions, all by their own imports.

**`<name>: dev-docs has its own lockfile`: a nested project (DECISIONS 47).**
- **What:** every bare import in 8 of the 10 lexed files of `dev-docs`, 27 reasons. `dev-docs` holds its own `package.json` and `yarn.lock`, and is no workspace member (the root's `workspaces` are `excalidraw-app`, `packages/*` and `examples/*`). The two other files, `sidebars.js` and `src/initialData.js`, have no bare import.
- **Why:** an install in `dev-docs` loads the copies its own lockfile names, which the root's `yarn.lock` does not describe. Each of the 8 files depends on `dev-docs/yarn.lock`. `src/components/Highlight.js` has this reason alone: its `react` is a name the root also installs, which before the fix took the root's entry (Finding 4).
- **Tests:** none reaches these files.

**`<name> is not in yarn.lock`: `dev-docs` and the Node entry.**
- **What:** 17 imports in 7 files of `dev-docs`, and `canvas` at `packages/excalidraw/index-node.ts:5`.
- **Why:** the `dev-docs` packages come from `dev-docs/yarn.lock`, and its `@site/…`, `@theme/…`, `@theme-original/…` and some `@docusaurus/…` names are Docusaurus's webpack aliases, which no lockfile knows. No `package.json` declares `canvas`. An import of a name the lockfile does not know may load anything.
- **Tests:** none reaches these files.

**`<name> is unresolved (not found)`: the built package.**
- **What:** 7 imports of `@excalidraw/excalidraw` and `@excalidraw/excalidraw/index.css`: 2 in `dev-docs/src/theme/ReactLiveScope/index.js`, 3 in `examples/with-nextjs/src/excalidrawWrapper.tsx`, and 1 each in `examples/with-script-in-browser/index.tsx` and `utils.ts`.
- **Why:** these files' tsconfigs map no `@excalidraw/*` name. So the resolver follows the workspace name to `packages/excalidraw/package.json`, whose `exports` name only `dist/` files for `.` and `./index.css`. `dist/` is build output, not in git.
- **At run time:** `examples/with-nextjs`'s `dev` and `build` scripts and the root's `start:example` run `build:packages` first, and Next.js or Vite then loads `dist/`. Docusaurus loads `@excalidraw/excalidraw@0.18.0` from `dev-docs/yarn.lock` (`:1738`).
- **Tests:** none.

**`a require import with a non-literal specifier is unresolved (non-literal)`.**
- **What:**
  - `packages/excalidraw/subset/woff2/woff2-bindings.ts:94` and `:97`, `require(["fs"].join())` and `require(["path"].join())`, in Emscripten glue copied from fonteditor-core, inside `if (ENVIRONMENT_IS_NODE)`. Folded, both are the builtins `fs` and `path`.
  - Four build scripts: `scripts/build-locales-coverage.js:24`, `scripts/buildWasm.js:33` (`require(packagePath)`), `scripts/release.js:78` and `:113`, and `scripts/updateChangelog.js:7` (`require(excalidrawPackage)`).
- **Tests:** all 154 reach `woff2-bindings.ts`, 107 of them by their own imports. No test reaches a script.

**`<name> is unresolved (virtual module)`.** `excalidraw-app/index.tsx:3`, `import { registerSW } from "virtual:pwa-register"`, which `vite-plugin-pwa` serves in the app's Vite config. No test reaches the app's entry.

**`a dynamic import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** `packages/excalidraw/i18n.ts:101`, ``currentLangData = await import(`./locales/${currentLang.code}.json`)``.
- **Tests:** 107 reach it, through `i18n.ts`'s many importers, all by their own imports.

## Known-gap patterns

The five counts of spec §6, from `summary.json`'s `patterns`:

| Pattern | Count | Where it falls |
|---|---|---|
| `unlexedImports`: imports of `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet files | 94 | 87 `.scss` and 7 `.css` imports: 79 in `packages/excalidraw`, 4 in `excalidraw-app` and 11 in `dev-docs` and `examples`. They are in 89 files: 74, 4 and 11. 8 of the imports, one per file, are in uncertain files, and none is in a test file. The count marks no gap since DECISIONS 48: each stylesheet is scanned and what it loads is followed (Finding 2). |
| `fileLinks`: `file:` dependencies outside the workspace | 0 | Nowhere: no `package.json` has a `file:`, `link:` or `portal:` dependency (`git grep -n -E '"(file\|link\|portal):' 2c3dcc0 -- '*package.json'` finds nothing). |
| `createRequireSites` | 0 | Nowhere: `git grep -w createRequire 2c3dcc0` finds nothing. |
| `globBars`: `import.meta.glob` patterns containing `\|` | 0 | Nowhere: excalidraw has no `import.meta.glob` (`git grep -n 'import\.meta\.glob' 2c3dcc0` finds nothing). |
| `shadowedWorkspaces` | 0 | `yarn.lock` installs none of the ten workspace names or the root's (`excalidraw-monorepo`). Its `@excalidraw/*` entries are other packages (`eslint-config`, `markdown-to-text`, `mermaid-to-excalidraw`, `prettier-config`, `random-username`). `git grep -n -E '^"?(@excalidraw/[a-z-]+\|excalidraw-app\|with-nextjs\|with-script-in-browser\|excalidraw-monorepo)@' 2c3dcc0 -- yarn.lock` lists only those five, `random-username` twice. `dev-docs/yarn.lock` installs `@excalidraw/excalidraw@0.18.0`, which the count does not read: `dev-docs/src/theme/ReactLiveScope/index.js:10` is uncertain twice over (Uncertain causes). |

**The other gaps of M1's fix list (HANDOFF §8), none open:**
- **`require` as a value** (DECISIONS 52): none on this pin. `git grep -n -w require 2c3dcc0` over every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` file gives 69 lines, none in a declaration file. 60 are calls: 53 with a literal argument, and 7 with a non-literal one, the 7 reasons above. 3 are `require.resolve` calls in `dev-docs`, and 6 are comments.
- **The JSX automatic runtime** (DECISIONS 44): every file with JSX, through tsconfig `jsx: react-jsx`. Finding 1.
- **Nested project lockfiles** (DECISIONS 47): `dev-docs` (Uncertain causes, Finding 4).
- **Phantom dependencies** (DECISIONS 45): `p:yarn:#lockfile` links every name node of `yarn.lock`, and 154 of 154 tests reach it (Precision costs, item 4).

**Limits that still apply here:**
- **Suspended to M2** (HANDOFF §10 item 19, DECISIONS 59):
  - A third-party package that requires a workspace name it does not declare loads repository files with no edge. The names here are the seven `@excalidraw/*` members, `excalidraw-app`, `with-nextjs` and `with-script-in-browser`. Installed packages' code is not in git, so no command at the pin can find such a require.
  - A Sass or Less load path, or a bundler alias in a stylesheet, does not occur: no config sets one, and the only non-relative stylesheet load is `sass:color` (Runner aliases). Vitest loads no stylesheet's content here anyway (Finding 2).
  - An alias that the golden config does not declare, on a specifier that also resolves without it: all 14 aliases are undeclared, and on this pin every site lands on the alias's file. The root `tsconfig.json`'s two extra `paths` are where a future import would not (Runner aliases).
- **Would-skips by design:** the fixture and snapshot reads of Finding 3. Every test runs today, so none is live.
- **Every would-skip is unproven** until M2's records: anything a test reads through `fs` is invisible statically (HANDOFF §11).

## Precision costs for M4

Largest first: ordered by the tests a cost makes run on every plan, then by the tests one edit reruns. Items 4 to 6 tie at all 154 tests; the inputs that trigger each decide their order.

1. **`packages/excalidraw/subset/woff2/woff2-bindings.ts:94` and `:97`: all 154 tests on every plan.**
   - `require(["fs"].join())` and `require(["path"].join())` are non-literal, so the file is uncertain. Folding the array's `join()` would give the builtins `fs` and `path`, which get no edge.
   - Every test reaches the file through `setupTests.ts`'s mock of `ExcalidrawFontFace` (Uncertain causes). Under Vitest the mock's factory runs only for a test that imports that module, but a mock site counts as an import, so every test depends on what the module reaches. 107 tests also reach the file through their own imports.
   - Until this cost goes, no excalidraw test can skip, and every other cost below is hidden.
2. **`packages/excalidraw/i18n.ts:101`, ``import(`./locales/${currentLang.code}.json`)``: 107 tests on every plan.**
   - Vite's dynamic-import-vars rule turns it into a glob import of `./locales/*.json`, which matches 58 files. Reading it as that glob would give edges to those files instead of uncertainty.
3. **JSX elements with type arguments: 105 tests on every plan.**
   - 72 lexer diagnostics in `actions/actionProperties.tsx` and `components/main-menu/DefaultItems.tsx` (Uncertain causes). The spec names this cost (§2, non-goals).
4. **The lockfile node: all 154 tests on any change to `yarn.lock`.**
   - Every test reaches `p:yarn:#lockfile` (DECISIONS 45), 142 through their own imports and the rest through `g:inputs.global`. It reaches 2,483 of the 2,634 `p:` nodes, so any entry of the lockfile triggers it.
   - Under DECISIONS 29 nearly every real bump ran everything already (HANDOFF §10 item 18). M2's records narrow it.
5. **The default global inputs and the setup file: all 154 tests on an edit to any of 9 files.**
   - `g:inputs.global` matches `package.json`, `.env.development`, `.env.production`, `.env.test`, `vitest.config.mts`, the three nested Vite configs and `setupTests.ts`.
   - Vitest reads `vitest.config.mts`, `setupTests.ts` and, for mode `test`, `.env.test`. It reads neither `.env.development` nor `.env.production` (sample 74), and none of the three nested Vite configs (sample 77).
   - Through these files every test reaches 2,671 nodes: 79 files and 2,493 package nodes among them, 2,483 of those through the lockfile node of item 4.
   - A golden config cannot narrow these: `rulesOf` (`packages/cli/src/config.ts`) adds the defaults to the config's own.
6. **A file depends on its whole nearest `package.json`: all 154 tests on a version bump in any of 6.**
   - The root's, and `packages/{common,excalidraw,math}`'s, reach every test. So do `excalidraw-app`'s and `examples/with-script-in-browser`'s, through the nested Vite configs of item 5.
   - Hashing only the fields that change module semantics would fix it (HANDOFF §11).
7. **Uncertain files that no test needs: 0 tests.**
   - 58 reasons in 17 files: the 8 under `dev-docs`, 3 under `examples`, `excalidraw-app/index.tsx`, `packages/excalidraw/index-node.ts` and 4 scripts.
8. **Probes that stay absent: 0 tests today.**
   - Each bare import of a workspace name probes, besides its `paths` target, the member's `exports` targets under `dist/` (samples 29, 64 and 65). `dist/` is build output, so they stay ⊥.
   - Every bare import of a package depends on the root `__mocks__` listing and on its own package directory's. excalidraw has no `__mocks__` directory (`git ls-tree -r --name-only 2c3dcc0 | grep __mocks__` finds nothing). One added at the root would rerun every importer of a package.
9. **The coarse `createRequire` rule (DECISIONS 41): 0 files on excalidraw.**
   - No file names it: `git grep -w createRequire 2c3dcc0` finds nothing (Known-gap patterns).

## Findings

### 1. Imports added by the JSX automatic runtime were invisible

- **What:** Vite's esbuild transform adds an import from `react` to every file with JSX: `react/jsx-runtime`, or `react/jsx-dev-runtime` in development.
  - The root `tsconfig.json` and `packages/tsconfig.base.json` set `jsx: react-jsx`, with no `jsxImportSource`, so the source is `react`.
  - `vitest.config.mts` has no plugin, so esbuild takes `jsx` from each file's tsconfig. No file has a `@jsx` pragma (`git grep -n @jsx 2c3dcc0` finds nothing).
  - 92 of the 154 tests are `.tsx` files. Of the 329 lexed `.tsx` and `.jsx` files, 150 import neither `react` nor `react/*` themselves.
- **Where it bit:** nowhere on this pin. The implicit import's target is the installed `react`, not a repository file, and every test reached `react`'s package node through `setupTests.ts` → `packages/excalidraw/tests/helpers/mocks.ts`, which imports `react`. So the gap could skip no test here.
- **Why unsafe in general:** a runtime import that the lexer missed without marking the file uncertain (spec §2). The oracle does not see it either, so the check reported nothing, and there is no `accepted.json` entry.
- **The planned fix:** HANDOFF §8 item 7, the JSX automatic runtime (DECISIONS 44).
- **Status:** `fixed in a236bb6` (DECISIONS 44). Every lexed `.tsx` and `.jsx` file, and every `.js` file where the lexer saw JSX, now links `react/jsx-runtime` and `react/jsx-dev-runtime` to react's package node (sample 19), with no new uncertainty. Below `dev-docs` the runtime's imports are added too, and give no reason of their own: every file there with JSX is uncertain already through its own bare imports (DECISIONS 47).

### 2. Stylesheets' own imports were not followed (M6, probe 3)

- **What:** Trommel lexed no stylesheet, so an imported stylesheet was a plain target, and its own `@use` and `@import` were not followed.
  - `patterns.unlexedImports` counts 94 imports: 87 of `.scss` and 7 of `.css` files, in 89 files, landing on 85 distinct stylesheets.
  - 55 of those 85 `@use` or `@import` another stylesheet, mostly `packages/excalidraw/css/variables.module.scss`.
  - Three stylesheets were reached only that way, so they were no nodes: `packages/excalidraw/css/variables.module.scss`, `packages/excalidraw/css/theme.scss` and `packages/excalidraw/components/TTDDialog/Chat/Chat.scss`.
- **Where:**
  - 79 imports in `packages/excalidraw`, and 4 in `excalidraw-app` (`App.tsx:148`, `collab/CollabError.tsx:8`, `components/AppSidebar.tsx:9`, `share/ShareDialog.tsx:24`), each a side-effect import.
  - 11 in `dev-docs` and `examples`, 7 of them in uncertain files.
  - None in a test file. 106 tests reach a stylesheet.
- **Why it could skip no test of this suite:**
  - Vitest empties every stylesheet that `test.css` does not include. The config sets no `test.css`, and the default includes none. So no test loads a stylesheet's content or its `@use` chain. This was read in the `vitest:css-disable` plugin of Vitest 5.1.0, the copy Trommel's own checkout installs; Vitest 3.0.6 is not in git and is assumed to do the same.
  - DECISIONS 29's backstop also covered the three that were no nodes: an edit to one was an unmapped input, and escalated `packages/excalidraw`.
- **Why unsafe in general:** a file kind that can import, whose imports were never followed and never flagged (HANDOFF §11). A runner that processes stylesheets loads files that the graph did not link.
- **The planned fix:** HANDOFF §8 item 1, spec §8.1's "File kinds that can import but are not lexed" (M6, probe 3).
- **Status:** `fixed in d6e55d8 and e152c77` (DECISIONS 48). Each of the 88 stylesheets in the tree is a node, scanned, and what it loads is followed in turn, to every candidate a preprocessor may pick. The map has 694 static edges from stylesheets: 222 to `.scss` paths, 208 each to `.sass` and `.css` paths, 50 to `.module` paths, 2 to extensionless paths (most of these are absent candidates), and 4 to the `Assistant` `.woff2` fonts by `url()`. No stylesheet here is uncertain, and no test is forced. A load path or stylesheet alias stays outside the fix, suspended to M2; none occurs here (Known-gap patterns).

### 3. Tests that read repository files at run time

- **What and where:**
  - `excalidraw-app/tests/appRoutes.test.ts:11` reads the root `vercel.json` through `fs.readFileSync`.
  - `packages/excalidraw/tests/helpers/api.ts:509` and `:519` (`API.readFile`, `API.loadFile`) read files below `packages/excalidraw/tests/`. `export.test.tsx`, `fileDrop.test.tsx`, `flip.test.tsx`, `history.test.tsx`, `image.test.tsx` and `library.test.tsx` use it on `fixtures/*.png`, `fixtures/*.svg` and `fixtures/fixture_library.excalidrawlib`.
  - Vitest reads each test's snapshots: 23 `.snap` files in `__snapshots__` directories.
  - None of these files is a node. The font files that `setupTests.ts:119` reads through `fs` are nodes: they are the `.woff2` assets that the font modules import (sample 60).
- **Why not blocking M1:** a file read through `fs` or by the runner is none of the import kinds the engine models. What static analysis cannot see by design does not block M1 (spec §2): each such skip is an unproven would-skip, and M2's records close it.
- **Hidden today:** every test reaches an uncertain file, so all 154 run on every plan, and none of these would-skips is live.
- **Worth knowing:** without the uncertainty, DECISIONS 29's backstop would still catch them, coarsely. Each of these files is no node, so an edit to one is an unmapped input that escalates its owning package: the root for `vercel.json`, which runs every test, and `packages/excalidraw` for the fixtures and its 18 snapshot files. Each other snapshot escalates the package that holds it.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it

### 4. A nested project's lockfile was not read (found 2026-12-06)

- **What:** `dev-docs` is a Yarn project of its own, with its own `package.json` and `yarn.lock`, and no workspace member. Trommel read only the root lockfile, so a bare import in `dev-docs` resolved against the root's `yarn.lock`.
  - A name the root does not know was uncertain: 7 of the 10 lexed files of `dev-docs`.
  - A name the root also installs took the root's entry. `dev-docs/src/components/Highlight.js:1`, `import React from "react"`, was in a file that was not uncertain, and its one `p:` edge was to `p:yarn:react@*`, which links the root's only copy, `react@19.0.0` (`yarn.lock:8044`). But `dev-docs/package.json:26` declares `react: 18.2.0`, and `dev-docs/yarn.lock:7619` installs `react@18.2.0`, the copy Docusaurus loads.
- **Where it bit:** nowhere on this pin. No test reaches any file of `dev-docs`, and no Vitest run loads one.
- **Why unsafe in general:** a missing edge to the lockfile entry that an import goes through (spec §2), the class of prettier's Finding 2. No oracle sees it: the check installs no package (spec §7.2), so there is no `accepted.json` entry.
- **Not an instance: `examples/with-nextjs/yarn.lock`.**
  - `examples/with-nextjs` is a workspace member, and the root's install is Yarn 1.22.22 (`packageManager`). Yarn 1 installs a workspace from the root's `yarn.lock` and ignores a member's own. That lockfile is also stale: it locks `next@14.0.4` (line 149), while the member declares `next: 14.1`.
  - Trommel links `src/app/page.tsx` and `src/pages/excalidraw-in-pages.tsx` to the member's own `next`, `p:npm:examples/with-nextjs/node_modules/next`, which the root's `yarn.lock` locks at 14.1.4 (`next@14.1:`, line 7285). That is the copy the install gives, and the fix did not move it.
- **The planned fix:** HANDOFF §8 item 8, nested project lockfiles (DECISIONS 47).
- **Status:** `fixed in 4d59869` (DECISIONS 47), with `756c64e` for the imports the engine adds below a nested project. `Highlight.js` is uncertain ("line 1: react: dev-docs has its own lockfile", sample 13), and each of the 8 files with a bare import below `dev-docs` depends on `dev-docs/yarn.lock`.
