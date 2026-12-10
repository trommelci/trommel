# excalidraw/excalidraw: review (first pass)

- **Pin:** commit `2c3dcc06ec807e81ab9437eceb1a8f7a3c590743`, tree `879e10749e4dbfb941b24e862f9ba000564ae803`. The golden commit `39d3f8ffe6beca5b14e5b593c59bad376be3da24` (tree `b6b6f0edb8412e501608035dc71a706ec7d938bf`) adds only `trommel.config.json`.
- **Engine:** `trommel-static-6`.
- **The map:** 1,343 files, 722 lexed, 154 tests, 4,548 nodes, 18,703 edges (18,540 static, 163 declared), 21 uncertain files, 154 tests that reach one.
- **The check:** 701 files, 0 unparsed, 4,175 sites, 12,433 resolutions, 0 disagreements. `accepted.json` is empty.
- **Who:** the builder wrote this first pass on 2026-11-24. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **Corrected on 2026-12-06:** Finding 4 added, with a pointer to it under Uncertain causes. An outside review of the six first passes found it, and it was checked again at the pin. This pass was written before prettier's review ruled that a nested project's lockfile is unsafe to ignore. Each claim that something is absent now names the command that found nothing. This review was written before that rule bound the six; every claim held when re-run.
- **Corrected on 2026-12-07:** Finding 1 is fixed (DECISIONS 44). The map gains 501 static edges (13,375) and 4 `r:` hubs, and nothing else moves: the same 20 uncertain files, and all 154 tests reach one. The first-pass numbers above and below are left as they were.
- **Corrected on 2026-12-07:** the lockfile node of DECISIONS 45 moved the engine to `trommel-static-6`. `summary.json` now has 4,509 nodes (2,633 `p:`), 16,817 edges (16,654 static) and a SMAP file of 277,294 bytes; apart from the map's hashes and the sample, nothing else in it moved. 7 of the 100 sampled edges are new, each right by construction: 1 from the lockfile node to a name node, 2 from an entry to the lockfile node, 4 from a name node, now in the map, to an entry of that name. The sample numbers below are those of the `trommel-static-5` summary, at `e0afef9`.
- **Corrected on 2026-12-10:** nested project lockfiles (DECISIONS 47) make every bare import below `dev-docs` uncertain. `dev-docs/src/components/Highlight.js` is uncertain, so `summary.json` has 21 uncertain files, and the check compares 701 files. No test reaches `dev-docs`. Finding 4 is fixed; `examples/with-nextjs`, a member, did not move.
- **Corrected on 2026-12-07:** Finding 2 is fixed (DECISIONS 48): Trommel now scans each stylesheet that an import loads and follows its `@use`, `@import` and `url()`. That adds 694 static edges, all from stylesheets, and 32 file nodes; no uncertain file is added, and the sample did not move. The map and engine lines now give `summary.json` at `trommel-static-5`, which also counts DECISIONS 51 to 57 (#42); the rest of this review does not show those yet.
- **Corrected on 2026-12-11:** DECISIONS 45 to 50 merged together on `fix/handoff8-combined`, onto `main` at `0b64b83` (which has DECISIONS 44), in merge commits `3708c16`, `52ffb52` and `bd5756f`, with `756c64e` for the imports the engine adds below a nested project. The engine is `trommel-static-6`, one bump for all of them, and the header lines above follow this `summary.json`. Against `main`: static edges 13,380 → 18,540, `p:` nodes 1,509 → 2,634, uncertain files 20 → 21; the tests that reach an uncertain file stay 154. The numbers in the corrections above are each fix's own, on its own branch.
- **How:** every source was read at the pin with `git -C .trommel/golden/excalidraw__excalidraw show 2c3dcc0:<path>`. A scratch script rebuilt the map through the CLI (same SHA-256 as `summary.json`), then re-ran the lexer and the resolver on each importer to find the import line behind each edge. For the runner aliases it took every import site that the check's own TypeScript scan finds, applied each alias as Vite does, and looked for the alias's file among what the importer reaches in the map. Lockfile edges were read in `yarn.lock`.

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

**Left out:** nothing the runner runs.
- Type tests: excalidraw has none. No config enables `typecheck`, and there is no `*.test-d.*` (`git grep -n -w typecheck 2c3dcc0 -- '*.config.*'` and `git ls-tree -r --name-only 2c3dcc0 | grep -E '\.test-d\.'` find nothing). `test:typecheck` is a `tsc` type check, not a suite.
- No other suite exists. `scripts/stats/perf.mjs` (`stats:perf`) drives Playwright as a benchmark, and `dev-docs` and `examples/*` have no tests.

## Runner aliases

**The runner config's `resolve.alias`:** 14 entries in `vitest.config.mts`, each `{ find: RegExp, replacement: path.resolve(__dirname, …) }`.
- Vite tries them in order, and the first whose `find` matches wins. It replaces only the matched part (`importee.replace(find, replacement)`).
- The subpath forms end in a lazy `(.*?)` with no `$`. They match the prefix alone, `$1` is empty, and the rest of the specifier stays: `@excalidraw/element/binding` becomes `<root>/packages/element/src/binding`.
- Vite then resolves that path with its default `resolve.extensions` (`.mjs`, `.js`, `.mts`, `.ts`, `.jsx`, `.tsx`, `.json`) and index files.

**Trommel's side.** Trommel reads no runner config before M2 (HANDOFF §11). It resolves these specifiers through `paths`, which mirror the aliases:
- the root `tsconfig.json`, with `baseUrl: "."`, for `excalidraw-app` and the root's own files;
- `packages/tsconfig.base.json`, with no `baseUrl`, so relative to `packages/`, for every file under `packages/*` through its package's `tsconfig.json` and `extends`.

**The comparison.** The check's TypeScript scan finds 1,083 import sites in 406 files that an alias matches. Each was resolved as Vite would. The file Vite lands on was then looked for among what the importer reaches in the map: by a direct edge, or through `r:` and `c:` hubs only.
- **All 1,076 sites outside `dev-docs` and `examples`:** the map has the file, and Trommel's resolution lands on it and on no other existing file.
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
- An import of one from a root-governed file would land in `packages/common/src/` or `packages/element/src/` for Trommel and in `packages/excalidraw/common/` or `packages/excalidraw/element/` for Vite: a mismatch, and unsafe.

**The nested configs' aliases.**
- `excalidraw-app/vite.config.mts` has 12: the root's entries 1 to 11 and 13, with replacements written `../packages/…` from `excalidraw-app`, so the same files. It lacks entries 12 and 14, which have no site anywhere.
- `scripts/stats/vite.config.mts` merges the app's config (`mergeConfig`), so it has the same 12.
- `examples/with-script-in-browser/vite.config.mts` has none.
- They configure `yarn start`, `yarn build` and `yarn stats:bundle`, not a test run.

**Nothing else maps a specifier.**
- `vitest.config.mts` has no plugin, and no `test.alias`, `test.deps`, `server.deps`, `resolve.conditions`, `resolve.extensions`, `resolve.mainFields` or `resolve.dedupe`. Its `test` block sets `sequence`, `setupFiles`, `globals`, `environment: "jsdom"`, `hideSkippedTests` and `coverage`.
- `git grep -n -E "alias|moduleNameMapper|conditions|mainFields|dedupe|resolve:" 2c3dcc0 -- '*.config.*'` finds the two `resolve.alias` blocks and `dev-docs/docusaurus.config.js:161`, a Docusaurus webpack rule's `resolve: { fullySpecified: false }`.
- There is no Jest config, so no `moduleNameMapper` (the `git ls-tree` above lists no `jest.config.*`). No `package.json` has an `imports` field (`git grep -n '"imports"' 2c3dcc0 -- '*package.json'` finds nothing).

Three things change what a test loads without being runner aliases:
- **`vi.mock`.** `setupTests.ts:35` mocks `@excalidraw/common` for every test, and `setupTests.ts:102` mocks `./packages/excalidraw/fonts/ExcalidrawFontFace` with `importOriginal`. Vitest resolves a mock's path through the same aliases. Trommel records each as a mock site with the same resolution: row 1 counts the 4 `vi.mock` sites of `@excalidraw/common`.
- **JSX.** With no plugin, Vite's esbuild transform takes `jsx: react-jsx` from each file's tsconfig and adds an import from `react`. Finding 1.
- **Stylesheets.** Vitest empties any stylesheet that `test.css` does not include. The config sets no `test.css`, and the default includes none. Finding 2.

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
- Its `paths` are the base's plus the two entries above (`@excalidraw/excalidraw/common/*`, `@excalidraw/excalidraw/element/*`), and it adds `baseUrl: "."`. A scratch script applied both tables to every bare import site in the 163 files. No specifier matches either extra entry, and no specifier that `paths` leaves unmatched names a repository file from the root, so `baseUrl` lands nowhere. The 68 root-governed files give the same: `baseUrl` lands nowhere.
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
| 13 | `f:dev-docs/src/components/Homepage/index.js` | `u:dev-docs/src/components/Homepage/index.js` | 1 | right | Lines 9, 16 and 26, `require("@site/static/img/….svg")`. `@site` is Docusaurus's webpack alias for the site directory, which no lockfile knows. |
| 14 | `f:dev-docs/src/pages/index.tsx` | `u:dev-docs/src/pages/index.tsx` | 1 | right | Lines 1 to 4: `@docusaurus/Link` and `@docusaurus/useDocusaurusContext` (Docusaurus's client aliases), `@site/src` and `@theme/Layout`, as 13. |
| 15 | `f:dev-docs/src/theme/MDXComponents.js` | `u:dev-docs/src/theme/MDXComponents.js` | 1 | right | Lines 2 and 3, `@site/src` and `@theme-original/MDXComponents`, as 13. |
| 16 | `f:examples/with-script-in-browser/components/sidebar/ExampleSidebar.tsx` | `g:workspaces` | 1 | right | Line 1 imports `react`. A bare name is looked up in the workspace map, so the map's set of names is evidence. |
| 17 | `f:examples/with-script-in-browser/utils.ts` | `u:examples/with-script-in-browser/utils.ts` | 1 | right | Line 1 imports `@excalidraw/excalidraw`. Its `tsconfig.json` has no `paths`, so the name goes to the workspace `packages/excalidraw`, whose `exports["."]` names only `./dist/dev/index.js` and `./dist/prod/index.js` besides `types`. `dist/` is build output, not in git. |
| 18 | `f:excalidraw-app/components/AppSidebar.tsx` | `f:packages/excalidraw/index.tsx` | 1 | right | Line 1 imports `@excalidraw/excalidraw`. The root `tsconfig.json` maps it to `./packages/excalidraw/index.tsx`, an exact file, so the edge is direct. The Vitest alias names the same file (Runner aliases, row 5). |
| 19 | `f:excalidraw-app/vite.config.mts` | `p:npm:excalidraw-app/node_modules/vite-plugin-sitemap` | 1 | right | Line 9. `excalidraw-app/package.json` declares `vite-plugin-sitemap: 0.7.1`, so the lookup is its own install location. Its hash names `vite-plugin-sitemap@0.7.1` (`yarn.lock:9426`). |
| 20 | `f:packages/element/src/shape.ts` | `p:yarn:perfect-freehand@*` | 1 | right | Line 2. `packages/element/package.json` does not declare `perfect-freehand` (`packages/excalidraw` and `packages/utils` do), so the import takes the name node, which links to every copy. There is one, `perfect-freehand@1.2.0` (`yarn.lock:7643`). |
| 21 | `f:packages/element/src/stickyNote.ts` | `g:workspaces` | 1 | right | Lines 1 and 21 import `@excalidraw/common` and `@excalidraw/math`, as 16. |
| 22 | `f:packages/element/src/textMeasurements.ts` | `f:packages/common/src/index.ts` | 1 | right | Line 1 imports `@excalidraw/common`. `packages/tsconfig.base.json` maps it to `./common/src/index.ts`, relative to `packages/`. |
| 23 | `f:packages/element/src/textMeasurements.ts` | `g:workspaces` | 1 | right | Line 1, as 16. |
| 24 | `f:packages/element/tests/cropElement.test.tsx` | `g:inputs.global` | 4 | right | A test of the default project. Every test depends on the global inputs. |
| 25 | `f:packages/element/tests/delta.test.tsx` | `c:packages/element/tests` | 1 | right | Its own directory's config hub. Lines 1 to 3 import workspace names, and read the same hub for `paths`. |
| 26 | `f:packages/element/tests/flowchart.test.tsx` | `r:packages/excalidraw/tests/helpers/api` | 1 | right | Line 5, `@excalidraw/excalidraw/tests/helpers/api`. `@excalidraw/excalidraw/*` maps it to `packages/excalidraw/tests/helpers/api`; the hub lands on `api.ts`. The alias gives the same path. |
| 27 | `f:packages/excalidraw/actions/actionBoundText.tsx` | `f:packages/common/dist/prod/index.js` | 1 | right | Line 1 imports `@excalidraw/common`. Besides `paths`, the resolver follows the workspace name to `packages/common`, whose `exports["."]` names `./dist/dev/index.js` (`development`) and `./dist/prod/index.js` (`production`, `default`). Both are absent (⊥). The import resolves through `paths`, as in 22. |
| 28 | `f:packages/excalidraw/actions/actionDuplicateSelection.tsx` | `c:packages/excalidraw/actions` | 1 | right | Its own config hub. |
| 29 | `f:packages/excalidraw/actions/actionFlip.ts` | `c:packages/excalidraw/actions` | 1 | right | As 28. |
| 30 | `f:packages/excalidraw/actions/actionToggleViewMode.tsx` | `c:packages/excalidraw/actions` | 1 | right | As 28. |
| 31 | `f:packages/excalidraw/clients.ts` | `r:packages/excalidraw/renderer/roundRect` | 1 | right | Line 8, `import { roundRect } from "./renderer/roundRect"`. |
| 32 | `f:packages/excalidraw/components/App.tsx` | `r:packages/excalidraw/actions/actionElementLink` | 1 | right | Line 288, `import { actionCopyElementLink } from "../actions/actionElementLink"`. |
| 33 | `f:packages/excalidraw/components/App.tsx` | `r:packages/excalidraw/components/App.duplicate` | 1 | right | Line 393, `import { AppDuplicate } from "./App.duplicate"`. `.duplicate` is no extension a runner knows, so the hub appends each one and lands on `App.duplicate.ts`. |
| 34 | `f:packages/excalidraw/components/ColorPicker/ColorPicker.tsx` | `p:yarn:react@*` | 1 | right | Line 3 imports `react`. `packages/excalidraw` lists `react` only under `peerDependencies`, so the import takes the name node. There is one copy, `react@19.0.0` (`yarn.lock:8044`). |
| 35 | `f:packages/excalidraw/components/ColorPicker/CustomColorList.tsx` | `r:packages/excalidraw/components/ColorPicker/colorTopPicksDnD` | 1 | right | Line 12, `from "./colorTopPicksDnD"`. |
| 36 | `f:packages/excalidraw/components/ColorPicker/PickerColorList.tsx` | `d:__mocks__` | 1 | right | Lines 1 and 2 import `clsx` and `react`. The resolver records the root `__mocks__` listing (absent, ⊥), where Jest finds a manual mock of a package without a `mock` call. |
| 37 | `f:packages/excalidraw/components/CursorHint.tsx` | `f:pnpm-workspace.yaml` | 1 | right | Lines 1, 2 and 4 are bare imports. The workspace map is read from the root `package.json` and `pnpm-workspace.yaml`. The latter is absent (⊥), and recorded. |
| 38 | `f:packages/excalidraw/components/DefaultSidebar.test.tsx` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 imports `react`. The importer's nearest `package.json` is `packages/excalidraw`'s, so that directory's `__mocks__` is recorded with the root's. Both are absent. |
| 39 | `f:packages/excalidraw/components/DiagramToCodePlugin/DiagramToCodePlugin.tsx` | `g:workspaces` | 1 | right | Line 1 imports `react`, as 16. |
| 40 | `f:packages/excalidraw/components/ElementCanvasButtons.tsx` | `c:packages/excalidraw/components` | 1 | right | Its own config hub. |
| 41 | `f:packages/excalidraw/components/FontPicker/FontPickerList.tsx` | `r:packages/excalidraw/components/dropdownMenu/DropdownMenuGroup` | 1 | right | Line 33, `from "../dropdownMenu/DropdownMenuGroup"`. |
| 42 | `f:packages/excalidraw/components/LockButton.tsx` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 imports `clsx`, as 38. |
| 43 | `f:packages/excalidraw/components/MagicButton.tsx` | `c:packages/excalidraw/components` | 1 | right | Its own config hub. |
| 44 | `f:packages/excalidraw/components/PasteChartDialog.tsx` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 imports `react`, as 38. |
| 45 | `f:packages/excalidraw/components/ScrollableList.tsx` | `d:packages/excalidraw/__mocks__` | 1 | right | Lines 1 and 2, as 38. |
| 46 | `f:packages/excalidraw/components/SearchMenu.tsx` | `p:yarn:react@*` | 1 | right | Line 3, as 34. |
| 47 | `f:packages/excalidraw/components/Sidebar/SidebarTabs.tsx` | `c:packages/excalidraw/components/Sidebar` | 1 | right | Its own config hub. Line 1's bare `radix-ui` reads the same hub for `paths`. |
| 48 | `f:packages/excalidraw/components/TTDDialog/TTDDialog.tsx` | `d:packages/excalidraw/__mocks__/@excalidraw` | 1 | right | Line 54, `import("@excalidraw/mermaid-to-excalidraw")`, a scoped package. Its manual mock would sit in `__mocks__/@excalidraw/`, so that listing (absent) is recorded too. No alias and no `paths` entry matches the name. |
| 49 | `f:packages/excalidraw/components/TTDDialog/mermaid-lang-lite.ts` | `p:npm:packages/excalidraw/node_modules/@codemirror/language` | 1 | right | Line 1. `packages/excalidraw` declares `@codemirror/language: ^6.0.0`, so the lookup is its own install location, locked at `6.12.2` (`yarn.lock:1063`). |
| 50 | `f:packages/excalidraw/components/TTDDialog/useTTDChatStorage.ts` | `g:workspaces` | 1 | right | Lines 1 and 2, as 16. |
| 51 | `f:packages/excalidraw/components/dropdownMenu/DropdownMenuItemLink.tsx` | `p:yarn:react@*` | 1 | right | Line 1, as 34. |
| 52 | `f:packages/excalidraw/components/dropdownMenu/DropdownMenuItemLink.tsx` | `r:packages/excalidraw/components/dropdownMenu/common` | 1 | right | Line 6, `from "./common"`; the hub lands on `common.ts`. |
| 53 | `f:packages/excalidraw/components/dropdownMenu/DropdownMenuTrigger.tsx` | `p:npm:packages/excalidraw/node_modules/radix-ui` | 1 | right | Line 3. `packages/excalidraw` declares `radix-ui: 1.4.3` (`yarn.lock:7922`), as 49. |
| 54 | `f:packages/excalidraw/components/dropdownMenu/dropdownMenuUtils.ts` | `d:packages/excalidraw/__mocks__` | 1 | right | Line 1 imports `react`, as 38. |
| 55 | `f:packages/excalidraw/components/main-menu/MainMenu.tsx` | `r:packages/excalidraw/i18n` | 1 | right | Line 7, `from "../../i18n"`; the hub lands on `i18n.ts`. |
| 56 | `f:packages/excalidraw/fonts/Xiaolai/index.ts` | `f:packages/excalidraw/fonts/Xiaolai/Xiaolai-Regular-a7accba310e821da5505f71c03b76bdb.woff2` | 1 | right | Line 198, `import _191 from "./Xiaolai-Regular-a7accba310e821da5505f71c03b76bdb.woff2"`, an exact file. Vite gives the test its asset URL, and `setupTests.ts:119` reads the file through `fs` when a test loads the font. |
| 57 | `f:packages/excalidraw/hooks/useScrollPosition.ts` | `p:yarn:react@*` | 1 | right | Line 2, as 34. |
| 58 | `f:packages/excalidraw/hooks/useStable.ts` | `f:package.json` | 1 | right | Line 1 imports `react`. The root `package.json` holds `workspaces`, so it is evidence of every bare import. |
| 59 | `f:packages/excalidraw/index-node.ts` | `u:packages/excalidraw/index-node.ts` | 1 | right | Line 5, `require("canvas")`. No `package.json` declares `canvas`, and `yarn.lock` has no entry for it (⊥). `scripts/build-node.js:28` bundles this file for Node; no test reaches it. |
| 60 | `f:packages/excalidraw/renderer/interactiveScene.ts` | `r:packages/excalidraw/renderer/roundRect` | 1 | right | Line 85, `from "../renderer/roundRect"`, its own directory. |
| 61 | `f:packages/excalidraw/renderer/staticSvgScene.ts` | `c:packages/excalidraw/renderer` | 1 | right | Its own config hub. |
| 62 | `f:packages/excalidraw/tests/MermaidToExcalidraw.test.tsx` | `f:packages/math/dist/dev/index.js` | 1 | right | Line 4 imports `@excalidraw/math`. As 27, with `packages/math`'s `exports`. |
| 63 | `f:packages/excalidraw/tests/arrowBinding.test.tsx` | `f:packages/math/dist/prod/index.js` | 1 | right | Line 7, as 62. |
| 64 | `f:packages/excalidraw/tests/colorTargets.test.ts` | `f:packages/common/src/index.ts` | 1 | right | Line 1, as 22. |
| 65 | `f:packages/excalidraw/tests/minimap.test.tsx` | `g:workspaces` | 1 | right | Lines 1, 2 and 4, as 16. |
| 66 | `f:packages/excalidraw/tests/queries/dom.ts` | `d:packages/excalidraw/__mocks__` | 1 | right | Lines 1 and 2 import `@testing-library/dom` and `@testing-library/react`, as 38. |
| 67 | `f:packages/excalidraw/tests/wrap.test.tsx` | `g:inputs.global` | 4 | right | A test of the default project. |
| 68 | `f:packages/excalidraw/wysiwyg/textWysiwyg.test.tsx` | `c:packages/excalidraw/wysiwyg` | 1 | right | Its own config hub. |
| 69 | `f:packages/utils/src/shape.ts` | `d:packages/utils/__mocks__` | 1 | right | Line 14 imports `points-on-curve`. The importer's package directory is `packages/utils`, as 38. |
| 70 | `f:scripts/build-locales-coverage.js` | `u:scripts/build-locales-coverage.js` | 1 | right | Line 24, ``require(`${__dirname}/../packages/excalidraw/locales/${currentLocale}`)``, a template with substitutions. |
| 71 | `f:scripts/buildUtils.js` | `g:workspaces` | 1 | right | Lines 3 and 4 require `esbuild` and `esbuild-sass-plugin`, as 16. |
| 72 | `f:scripts/release.js` | `u:scripts/release.js` | 1 | right | Lines 78 and 113, `require(getPackageJsonPath(…))`. |
| 73 | `f:setupTests.ts` | `p:yarn:@testing-library/react@*` | 1 | right | Line 6. The root `package.json` does not declare it (`packages/excalidraw`'s devDependencies do), so the import takes the name node: `@testing-library/react@16.2.0` (`yarn.lock:3330`). |
| 74 | `g:inputs.global` | `f:.env.development` | 4 | right | It matches the default global input `.env*`. Vitest runs in mode `test` and does not load it: a precision cost (item 4). |
| 75 | `g:inputs.global` | `f:.env.production` | 4 | right | As 74. |
| 76 | `g:inputs.global` | `f:.env.test` | 4 | right | `.env*`. Vite loads it for mode `test`; it sets `VITE_DEBUG_DOM`, which `setupTests.ts:24` reads. |
| 77 | `g:inputs.global` | `f:examples/with-script-in-browser/vite.config.mts` | 4 | right | It matches the default global input `**/{vite,vitest}.config.*`. No Vitest run reads it (item 4). |
| 78 | `g:inputs.global` | `f:excalidraw-app/vite.config.mts` | 4 | right | As 77. Its 12 aliases are the app build's (Runner aliases). |
| 79 | `g:inputs.global` | `f:package.json` | 4 | right | The default global input. |
| 80 | `g:inputs.global` | `f:scripts/stats/vite.config.mts` | 4 | right | As 77. |
| 81 | `g:inputs.global` | `f:setupTests.ts` | 4 | right | The golden config's `inputs.global`, from `test.setupFiles`. |
| 82 | `g:inputs.global` | `f:vitest.config.mts` | 4 | right | `**/{vite,vitest}.config.*`; the runner config. |
| 83 | `p:yarn:@babel/eslint-parser@7.26.8` | `p:yarn:eslint-visitor-keys@2.1.0` | 1 | right | Its entry (`yarn.lock:69`) lists `eslint-visitor-keys "^2.1.0"`, which `yarn.lock:5550` locks at 2.1.0. |
| 84 | `p:yarn:@babel/plugin-bugfix-v8-static-class-fields-redefine-readonly@7.25.9` | `p:yarn:@babel/helper-plugin-utils@7.26.5` | 1 | right | Its entry (`yarn.lock:283`) lists `"@babel/helper-plugin-utils" "^7.25.9"`, locked at 7.26.5 (`yarn.lock:172`). |
| 85 | `p:yarn:@sentry-internal/replay@9.0.1` | `p:yarn:@sentry/core@9.0.1` | 1 | right | Its entry (`yarn.lock:3130`) lists `"@sentry/core" "9.0.1"` (`yarn.lock:3149`). |
| 86 | `p:yarn:chalk@4.1.2` | `p:yarn:ansi-styles@4.3.0` | 1 | right | Its entry (`yarn.lock:4469`) lists `ansi-styles "^4.1.0"`, locked at 4.3.0 (`yarn.lock:3952`). |
| 87 | `p:yarn:eslint-plugin-react@7.37.4` | `p:yarn:object.entries@1.1.8` | 1 | right | Its entry, the `^7.27.1` one (`yarn.lock:5499`), lists `object.entries "^1.1.8"` (`yarn.lock:7397`). |
| 88 | `p:yarn:is-array-buffer@3.0.5` | `p:yarn:call-bound@1.0.3` | 1 | right | Its entry (`yarn.lock:6407`) lists `call-bound "^1.0.3"` (`yarn.lock:4382`). |
| 89 | `p:yarn:istanbul-lib-report@3.0.1` | `p:yarn:make-dir@4.0.0` | 1 | right | Its entry (`yarn.lock:6651`) lists `make-dir "^4.0.0"` (`yarn.lock:7113`). |
| 90 | `p:yarn:schema-utils@4.3.0` | `p:yarn:ajv-keywords@5.1.0` | 1 | right | Its entry (`yarn.lock:8393`) lists `ajv-keywords "^5.1.0"` (`yarn.lock:3901`). |
| 91 | `p:yarn:vite-plugin-checker@0.7.2` | `p:yarn:vscode-uri@3.1.0` | 1 | right | Its entry (`yarn.lock:9370`) lists `vscode-uri "^3.0.2"`, locked at 3.1.0 (`yarn.lock:9534`). |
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

20 files are uncertain, with 106 reasons in eight classes. Two files fall in more than one: `dev-docs/src/theme/ReactLiveScope/index.js` in the first two, and `packages/excalidraw/actions/actionProperties.tsx` in the three lexer classes. "Tests reaching" counts the tests that reach a file with a reason of the class. "Alone" counts the tests whose uncertain files all have reasons of that class only.

| Class | Reasons | Files | Tests reaching | Alone | Safe? |
|---|---|---|---|---|---|
| `<name> is not in yarn.lock` | 18 | 8 | 0 | 0 | Safe |
| `<name> is unresolved (not found)` | 7 | 4 | 0 | 0 | Safe |
| `<name> is unresolved (virtual module)` | 1 | 1 | 0 | 0 | Safe |
| `a dynamic import with a non-literal specifier is unresolved (non-literal)` | 1 | 1 | 107 | 0 | Safe |
| `a require import with a non-literal specifier is unresolved (non-literal)` | 7 | 5 | 154 | 47 | Safe |
| `lexer jsx-syntax` | 52 | 2 | 105 | 0 | Safe |
| `lexer unbalanced` | 4 | 1 | 105 | 0 | Safe |
| `lexer unterminated-jsx` | 16 | 1 | 105 | 0 | Safe |

**All 154 tests reach an uncertain file** and run on every plan.
- Each reaches `packages/excalidraw/subset/woff2/woff2-bindings.ts` through the global input `setupTests.ts`. Its `vi.mock` of `./packages/excalidraw/fonts/ExcalidrawFontFace` (line 102) is a mock site, and `fonts/ExcalidrawFontFace.ts` → `subset/subset-main.ts` → `subset/subset-shared.chunk.ts` → `subset/woff2/woff2-loader.ts` → `woff2-bindings.ts`.
- By their own imports alone, 108 tests reach an uncertain file, the first look's count (spec §5). 105 reach all four reached files. `packages/excalidraw/data/library.test.ts` reaches `i18n.ts` and `woff2-bindings.ts`, `packages/excalidraw/components/TTDDialog/common.test.ts` reaches `woff2-bindings.ts` only, and `packages/excalidraw/components/Trans.test.tsx` reaches `i18n.ts` only. The other 46 reach none.
- All eight classes are safe for one reason: an uncertain file is a seed of every plan, so every test that reaches it runs.

**`<name> is not in yarn.lock`: `dev-docs` and the Node entry.**
- **What:** 17 imports in 7 of the 10 lexed files of `dev-docs`, and `canvas` at `packages/excalidraw/index-node.ts:5`.
- **Why:** `dev-docs` is no workspace member. Its packages come from its own `dev-docs/yarn.lock`, and Trommel reads only root lockfiles (HANDOFF §11). Its `@site/…`, `@theme/…`, `@theme-original/…` and some `@docusaurus/…` names are Docusaurus's webpack aliases, which no lockfile knows. No `package.json` declares `canvas`.
- **Tests:** none reaches these files.
- **The other 3 lexed files of `dev-docs`** (2026-12-06): only `src/components/Highlight.js` has a bare import, `react`, which the root's `yarn.lock` also installs. So it takes the root's entry, not `dev-docs/yarn.lock`'s, and is not uncertain: Finding 4.

**`<name> is unresolved (not found)`: the built package.**
- **What:** 7 imports of `@excalidraw/excalidraw` and `@excalidraw/excalidraw/index.css`: 2 in `dev-docs/src/theme/ReactLiveScope/index.js`, 3 in `examples/with-nextjs/src/excalidrawWrapper.tsx`, and 1 each in `examples/with-script-in-browser/index.tsx` and `utils.ts`.
- **Why:** these files' tsconfigs map no `@excalidraw/*` name. So the resolver follows the workspace name to `packages/excalidraw/package.json`, whose `exports` name only `dist/` files for `.` and `./index.css`. `dist/` is build output, not in git.
- **At run time:** `examples/with-nextjs`'s `dev` and `build` scripts and the root's `start:example` run `build:packages` first, and Next.js or Vite then loads `dist/`. Docusaurus loads `@excalidraw/excalidraw@0.18.0` from `dev-docs/yarn.lock` (`:1738`).
- **Tests:** none.

**`<name> is unresolved (virtual module)`.** `excalidraw-app/index.tsx:3`, `import { registerSW } from "virtual:pwa-register"`, which `vite-plugin-pwa` serves in the app's Vite config. No test reaches the app's entry.

**`a dynamic import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** `packages/excalidraw/i18n.ts:101`, ``currentLangData = await import(`./locales/${currentLang.code}.json`)``.
- **Tests:** 107 reach it, through `i18n.ts`'s many importers. None reaches it alone, since all reach `woff2-bindings.ts` too.

**`a require import with a non-literal specifier is unresolved (non-literal)`.**
- **What:**
  - `packages/excalidraw/subset/woff2/woff2-bindings.ts:94` and `:97`, `require(["fs"].join())` and `require(["path"].join())`, in Emscripten glue copied from fonteditor-core, inside `if (ENVIRONMENT_IS_NODE)`. Folded, both are the builtins `fs` and `path`.
  - Four build scripts: `scripts/build-locales-coverage.js:24` (sample 70), `scripts/buildWasm.js:33` (`require(packagePath)`), `scripts/release.js:78` and `:113` (sample 72), and `scripts/updateChangelog.js:7` (`require(excalidrawPackage)`).
- **Tests:** all 154 reach `woff2-bindings.ts`, 47 of them through no other uncertain file. No test reaches a script.

**`lexer jsx-syntax`, `lexer unbalanced` and `lexer unterminated-jsx`: JSX elements with type arguments.**
- **What:** 72 diagnostics in two files. `packages/excalidraw/actions/actionProperties.tsx` has 61, from `<RadioSelection<StrokeWidthKey>` at line 737 and the same form at lines 886, 1604 and 1703. `packages/excalidraw/components/main-menu/DefaultItems.tsx` has 11, from `<DropdownMenuItemContentRadio<"contain" | "overlap">` at line 455 and `<DropdownMenuItemContentRadio<Exclude<InputDevice, "auto">>` at line 488.
- **Why:** TSX allows type arguments on a JSX element, and the lexer does not read them (spec §5). Its diagnostics run on from there, and any diagnostic makes the file uncertain.
- **Tests:** 105 reach both files, through `packages/excalidraw/index.tsx` and the actions. None alone.

## Known-gap patterns

The five counts of spec §6, from `summary.json`'s `patterns`:

| Pattern | Count | Where it falls |
|---|---|---|
| `unlexedImports`: imports of `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet files | 94 | 87 `.scss` and 7 `.css` imports: 79 in `packages/excalidraw`, 4 in `excalidraw-app` and 11 in `dev-docs` and `examples`. They are in 89 files: 74, 4 and 11. 8 of the imports, one per file, are in uncertain files, and none is in a test file. Finding 2 (fixed, DECISIONS 48). |
| `fileLinks`: `file:` dependencies outside the workspace | 0 | Nowhere: no `package.json` has a `file:` dependency (`git grep -n '"file:' 2c3dcc0 -- '*package.json'` finds nothing). |
| `createRequireSites` | 0 | Nowhere: `git grep -w createRequire 2c3dcc0` finds nothing. |
| `globBars`: `import.meta.glob` patterns containing `\|` | 0 | Nowhere: excalidraw has no `import.meta.glob` (`git grep -n 'import\.meta\.glob' 2c3dcc0` finds nothing). |
| `shadowedWorkspaces` | 0 | `yarn.lock` installs none of the ten workspace names or the root's (`excalidraw-monorepo`). Its `@excalidraw/*` entries are other packages (`eslint-config`, `markdown-to-text`, `mermaid-to-excalidraw`, `prettier-config`, `random-username`). `git grep -n -E '^"?(@excalidraw/[a-z-]+\|excalidraw-app\|with-nextjs\|with-script-in-browser\|excalidraw-monorepo)@' 2c3dcc0 -- yarn.lock` lists only those five, `random-username` twice. One instance lies outside the count, which reads root lockfiles only: `dev-docs/yarn.lock` installs `@excalidraw/excalidraw@0.18.0`, and Trommel sends `dev-docs/src/theme/ReactLiveScope/index.js:10` to the workspace instead. That file is uncertain and no test reaches it, so it can skip nothing. |

Two more gaps on M1's fix list:
- **`require` as a value** (`const r = require; r('./x')`, `foo(require)`), which gives no record and no uncertainty: **none on this pin.** `git grep -n -w require 2c3dcc0` over every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` file gives 69 lines, none in a declaration file. 60 are calls: 53 with a literal argument, and 7 with a non-literal one, the 7 reasons above. 3 are `require.resolve` calls in `dev-docs`, and 6 are comments.
- **The JSX automatic runtime:** every file with JSX, through tsconfig `jsx: react-jsx`. Finding 1.

## Precision costs for M4

Largest first: ordered by the tests a cost makes run on every plan, then by the tests one edit reruns.

1. **`packages/excalidraw/subset/woff2/woff2-bindings.ts:94` and `:97`: all 154 tests on every plan.**
   - `require(["fs"].join())` and `require(["path"].join())` are non-literal, so the file is uncertain. Folding the array's `join()` would give the builtins `fs` and `path`, which get no edge.
   - Every test reaches the file through `setupTests.ts`'s mock of `ExcalidrawFontFace` (Uncertain causes). Under Vitest the mock's factory runs only for a test that imports that module, but a mock site counts as an import, so every test depends on what the module reaches. 107 tests also reach the file through their own imports.
   - Until this cost goes, no excalidraw test can skip, and every other cost below is hidden.
2. **`packages/excalidraw/i18n.ts:101`, ``import(`./locales/${currentLang.code}.json`)``: 107 tests on every plan.**
   - Vite's dynamic-import-vars rule turns it into a glob import of `./locales/*.json`, which matches 58 files. Reading it as that glob would give edges to those files instead of uncertainty.
3. **JSX elements with type arguments: 105 tests on every plan.**
   - 72 lexer diagnostics in `actions/actionProperties.tsx` and `components/main-menu/DefaultItems.tsx` (Uncertain causes). The spec names this cost (§2, non-goals).
4. **The default global inputs and the setup file: all 154 tests on an edit to any of 9 files.**
   - `g:inputs.global` matches `package.json`, `.env.development`, `.env.production`, `.env.test`, `vitest.config.mts`, the three nested Vite configs and `setupTests.ts`.
   - Vitest reads `vitest.config.mts`, `setupTests.ts` and, for mode `test`, `.env.test`. It reads neither `.env.development` nor `.env.production`, and none of the three nested Vite configs.
   - Through these files every test reaches 788 nodes, 79 files and 610 package nodes among them. `excalidraw-app/vite.config.mts` alone brings 524 package nodes, its Vite plugins and their dependencies, so a bump of any of them reruns all 154.
   - A golden config cannot narrow these: `rulesOf` (`packages/cli/src/config.ts`) adds the defaults to the config's own.
5. **A file depends on its whole nearest `package.json`: all 154 tests on a version bump in any of 6.**
   - The root's, and `packages/{common,excalidraw,math}`'s, reach every test. So do `excalidraw-app`'s and `examples/with-script-in-browser`'s, through the nested Vite configs of item 4.
   - Hashing only the fields that change module semantics would fix it (HANDOFF §11).
6. **Uncertain files that no test needs: 0 tests.**
   - 31 reasons in 16 files: 7 under `dev-docs`, 3 under `examples`, `excalidraw-app/index.tsx`, `packages/excalidraw/index-node.ts` and 4 scripts.
7. **Probes that stay absent: 0 tests today.**
   - Each bare import of a workspace name probes, besides its `paths` target, the member's `exports` targets under `dist/` (samples 27, 62 and 63). `dist/` is build output, so they stay ⊥.
   - Every bare import of a package depends on the root `__mocks__` listing and on its own package directory's. excalidraw has no `__mocks__` directory (`git ls-tree -r --name-only 2c3dcc0 | grep __mocks__` finds nothing). One added at the root would rerun every importer of a package.
8. **The coarse `createRequire` rule (DECISIONS 41): 0 files on excalidraw.**
   - No file names it: `git grep -w createRequire 2c3dcc0` finds nothing (Known-gap patterns).

## Findings

### 1. Imports added by the JSX automatic runtime are invisible

- **What:** Vite's esbuild transform adds an import from `react` to every file with JSX: `react/jsx-runtime`, or `react/jsx-dev-runtime` in development.
  - The root `tsconfig.json` and `packages/tsconfig.base.json` set `jsx: react-jsx`, with no `jsxImportSource`, so the source is `react`.
  - `vitest.config.mts` has no plugin, so esbuild takes `jsx` from each file's tsconfig. No file has a `@jsx` pragma (`git grep -n @jsx 2c3dcc0` finds nothing).
  - 92 of the 154 tests are `.tsx` files. Of the 329 lexed `.tsx` and `.jsx` files, 150 import neither `react` nor `react/*` themselves.
- **Where it bites:** nowhere on this pin. The implicit import's target is the installed `react`, not a repository file. Every test reaches `p:yarn:react@*` (one copy, `react@19.0.0`) through `setupTests.ts` → `packages/excalidraw/tests/helpers/mocks.ts`, which imports `react`; 109 also reach it through their own imports. So a change to react's entry reaches all 154 tests, and the gap can skip none of them.
- **Why unsafe in general:** a runtime import that the lexer misses without marking the file uncertain (spec §2). The oracle does not see it either, so the check reports nothing, and there is no `accepted.json` entry.
- **The planned fix:** HANDOFF §8, the JSX automatic-runtime entry of M1's fix list, with a design of its own: tsconfig `jsx`/`jsxImportSource` and the `@jsxImportSource` pragma become implicit imports of `<source>/jsx-runtime` and `<source>/jsx-dev-runtime`.
  - On excalidraw the tsconfig does all the work, and the source is the package `react`, so the fix adds `p:` edges.
- **The fix (2026-12-07, DECISIONS 44).** Every lexed `.tsx` and `.jsx` file, and every `.js` file where the lexer saw JSX, now links `react/jsx-runtime` and `react/jsx-dev-runtime` to react's package node, with no new uncertainty.
- **Status:** `fixed in 043e9f0` (DECISIONS 44).

### 2. Stylesheets' own imports are not followed (M6, probe 3)

- **What:** Trommel lexes no stylesheet, so an imported stylesheet is a plain target, and its own `@use` and `@import` are not followed.
  - `patterns.unlexedImports` counts 94 imports: 87 of `.scss` and 7 of `.css` files, in 89 files, landing on 85 distinct stylesheets.
  - 55 of those 85 `@use` or `@import` another stylesheet, mostly `packages/excalidraw/css/variables.module.scss`.
  - Three stylesheets are reached only that way, so they are no nodes: `packages/excalidraw/css/variables.module.scss`, `packages/excalidraw/css/theme.scss` and `packages/excalidraw/components/TTDDialog/Chat/Chat.scss`.
- **Where:**
  - 79 imports in `packages/excalidraw`, and 4 in `excalidraw-app` (`App.tsx:148`, `collab/CollabError.tsx:8`, `components/AppSidebar.tsx:9`, `share/ShareDialog.tsx:24`), each a side-effect import.
  - 11 in `dev-docs` and `examples`, 7 of them in uncertain files.
  - None in a test file. 106 tests reach an imported stylesheet.
- **Why it can skip no test of this suite:**
  - Vitest empties every stylesheet that `test.css` does not include. The config sets no `test.css`, and the default includes none. So no test loads a stylesheet's content or its `@use` chain. This was read in the `vitest:css-disable` plugin of Vitest 5.1.0, the copy Trommel's own checkout installs; Vitest 3.0.6 is not in git and is assumed to do the same.
  - DECISIONS 29's backstop also covers the three that are no nodes: an edit to one is an unmapped input, and escalates `packages/excalidraw`.
  - Today every test runs anyway (Uncertain causes).
- **Why unsafe in general:** a file kind that can import, whose imports are never followed and never flagged (HANDOFF §11). A runner that processes stylesheets loads files that the graph does not link.
- **The planned fix:** §8.1, "File kinds that can import but are not lexed" (M6, probe 3). The review recommends making the importer uncertain. For stylesheets §8.1 allows following `@import` instead: here uncertainty would add 81 uncertain files, 73 in `packages/excalidraw`, 4 in `excalidraw-app` and 4 in `examples`.
- **Now:** each of the 85 stylesheets is scanned, and what it loads is followed in turn, to every candidate a preprocessor may pick (DECISIONS 48). That adds 694 static edges from stylesheets: 222 to `.scss` paths, 208 each to `.sass` and `.css` paths, 50 to `.module` paths and 2 to extensionless paths (most of these are absent candidates), and 4 to the `Assistant` `.woff2` fonts by `url()`. 32 files are new nodes, reached only that way: the three stylesheets above, the four fonts, and 25 absent candidates such as `packages/excalidraw/css/_theme.scss` and `variables.module/_index.scss`, whose appearing would change what Sass loads. No stylesheet here is uncertain, and no test is forced.
- **Status:** `fixed in d6e55d8 and e152c77` (DECISIONS 48).

### 3. Tests that read repository files at run time

- **What and where:**
  - `excalidraw-app/tests/appRoutes.test.ts:11` reads the root `vercel.json` through `fs.readFileSync`.
  - `packages/excalidraw/tests/helpers/api.ts:509` and `:519` (`API.readFile`, `API.loadFile`) read files below `packages/excalidraw/tests/`. `export.test.tsx`, `fileDrop.test.tsx`, `flip.test.tsx`, `history.test.tsx`, `image.test.tsx` and `library.test.tsx` use it on `fixtures/*.png`, `fixtures/*.svg` and `fixtures/fixture_library.excalidrawlib`.
  - Vitest reads each test's snapshots: 23 `.snap` files in `__snapshots__` directories.
  - None of these files is a node. The font files that `setupTests.ts:119` reads through `fs` are nodes: they are the `.woff2` assets that the font modules import (sample 56).
- **Why not blocking M1:** a file read through `fs` or by the runner is none of the import kinds the engine models. What static analysis cannot see by design does not block M1 (spec §2): each such skip is an unproven would-skip, and M2's records close it.
- **Hidden today:** every test reaches an uncertain file, so all 154 run on every plan, and none of these would-skips is live.
- **Worth knowing:** without the uncertainty, DECISIONS 29's backstop would still catch them, coarsely. Each of these files is no node, so an edit to one is an unmapped input that escalates its owning package: the root for `vercel.json`, which runs every test, and `packages/excalidraw` for the fixtures and its 18 snapshot files. Each other snapshot escalates the package that holds it.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it

### 4. A nested project's lockfile is not read (added 2026-12-06)

- **What:** `dev-docs` is a Yarn project of its own, with its own `package.json` and `yarn.lock`, and no workspace member (the root's `workspaces` are `excalidraw-app`, `packages/*` and `examples/*`). Trommel reads only the root lockfile (HANDOFF §11), so a bare import in `dev-docs` resolves against the root's `yarn.lock`.
  - A name the root does not know is uncertain: 7 of the 10 lexed files of `dev-docs` (Uncertain causes).
  - A name the root also installs takes the root's entry. `dev-docs/src/components/Highlight.js:1`, `import React from "react"`, is in a file that is not uncertain, and its one `p:` edge is to `p:yarn:react@*`, which links the root's only copy, `react@19.0.0` (`yarn.lock:8044`). But `dev-docs/package.json:26` declares `react: 18.2.0`, and `dev-docs/yarn.lock:7619` installs `react@18.2.0`, the copy Docusaurus loads.
  - The other two files that are not uncertain, `sidebars.js` and `src/initialData.js`, have no bare import.
  - How it was found: for every lexed file below `dev-docs` that is not uncertain, its edges to `p:` nodes in the map.
- **Where it bites:** nowhere on this pin.
  - No test reaches any file of `dev-docs`, and no Vitest run loads one.
  - `dev-docs/yarn.lock` is no node of the map. So a change to it is an unmapped input, which escalates the root (DECISIONS 29) and runs all 154 tests.
- **Why unsafe in general:** a missing edge to the lockfile entry that an import goes through (spec §2), the class of prettier's Finding 2. Where the nested lockfile is a node and some test reaches it, a test that loads the importer but does not reach that file skips when only the nested lockfile changes. No oracle sees it: the check installs no package (spec §7.2), so there is no `accepted.json` entry.
- **Not an instance: `examples/with-nextjs/yarn.lock`.** The fix's design must tell it apart.
  - `examples/with-nextjs` is a workspace member, and the root's install is Yarn 1.22.22 (`packageManager`). Yarn 1 installs a workspace from the root's `yarn.lock` and ignores a member's own.
  - That lockfile is also stale. It locks `next@14.0.4` (line 149), `react@^18` (line 200) and `@excalidraw/excalidraw@workspace:^` at 0.17.2 (line 5). Meanwhile `examples/with-nextjs/package.json` declares `next: 14.1` and `react: 19.0.0`, and does not declare `@excalidraw/excalidraw`.
  - Trommel links `src/app/page.tsx` and `src/pages/excalidraw-in-pages.tsx` to the member's own `next`, `p:npm:examples/with-nextjs/node_modules/next`, which the root's `yarn.lock` locks at 14.1.4 (`next@14.1:`, line 7285). That is the copy the install gives.
  - A fix that resolved through every directory's own lockfile would take this one's stale entries. Making such imports uncertain would be safe, but it would cost precision.
- **The planned fix:** HANDOFF §8, item 8, "nested project lockfiles".
- **Status:** fixed on 2026-12-10 (DECISIONS 47): `Highlight.js` is uncertain and depends on `dev-docs/yarn.lock`.
