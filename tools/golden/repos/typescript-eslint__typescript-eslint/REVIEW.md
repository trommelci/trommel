# typescript-eslint/typescript-eslint: review (final pass)

- **Pin:** commit `c4bddb15e6c019470db5ac00eed6a0a5bcff7996`, tree `95d36bfde42f7697becb15916d44426c7267263f`. The golden commit `676c693af45f0a08cefe551539cf09ac01134ba1` (tree `5952ac0b200c74bfc9c99be5b1dd6958f6ed765d`) adds only `trommel.config.json`.
- **Engine:** `trommel-static-6`.
- **The map:** 7,400 files, 2,814 lexed, 332 tests, 14,654 nodes, 34,853 edges (34,493 static, 360 declared), 550 uncertain files, 332 tests that reach one.
- **The check:** 2,213 files, 51 unparsed, 2,067 sites, 9,952 resolutions, 0 disagreements. `accepted.json` is empty.
- **Who:** the builder wrote this final pass on 2026-12-11. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **How:**
  - This pass replaces the first pass of 2026-12-05 and its dated corrections of 2026-12-06 to 2026-12-11, which git keeps. The pin and the golden config did not move, so every source citation of the first pass still holds at the pin.
  - Every source was read at the pin with `git -c core.longpaths=true -C .trommel/golden/typescript-eslint__typescript-eslint show c4bddb1:<path>` (some fixture paths are too long for Windows without `core.longpaths`), and every claim of absence below names its command, run at the pin. Lockfile edges were read in `pnpm-lock.yaml`.
  - A scratch script rebuilt the map of the golden commit through the CLI's `graph --rev`. Its SHA-256 equals `summary.json`'s `map.jsonSha256`. From that map it counted the tests per uncertain class, once on the map and once with the edges of `g:inputs.global` left out ("by own imports"), sized the escalations as `packages/core/src/select/plan.ts` computes them (reach judged without the lockfile node), and recounted what the setup files reach and what narrowing them would free.
  - The uncertain files, reasons and classes are those of the first pass: 550 files and 649 reasons in 11 keys, with the same tests per class. The fixes since added edges and package nodes, and no uncertain file.
  - A second script diffed the summary's sample against the first pass's table. 95 of the 100 edges were in it: their reasons are carried over, renumbered, and checked against the current map (each edge and provenance exists, and each reason that calls a file uncertain matches its `u:` node). The 5 new edges were read in the source and in `pnpm-lock.yaml`.

## Config

**The inclusion rule** (the same for all six): the suites of the root runner config and of each workspace's `test` script, Vitest and Jest only, minus type tests.

**The runner.** Vitest 5.1.0: the root devDependency `vitest: catalog:` takes `^5.0.3` from the catalog in `pnpm-workspace.yaml`, and `pnpm-lock.yaml` locks 5.1.0. The root `test` script is `nx run-many -t test --exclude integration-tests website website-eslint` (`package.json:48`), and `test-integration` is `nx run integration-tests:test` (`:50`). Each of the 16 workspaces with a Vitest config has the `test` script `pnpm -w exec nx test`. nx runs a project's `test` target as Vitest with its `vitest.config.mts`, after `^build` (`nx.json:86-97`). The root package's own `test` target runs `vitest` with `tools/vitest.config.mts` (`package.json:166-175`). CI runs the unit tests one package at a time (`pnpm exec nx test <package>`, `.github/workflows/ci.yml:388` and `:393`) and the integration tests in a job of their own (`pnpm run test-integration`, `ci.yml:288`).

**Where the projects come from.**
- The root `vitest.config.mts` sets `test.projects` to `packages/*/vitest.config.mts` minus website, website-eslint and types, plus `tools/vitest.config.mts` (lines 28-34). With `projects` set, the root runs no tests of its own.
- `packages/website` and `packages/website-eslint` have no Vitest config. `packages/types/vitest.config.mts` sets `passWithNoTests`, and the package has no test file.
- Every project config merges `vitest.config.base.mts`: `include: ['**/*.test.?(c|m)ts?(x)']` (line 17), `setupFiles: ['console-fail-test/setup']` (line 24) and `typecheck.include: ['**/*.test-d.?(c|m)ts?(x)']` (lines 28-30). Each project sets `test.dir` to its tests directory, so the golden config's `root` is that directory.

**The projects.** The golden config writes the base include as `**/*.test.{ts,cts,mts,tsx,ctsx,mtsx}` in every project. Its exclude is `**/node_modules/**` and `**/.git/**`, Vitest 5's default, which eslint-plugin spreads as `configDefaults.exclude` and typescript-estree as `defaultExclude`.

| Project | Runner config | `root` | Setup files | Tests | Notes |
|---|---|---|---|---|---|
| ast-spec | `packages/ast-spec/vitest.config.mts` | `packages/ast-spec/tests` | `tests/util/setupVitest.mts`, `tests/util/custom-matchers/custom-matchers.ts` | 1 | `typecheck.enabled` with `tsconfig.spec.json`: its 4 `*.test-d.ts` are type tests. |
| eslint-plugin | `packages/eslint-plugin/vitest.config.mts` | `packages/eslint-plugin/tests` | `tsx/cjs`, a package | 198 | Windows CI excludes `./rules/**/*` and `./eslint-rules/**/*` (line 32). TypeScript 4.8 skips two rule tests (line 34) and narrows the include to `./rules/**/*.test.ts` (line 48). |
| eslint-plugin-internal | `packages/eslint-plugin-internal/vitest.config.mts` | `packages/eslint-plugin-internal/tests` | none | 11 | |
| integration-tests | `packages/integration-tests/vitest.config.mts` | `packages/integration-tests/tests` | `globalSetup: ./tools/pack-packages.ts` | 12 | The root `test` script excludes it; `test-integration` and the root config's `projects` run it. Finding 5. |
| parser | `packages/parser/vitest.config.mts` | `packages/parser/tests/lib` | none | 3 | `test.dir` is `tests/lib`. |
| project-service | `packages/project-service/vitest.config.mts` | `packages/project-service/tests` | none | 3 | |
| rule-schema-to-typescript-types | `packages/rule-schema-to-typescript-types/vitest.config.mts` | `packages/rule-schema-to-typescript-types/tests` | none | 1 | `passWithNoTests`. |
| rule-tester | `packages/rule-tester/vitest.config.mts` | `packages/rule-tester/tests` | none | 3 | A Vite plugin serves two virtual modules (Runner aliases). |
| scope-manager | `packages/scope-manager/vitest.config.mts` | `packages/scope-manager/tests` | `tests/test-utils/serializers/index.ts`, `tests/test-utils/custom-matchers/custom-matchers.ts` | 37 | Its `benchmark` options serve `tests/populate-globals-from-lib.bench.ts`, which `vitest bench` runs, not `test`. |
| tsconfig-utils | `packages/tsconfig-utils/vitest.config.mts` | `packages/tsconfig-utils/tests` | none | 1 | |
| type-utils | `packages/type-utils/vitest.config.mts` | `packages/type-utils/tests` | `tests/test-utils/custom-matchers/custom-matchers.ts` | 13 | Windows CI narrows the include to `./tests/TypeOrValueSpecifier.test.ts` (lines 28-37). |
| typescript-eslint | `packages/typescript-eslint/vitest.config.mts` | `packages/typescript-eslint/tests` | none | 4 | `typecheck.enabled`: `tests/type-compatibility.test-d.ts` is a type test. |
| typescript-estree | `packages/typescript-estree/vitest.config.mts` | `packages/typescript-estree/tests/lib` | `tests/test-utils/custom-matchers/custom-matchers.ts`, `tests/test-utils/tsgo-backend.mts` | 34 | `test.dir` is `tests/lib`. Two excludes depend on the environment (below); the 9 `native-*.test.ts` are in. |
| utils | `packages/utils/vitest.config.mts` | `packages/utils/tests` | none | 8 | `typecheck.enabled`: `tests/ts-eslint/Rule.test-d.ts` is a type test. |
| visitor-keys | `packages/visitor-keys/vitest.config.mts` | `packages/visitor-keys/tests` | none | 1 | |
| tools | `tools/vitest.config.mts` | `tools/scripts` | none | 2 | `merge-sponsors.test.mts` and `native-preview-pin.test.mts`. |

Every project also has the base config's `console-fail-test/setup`. The 332 tests are 329 `.ts` files and 3 `.mts` files (the two of tools and `packages/eslint-plugin/tests/docs.test.mts`). Task 10 computed the set three ways (the runner's matching emulated, the oracle's matcher, Trommel's `discoverTests`) and got 332 each, and its final review recounted it. Counting the map's tests by directory gives the same.

**The environment.** These settings depend on the environment. A plain local run on a current Node meets none of their conditions but `require_module`'s, and the golden config copies that run:
- typescript-estree excludes `parse.project-true.test.ts` when `TYPESCRIPT_ESLINT_PROJECT_SERVICE` is set (lines 18-20). It is not set, so the file is in.
- typescript-estree excludes `native-*.test.ts` unless `process.features.require_module` is true (line 21). That flag is true where Node loads ES modules through `require` without a flag (Node 20.19, 22.12 and later), and false or missing on older versions. The repository's own `engines` range, `^18.18.0 || ^20.9.0 || >=21.1.0` (`package.json:54-55`), admits both kinds, and CI's unit-test matrix runs Node 18 and 24 (`ci.yml:364`). The golden config takes the variant where the flag is true, so the 9 files are in.
- The Windows CI entries of eslint-plugin and type-utils need `process.platform === 'win32'` and `CI`.
- eslint-plugin's TypeScript 4.8 entries need `ts.version` to start with `4.8.`. `pnpm-workspace.yaml` overrides `typescript` with `npm:@typescript/typescript6@6.0.2`, so a plain install gets 6.0.2; CI's oldest-TypeScript job installs 4.8.
- `GITHUB_ACTIONS` changes only the reporters and coverage. `TYPESCRIPT_ESLINT_EXPERIMENTAL_BACKEND=tsgo` changes only what `tsgo-backend.mts` loads, through its literal `import('../../src/native/index.js')`, which the map has either way.

**`inputs.global`:** the eight setup files that are repository files, as the table lists them: ast-spec's two, integration-tests' `globalSetup`, scope-manager's two, type-utils' one and typescript-estree's two. In the runner each serves only its own project; the golden config makes each an input of every test (Precision costs, item 1). The two package setup files, `console-fail-test/setup` and `tsx/cjs`, are no repository files (Runner aliases). Every runner config already matches the default global input `**/{vite,vitest}.config.*`.

**Left out:**
- The type tests: `packages/ast-spec/tests/{AssignmentOperatorToText,BinaryOperatorToText,PunctuatorTokenToText,ast-node-types}.test-d.ts`, `packages/typescript-eslint/tests/type-compatibility.test-d.ts` and `packages/utils/tests/ts-eslint/Rule.test-d.ts`, which the three configs with `typecheck.enabled` check.
- `packages/types`: no test file, and the root config excludes it. Its `test` script runs nx, and its config's `passWithNoTests` lets that pass.
- `packages/website`, `packages/website-eslint` and `packages/tseslint.com`: no Vitest config and no `test` script.
- `packages/scope-manager/tests/populate-globals-from-lib.bench.ts`: a benchmark.
- `git ls-tree -r --name-only c4bddb1` lists no other `*.test.*`, `*.test-d.*` or `*.spec.*` file outside the 16 roots.

## Runner aliases

**None.** The first pass read all 19 Vitest configs: the root `vitest.config.mts`, `vitest.config.base.mts`, `tools/vitest.config.mts` and the 16 under `packages/`, `packages/types/vitest.config.mts` included, which the root config excludes. Besides `root`, `test.dir` and `test.name`, they set `projects` (the root), `coverage`, `diff`, `globals`, `include`, `exclude`, `isolate`, `reporters`, `setupFiles`, `globalSetup`, `testTimeout`, `typecheck`, `passWithNoTests`, `benchmark`, `unstubEnvs`, `unstubGlobals` and `watch`, and rule-tester's `plugins`.
- None has a `resolve` key, `test.alias`, `test.deps`, `server.deps` or `ssr`. `git grep -n -E "alias|moduleNameMapper|conditions|mainFields|dedupe|resolve:|deps:|resolveId|server\.|ssr" c4bddb1 -- '*.config.*'` gives 2 lines: the lint rule name `vitest/no-alias-methods` at `eslint.config.mjs:377`, and rule-tester's `resolveId` at `packages/rule-tester/vitest.config.mts:47` (below).
- There is no Jest config, so no `moduleNameMapper`. `git ls-tree -r --name-only c4bddb1` lists no `jest.*`, `vite.config.*`, `vitest.workspace.*`, `vitest.setup.*` or `.env*` file.
- No `package.json` has an `imports` field (`git grep -l -E '"imports"\s*:' c4bddb1 -- '*package.json'` finds nothing). Every workspace's `exports` uses only the conditions `types` and `default`, and no config sets custom conditions.
- No tsconfig that a runner reads sets `paths` (Governing tsconfig).

Three things change what a test loads without being runner aliases:
- **rule-tester's plugin** `virtual-dependency-totally-real-dependency-package-json` (`packages/rule-tester/vitest.config.mts:11-58`). Its `resolveId` returns `totally-real-dependency/package.json` and `totally-real-dependency-prerelease/package.json` as module ids, and its `load` serves a JSON text for each (versions `10.0.0` and `10.0.0-rc.1`). The two names appear only in `vi.mock` calls at `packages/rule-tester/tests/RuleTester.test.ts:35` and `:39`. Trommel resolves neither to a file: "line 35: totally-real-dependency is not in pnpm-lock.yaml", and the same for line 39, so the test is uncertain. There is no file target to disagree with, and uncertainty runs the test: safe. `src/utils/dependencyConstraints.ts:25` requires `` `${packageName}/package.json` ``, a non-literal load, so that file is uncertain too.
- **`tsx/cjs`** in eslint-plugin's `setupFiles` (line 41), with the comment "To support `require` calls of the rules lazy loading." `packages/eslint-plugin/src/rules/index.ts` loads its 137 rules with `require('./<rule>')`, and tsx's hook lets Node's `require` load the `.ts` file. Trommel resolves each such literal `require` to the same `.ts` file (samples 95 and 96). tsx also reads `paths` from the tsconfig it finds; the root `tsconfig.json`, `packages/eslint-plugin/tsconfig.json` and the `tsconfig.base.json` that both extend set none.
- **The two package setup files** are named by string, so the map has no edge from a config to them. tsx's lockfile entry `tsx@4.23.12` is reached by every test anyway, as a dependency in vite's entry (`vite@7.3.6(…)(tsx@4.23.12)…`). `console-fail-test@0.10.0` is reached by no test but through the lockfile node. A bump of it changes an entry that every test reaches through that node (DECISIONS 45), and the planner, which judges reach without the node, also escalates the root (DECISIONS 29), so every test runs either way (Precision costs, items 7 and 8). A change of its range in the root `package.json` reruns every test through the global input.

## Governing tsconfig

Trommel reads only the nearest `tsconfig.json` (HANDOFF §11). Of the 2,814 lexed files:
- **2,710 are governed by their package's `tsconfig.json`**, 18 of them: ast-spec 1,205, scope-manager 523, eslint-plugin 441, website 127, typescript-estree 97, parser 86, utils 49, type-utils 38, eslint-plugin-internal 30, rule-tester 30, integration-tests 23, typescript-eslint 14, rule-schema-to-typescript-types 12, website-eslint 11, project-service 8, types 6, tsconfig-utils 5 and visitor-keys 5. Each is a solution config: `extends: ../../tsconfig.base.json`, `files: []`, `include: []` and 1 to 3 `references` (its `tsconfig.build.json`, `tsconfig.spec.json`, and in some a tools config). It is the nearest config of every test but the two of tools.
- **19 are governed by the root `tsconfig.json`:** `eslint.config.mjs`, `knip.ts`, `vitest.config.mts`, `vitest.config.base.mts` and 15 files under `tools/`, the two tools tests among them. That file is a solution config too: `extends: ./tsconfig.base.json`, `files: []` and 19 `references`, to the 18 package configs and `tsconfig.repo-config-files.json`.
- **85 have a fixture's `tsconfig.json` nearest,** 41 configs under `tests/fixtures` of eslint-plugin (11), typescript-estree (19), integration-tests (8), eslint-plugin-internal, parser and type-utils (1 each). The tests hand these projects to TypeScript at run time (Finding 5); no runner reads them.

**`paths` in two configs, neither the nearest of any file.** `git grep -n -E '"(paths|baseUrl|rootDirs|customConditions|moduleSuffixes)"' c4bddb1 -- '*.json'` gives 2 lines: `tsconfig.repo-config-files.json:8` (`@site/*` to `./packages/website/*`) and `packages/website/tsconfig.build.json:10` (`@site/*` to `./*`). Both are referenced configs. `git grep -n "@site/" c4bddb1` gives 25 lines:
- 8 runtime imports in 8 website files, such as `packages/website/src/components/RulesTable/index.tsx:6` and `packages/website/src/pages/play.tsx:2`. Docusaurus maps `@site` to the website directory. Each file is uncertain ("@site/src is not in pnpm-lock.yaml", or `@site/data`), and no test reaches any. Reading the website's `paths` would resolve them, a precision gain only.
- 8 `import type` lines: 5 in website files, and 3 in `tools/scripts` (`generate-sponsors.mts:1`, `merge-sponsors.mts:1` and the test `merge-sponsors.test.mts:1`). They load nothing at run time.
- 6 lines in docs that Docusaurus compiles and Trommel does not lex: `docs/maintenance/Team.mdx:6` and `:7`, `packages/eslint-plugin/docs/rules/README.md:19`, and line 12 of `no-dupe-class-members.mdx`, `no-invalid-this.mdx` and `no-redeclare.mdx` in the same directory.
- `knip.ts:185`, a string pattern, and the two `paths` entries.

So reading only the nearest file changes no resolution that a test depends on.

**What the configs do set.** `tsconfig.base.json` sets `module` and `moduleResolution` to `NodeNext`, and `include` and `exclude` with `${configDir}`. `tsconfig.build.json` sets `rootDir: ${configDir}/src` and `outDir: ${configDir}/dist`, the mapping that Precision costs, item 2 needs. `jsx` is set only by fixture configs and by the website's `tsconfig.build.json` (`jsx: react`), and `jsxImportSource` only by `packages/integration-tests/fixtures/vue-jsx/tsconfig.json` (`vue`), whose directory holds no `.jsx` or `.tsx` file. Since DECISIONS 44 the JSX automatic runtime takes its source from the nearest tsconfig chain, else `react`, so every file with JSX here gets `react` (Known-gap patterns).

## Sampled edges

The summary's 100 edges, in its order. Provenance 1 is static and 4 is declared. A ⊥ target is a path or name that does not exist, recorded so that its appearing changes the importer. The sample covers 11 strata (from-kind > to-kind), 9 or 10 edges each.

**Verdict: 100 right, 0 wrong.**

| # | From | To | Prov. | Verdict | Reason |
|---|---|---|---|---|---|
| 1 | `c:packages/ast-spec/src/declaration/ExportNamedDeclaration/fixtures/_error_/braced-number-literal-with-source` | `f:packages/ast-spec/package.json` | 1 | right | The nearest `package.json`. The 6 levels below `packages/ast-spec` hold no `package.json` and no `tsconfig.json`, each recorded as absent. The hub also holds `packages/ast-spec/tsconfig.json` and the `tsconfig.base.json` it extends. |
| 2 | `c:packages/ast-spec/src/declaration/VariableDeclaration/fixtures/const-destructure-type-init` | `f:packages/ast-spec/tsconfig.json` | 1 | right | The nearest `tsconfig.json`, with 5 absent levels below it. A solution config, which Trommel reads as the directory's config all the same (Governing tsconfig). |
| 3 | `c:packages/ast-spec/src/expression/TSSatisfiesExpression/fixtures/chained-satisfies` | `f:packages/ast-spec/tsconfig.json` | 1 | right | As 2. |
| 4 | `c:packages/ast-spec/src/jsx/JSXAttribute/fixtures/fragment-with-children` | `f:packages/ast-spec/tsconfig.json` | 1 | right | As 2. |
| 5 | `c:packages/ast-spec/src/jsx/JSXMemberExpression` | `f:packages/ast-spec/package.json` | 1 | right | The nearest `package.json`, with 3 absent levels below it. |
| 6 | `c:packages/ast-spec/src/legacy-fixtures/basics/fixtures/private-fields-in-in` | `f:tsconfig.base.json` | 1 | right | The nearest `tsconfig.json`, `packages/ast-spec/tsconfig.json`, extends `../../tsconfig.base.json`, so the hub holds both. |
| 7 | `c:packages/ast-spec/src/legacy-fixtures/types/fixtures/constructor` | `f:packages/ast-spec/package.json` | 1 | right | The nearest `package.json`, with 5 absent levels below it. |
| 8 | `c:packages/ast-spec/src/legacy-fixtures/types/fixtures/optional-variance-in-and-out` | `f:packages/ast-spec/package.json` | 1 | right | As 7. |
| 9 | `c:packages/ast-spec/src/type/TSMappedType/fixtures/readonly-minus` | `f:packages/ast-spec/tsconfig.json` | 1 | right | As 2. |
| 10 | `c:packages/scope-manager/tests/fixtures/type-declaration` | `f:packages/scope-manager/package.json` | 1 | right | The nearest `package.json`, with 3 absent levels below it. |
| 11 | `f:eslint.config.mjs` | `f:packages/ast-spec/src/declaration/ExportNamedDeclaration/fixtures/_error_/assertion/fixture.ts` | 1 | right | Line 24, `const __dirname = url.fileURLToPath(new URL('.', import.meta.url))`, names the repository root, so the file depends on all 7,400 files (DECISIONS 26). The path is ESLint's `tsconfigRootDir` (line 89). No test reaches the file. |
| 12 | `f:eslint.config.mjs` | `f:packages/ast-spec/src/declaration/VariableDeclaration/fixtures/const-id-init/snapshots/2-TSESTree-Tokens.shot` | 1 | right | As 11. |
| 13 | `f:eslint.config.mjs` | `f:packages/ast-spec/src/legacy-fixtures/basics/fixtures/arrow-function-with-type-parameters/snapshots/4-Babel-Tokens.shot` | 1 | right | As 11. |
| 14 | `f:eslint.config.mjs` | `f:packages/ast-spec/src/legacy-fixtures/basics/fixtures/class-with-accessibility-modifiers/fixture.ts` | 1 | right | As 11. |
| 15 | `f:eslint.config.mjs` | `f:packages/ast-spec/src/legacy-fixtures/errorRecovery/fixtures/_error_/empty-type-parameters-in-method-signature/snapshots/1-TSESTree-Error.shot` | 1 | right | As 11. |
| 16 | `f:eslint.config.mjs` | `f:packages/typescript-estree/tests/fixtures/nativeProject/jsdoc.js` | 1 | right | As 11. |
| 17 | `f:packages/ast-spec/src/declaration/ImportDeclaration/fixtures/_error_/named-identifier-aliased-to-string-literal/fixture.ts` | `g:workspaces` | 1 | right | Line 1 imports `mod`. A bare name is looked up in the workspace map, so the map's set of names is evidence. `mod` is no member and not in `pnpm-lock.yaml`, so the file is uncertain. |
| 18 | `f:packages/ast-spec/src/declaration/ImportDeclaration/fixtures/_error_/namespace-and-default/fixture.ts` | `p:npm:node_modules/mod` | 1 | right | Line 1 imports `mod`. `pnpm-lock.yaml` does not know the name: a ⊥ lookup, and the file is uncertain. |
| 19 | `f:packages/ast-spec/src/declaration/ImportDeclaration/fixtures/_error_/namespace-and-named/fixture.ts` | `d:__mocks__` | 1 | right | Line 1 imports the package `a`. The resolver records the root `__mocks__` listing (absent, ⊥), where a runner finds a manual mock of a package. |
| 20 | `f:packages/ast-spec/src/declaration/ImportDeclaration/fixtures/default-and-named-none/fixture.ts` | `d:packages/ast-spec/__mocks__` | 1 | right | Line 2 imports `mod`. The importer's package directory is `packages/ast-spec`, so its `__mocks__` listing (absent) is recorded with the root's. |
| 21 | `f:packages/ast-spec/src/declaration/ImportDeclaration/fixtures/defer/fixture.ts` | `g:workspaces` | 1 | right | Line 1 imports `mod`, as 17. |
| 22 | `f:packages/ast-spec/src/declaration/TSModuleDeclaration/fixtures/_error_/namespace-invalid-id/fixture.ts` | `c:packages/ast-spec/src/declaration/TSModuleDeclaration/fixtures/_error_/namespace-invalid-id` | 1 | right | Every lexed file links its own directory's config hub. This one has no imports; it is one of the 51 files TypeScript cannot parse (Known-gap patterns). |
| 23 | `f:packages/ast-spec/src/legacy-fixtures/basics/fixtures/unknown-type-annotation/fixture.ts` | `c:packages/ast-spec/src/legacy-fixtures/basics/fixtures/unknown-type-annotation` | 1 | right | Its own config hub. It has no imports. |
| 24 | `f:packages/ast-spec/tests/fixtures.test.ts` | `u:packages/ast-spec/tests/fixtures.test.ts` | 1 | right | Line 62, `await import(pathToFileURL(configPath).href)`, imports each fixture's `config.js` by a computed URL: a non-literal dynamic import. |
| 25 | `f:packages/ast-spec/tests/util/parsers/babel.ts` | `r:packages/ast-spec/tests/util/parsers/parser-types.js` | 1 | right | Line 7 imports `./parser-types.js`. That name is not a file; the hub finds its TypeScript source, `parser-types.ts`. |
| 26 | `f:packages/ast-spec/vitest.config.mts` | `d:packages/ast-spec/__mocks__` | 1 | right | Line 2 imports `vitest/config`, as 20. |
| 27 | `f:packages/eslint-plugin-internal/src/rules/debug-namespace.ts` | `c:packages/eslint-plugin-internal/src/rules` | 1 | right | Its own config hub. Line 3's bare `@typescript-eslint/utils/ast-utils` reads the same hub for `paths`. |
| 28 | `f:packages/eslint-plugin/src/rules/naming-convention-utils/validator.ts` | `f:package.json` | 1 | right | Line 4 imports `@typescript-eslint/utils`. The workspace map is read from the root `package.json` and `pnpm-workspace.yaml`, so both are evidence of every bare import. The name is a member, whose `exports["."]` names only `./dist/index.js` (⊥), so the file is uncertain. |
| 29 | `f:packages/eslint-plugin/src/rules/no-deprecated.ts` | `p:npm:packages/eslint-plugin/node_modules/ts-api-utils` | 1 | right | Line 4 imports `ts-api-utils`. eslint-plugin's importer locks it at `2.5.0(@typescript/typescript6@6.0.2)` (`pnpm-lock.yaml:492`), the lookup's hash. |
| 30 | `f:packages/eslint-plugin/src/rules/no-dupe-class-members.ts` | `u:packages/eslint-plugin/src/rules/no-dupe-class-members.ts` | 1 | right | "line 3: @typescript-eslint/utils is unresolved (not found)": the member's `exports` name only `dist/` files, build output that is not in git. |
| 31 | `f:packages/eslint-plugin/src/rules/no-restricted-imports.ts` | `d:__mocks__` | 1 | right | Line 15 imports `ignore`, as 19. |
| 32 | `f:packages/eslint-plugin/src/rules/no-shadow.ts` | `r:packages/eslint-plugin/src/util/isTypeImport` | 1 | right | Line 7, `../util/isTypeImport`; the hub lands on `isTypeImport.ts`. |
| 33 | `f:packages/eslint-plugin/src/rules/no-unsafe-call.ts` | `f:pnpm-workspace.yaml` | 1 | right | Line 3 imports `ts-api-utils`, as 28. |
| 34 | `f:packages/eslint-plugin/src/rules/no-wrapper-object-types.ts` | `u:packages/eslint-plugin/src/rules/no-wrapper-object-types.ts` | 1 | right | Line 3 imports `@typescript-eslint/utils`, as 30. |
| 35 | `f:packages/eslint-plugin/src/rules/unbound-method.ts` | `u:packages/eslint-plugin/src/rules/unbound-method.ts` | 1 | right | Line 3, as 30. |
| 36 | `f:packages/eslint-plugin/src/util/getOperatorPrecedence.ts` | `p:npm:packages/eslint-plugin/node_modules/typescript` | 1 | right | Line 5 imports `typescript`. `pnpm-workspace.yaml` overrides `typescript` with `npm:@typescript/typescript6@6.0.2`, and eslint-plugin's importer is locked to that alias (`pnpm-lock.yaml:556`), the lookup's hash. |
| 37 | `f:packages/eslint-plugin/src/util/referenceContainsTypeQuery.ts` | `u:packages/eslint-plugin/src/util/referenceContainsTypeQuery.ts` | 1 | right | Line 3, as 30. |
| 38 | `f:packages/eslint-plugin/tests/eslint-rules/arrow-parens.test.ts` | `u:packages/eslint-plugin/tests/eslint-rules/arrow-parens.test.ts` | 1 | right | Line 1 imports `@typescript-eslint/rule-tester`, whose `exports` name only `dist/` files, as 30. |
| 39 | `f:packages/eslint-plugin/tests/rules/naming-convention/cases/parameterProperty.test.ts` | `g:inputs.global` | 4 | right | A test of eslint-plugin. Every test depends on the global inputs. |
| 40 | `f:packages/eslint-plugin/tests/rules/naming-convention/naming-convention.test.ts` | `g:inputs.global` | 4 | right | As 39. |
| 41 | `f:packages/integration-tests/fixtures/recommended-does-not-require-program/index.ts` | `c:packages/integration-tests/fixtures/recommended-does-not-require-program` | 1 | right | Its own config hub. A fixture that the integration tests copy and lint at run time (Finding 5). |
| 42 | `f:packages/parser/src/parser.ts` | `p:npm:packages/parser/node_modules/@typescript-eslint/scope-manager` | 1 | right | Line 14 imports `@typescript-eslint/scope-manager` (lines 1 to 4 are `import type`). `packages/parser/package.json:55` declares it `workspace:*`, so besides the member's `package.json` and its `exports` target in `dist/`, the import has the edge of its own package's link lookup (DECISIONS 46, Finding 1). pnpm links that location to the member's directory, so the lookup has no out-edge; its hash changes when the declaration does. |
| 43 | `f:packages/parser/tests/lib/services.test.ts` | `g:workspaces` | 1 | right | Lines 1 and 2 import `@typescript-eslint/typescript-estree` and `glob`, as 17. |
| 44 | `f:packages/rule-schema-to-typescript-types/src/printAST.ts` | `u:packages/rule-schema-to-typescript-types/src/printAST.ts` | 1 | right | Line 1 imports `@typescript-eslint/utils`, as 30. |
| 45 | `f:packages/rule-tester/vitest.config.mts` | `p:npm:packages/rule-tester/node_modules/vitest` | 1 | right | Line 2 imports `vitest/config`. rule-tester's importer declares `vitest: catalog:`, locked at `5.1.0(…)(yaml@2.9.0)` (`pnpm-lock.yaml:765`), the lookup's hash. |
| 46 | `f:packages/scope-manager/src/lib/es2016.ts` | `r:packages/scope-manager/src/lib/es2016.intl` | 1 | right | Line 10, `./es2016.intl`; the hub lands on `es2016.intl.ts`. |
| 47 | `f:packages/scope-manager/src/lib/es2017.ts` | `r:packages/scope-manager/src/lib/es2017.string` | 1 | right | Line 14, `./es2017.string`, as 46. |
| 48 | `f:packages/scope-manager/src/referencer/Referencer.ts` | `g:workspaces` | 1 | right | Line 3 imports `@typescript-eslint/types`, as 17. |
| 49 | `f:packages/scope-manager/src/scope/WithScope.ts` | `r:packages/scope-manager/src/scope/ScopeType` | 1 | right | Line 8, `./ScopeType`. |
| 50 | `f:packages/scope-manager/tests/eslint-scope/es6-block-scope.test.ts` | `c:packages/scope-manager/tests/eslint-scope` | 1 | right | Its own config hub. Lines 1 and 2 are relative imports. |
| 51 | `f:packages/scope-manager/tests/eslint-scope/es6-new-target.test.ts` | `u:packages/scope-manager/tests/eslint-scope/es6-new-target.test.ts` | 1 | right | "line 1: @typescript-eslint/types is unresolved (not found)", as 30. |
| 52 | `f:packages/scope-manager/tests/eslint-scope/es6-object.test.ts` | `u:packages/scope-manager/tests/eslint-scope/es6-object.test.ts` | 1 | right | As 51. |
| 53 | `f:packages/scope-manager/tests/fixtures/import/equals1.ts` | `g:workspaces` | 1 | right | Line 3, `import foo = require('a')`, imports the package `a`, as 17. |
| 54 | `f:packages/scope-manager/tests/fixtures/jsx/factory/jsxFragmentName.tsx` | `d:__mocks__` | 1 | right | Lines 4 and 5 import `react` and `preact`, as 19. |
| 55 | `f:packages/scope-manager/tests/fixtures/type-declaration/signatures/property-computed-name2.ts` | `c:packages/scope-manager/tests/fixtures/type-declaration/signatures` | 1 | right | Its own config hub. It has no imports. |
| 56 | `f:packages/type-utils/src/TypeOrValueSpecifier.ts` | `r:packages/type-utils/src/typeOrValueSpecifiers/specifierSourceMatches` | 1 | right | Line 9, `./typeOrValueSpecifiers/specifierSourceMatches`. |
| 57 | `f:packages/typescript-eslint/src/config-helper.ts` | `c:packages/typescript-eslint/src` | 1 | right | Its own config hub. Line 19 is `import type`. |
| 58 | `f:packages/typescript-eslint/tests/configs.test.ts` | `g:inputs.global` | 4 | right | A test of typescript-eslint. |
| 59 | `f:packages/typescript-estree/src/ast-converter.ts` | `r:packages/typescript-estree/src/convert-comments` | 1 | right | Line 8, `./convert-comments`. |
| 60 | `f:packages/typescript-estree/src/create-program/createIsolatedProgram.ts` | `p:npm:packages/typescript-estree/node_modules/debug` | 1 | right | Line 1 imports `debug`. typescript-estree's importer locks it at `4.4.3(supports-color@8.1.1)` (`pnpm-lock.yaml:947`). |
| 61 | `f:packages/typescript-estree/src/ts-estree/index.ts` | `r:packages/typescript-estree/src/ts-estree/estree-to-ts-node-types` | 1 | right | Line 2, a runtime re-export from `./estree-to-ts-node-types`. |
| 62 | `f:packages/typescript-estree/tests/lib/withoutProjectParserOptions.test.ts` | `g:inputs.global` | 4 | right | A test of typescript-estree. |
| 63 | `f:packages/utils/src/ts-eslint/Linter.ts` | `p:npm:packages/utils/node_modules/eslint` | 1 | right | Line 3 imports `eslint`. utils' importer locks it at `10.14.0(jiti@2.7.0)(supports-color@8.1.1)` (`pnpm-lock.yaml:1009`). |
| 64 | `f:packages/website/docusaurus.config.mts` | `d:__mocks__` | 1 | right | Line 10 imports `@docusaurus/remark-plugin-npm2yarn`, as 19. |
| 65 | `f:packages/website/src/clientModules.js` | `c:packages/website/src` | 1 | right | Its own config hub. Line 1's import and line 5's `require('konamimojisplosion')` read the same hub for `paths`. |
| 66 | `f:packages/website/src/components/ast/PropertyName.tsx` | `d:packages/website/__mocks__/@docusaurus` | 1 | right | Line 3 imports `@docusaurus/Link`, a scoped name, so the scope's subdirectory of each `__mocks__` listing is recorded too. The name is a Docusaurus alias that `pnpm-lock.yaml` does not know, so the file is uncertain. |
| 67 | `f:packages/website/src/components/home/RecentBlogPosts/index.tsx` | `p:npm:packages/website/node_modules/clsx` | 1 | right | Line 4 imports `clsx`. The website's importer locks it at `2.1.1` (`pnpm-lock.yaml:1097`). |
| 68 | `f:packages/website/src/components/lib/createCompilerOptions.ts` | `c:packages/website/src/components/lib` | 1 | right | Its own config hub. Line 1 is `import type`. |
| 69 | `f:packages/website/src/components/lib/markdown.ts` | `r:packages/website/src/components/lib/parseConfig` | 1 | right | Line 3, `./parseConfig`. |
| 70 | `f:packages/website/src/components/typeDetails/SimplifiedTreeView.tsx` | `d:packages/website/__mocks__` | 1 | right | Lines 3 and 4 import `clsx` and `react`, as 20. |
| 71 | `f:packages/website/src/components/typeDetails/SimplifiedTreeView.tsx` | `f:pnpm-workspace.yaml` | 1 | right | Lines 3 and 4, as 28. |
| 72 | `f:packages/website/src/theme/MDXComponents/PackageLink.tsx` | `p:npm:packages/website/node_modules/react` | 1 | right | Line 3 imports `react`, locked at `18.3.1` (`pnpm-lock.yaml:1124`). |
| 73 | `f:packages/website/tools/typedoc-plugin-no-inherit-fork.mjs` | `d:packages/website/__mocks__` | 1 | right | Line 6 imports `typedoc`, as 20. |
| 74 | `g:inputs.global` | `f:packages/ast-spec/tests/util/custom-matchers/custom-matchers.ts` | 4 | right | One of the eight setup files of the golden config: ast-spec's `setupFiles` (`packages/ast-spec/vitest.config.mts:29-32`). |
| 75 | `g:inputs.global` | `f:packages/ast-spec/tests/util/setupVitest.mts` | 4 | right | As 74. |
| 76 | `g:inputs.global` | `f:packages/integration-tests/vitest.config.mts` | 4 | right | The default global input `**/{vite,vitest}.config.*`; the integration-tests project's config. |
| 77 | `g:inputs.global` | `f:packages/rule-tester/vitest.config.mts` | 4 | right | As 76. |
| 78 | `g:inputs.global` | `f:packages/scope-manager/tests/test-utils/serializers/index.ts` | 4 | right | A setup file of the golden config: scope-manager's `setupFiles` (`packages/scope-manager/vitest.config.mts:23-26`). |
| 79 | `g:inputs.global` | `f:packages/typescript-eslint/vitest.config.mts` | 4 | right | As 76. |
| 80 | `g:inputs.global` | `f:packages/typescript-estree/tests/test-utils/custom-matchers/custom-matchers.ts` | 4 | right | A setup file of the golden config: typescript-estree's `setupFiles` (`packages/typescript-estree/vitest.config.mts:27-30`). |
| 81 | `g:inputs.global` | `f:packages/typescript-estree/vitest.config.mts` | 4 | right | As 76. |
| 82 | `g:inputs.global` | `f:vitest.config.base.mts` | 4 | right | The default global input matches it too (`vitest.config.*`). Every project config merges it. |
| 83 | `p:pnpm:@cspell/cspell-bundled-dicts@10.4.0` | `p:pnpm:@cspell/dict-en_us@4.4.41` | 1 | right | Its snapshot (`pnpm-lock.yaml:11392`) lists `'@cspell/dict-en_us': 4.4.41` (line 11411). |
| 84 | `p:pnpm:@docusaurus/utils@3.10.2(@swc/core@1.16.1)(@swc/html@1.15.47)(clean-css@5.3.3)(cssnano@6.1.2(postcss@8.5.26))(csso@5.0.5)(esbuild@0.28.2)(html-minifier-terser@7.2.0)(lightningcss@1.33.0)(postcss@8.5.26)(react-dom@18.3.1(react@18.3.1))(react@18.3.1)(supports-color@8.1.1)` | `p:pnpm:execa@5.1.1` | 1 | right | Its snapshot (`pnpm-lock.yaml:12941`) lists `execa: 5.1.1`. |
| 85 | `p:pnpm:autoprefixer@10.5.4(postcss@8.5.26)` | `p:pnpm:#lockfile` | 1 | right | Every entry depends on the lockfile node (DECISIONS 45). The snapshot is `pnpm-lock.yaml:15043`, and its package entry is at line 4969. |
| 86 | `p:pnpm:cacheable@2.5.0` | `p:pnpm:hookified@1.15.1` | 1 | right | Its snapshot (`pnpm-lock.yaml:15253`) lists `hookified: 1.15.1`. |
| 87 | `p:pnpm:cheerio-select@*` | `p:pnpm:cheerio-select@2.1.0` | 1 | right | The name node, which the lockfile node links, links every entry of its name (DECISIONS 45): one, `cheerio-select@2.1.0` (`pnpm-lock.yaml:5223`, its snapshot at line 15327). |
| 88 | `p:pnpm:deepmerge@4.3.1` | `p:pnpm:#lockfile` | 1 | right | As 85. The package entry is `pnpm-lock.yaml:5729`, its snapshot line 15891. |
| 89 | `p:pnpm:normalize-url@8.1.1` | `p:pnpm:#lockfile` | 1 | right | As 85. The package entry is `pnpm-lock.yaml:8002`, its snapshot line 18689. |
| 90 | `p:pnpm:update-notifier@6.0.2` | `p:pnpm:is-npm@6.1.0` | 1 | right | Its snapshot (`pnpm-lock.yaml:20996`) lists `is-npm: 6.1.0`. |
| 91 | `p:pnpm:vitest@5.1.0(@types/node@24.19.0)(@vitest/coverage-v8@5.1.0)(vite@7.3.6(@types/node@24.19.0)(jiti@2.7.0)(lightningcss@1.33.0)(terser@5.50.0)(tsx@4.23.12)(yaml@2.9.1))` | `p:pnpm:@vitest/mocker@5.1.0(vite@7.3.6(@types/node@24.19.0)(jiti@2.7.0)(lightningcss@1.33.0)(terser@5.50.0)(tsx@4.23.12)(yaml@2.9.1))` | 1 | right | Its snapshot (`pnpm-lock.yaml:21115`) gives `'@vitest/mocker'` exactly that id. |
| 92 | `r:packages/ast-spec/src/base/Accessibility` | `f:packages/ast-spec/src/base/Accessibility.ts` | 1 | right | The bare path is not a file; of the extensions probed, only `.ts` exists. The hub records the others and the directory as absent. Imported by `packages/ast-spec/src/index.ts`. |
| 93 | `r:packages/ast-spec/src/expression/ClassExpression/spec` | `f:packages/ast-spec/src/expression/ClassExpression/spec.ts` | 1 | right | As 92; imported by `packages/ast-spec/src/expression/spec.ts`. |
| 94 | `r:packages/ast-spec/src/special/TSEnumBody/spec` | `f:packages/ast-spec/src/special/TSEnumBody/spec.ts` | 1 | right | As 92; imported by `packages/ast-spec/src/special/spec.ts`. |
| 95 | `r:packages/eslint-plugin/src/rules/ban-ts-comment` | `f:packages/eslint-plugin/src/rules/ban-ts-comment.ts` | 1 | right | As 92; loaded by a `require` of the lazy rule map in `src/rules/index.ts`, and imported by `tests/rules/ban-ts-comment.test.ts`. |
| 96 | `r:packages/eslint-plugin/src/rules/prefer-for-of` | `f:packages/eslint-plugin/src/rules/prefer-for-of.ts` | 1 | right | As 95, with `tests/rules/prefer-for-of.test.ts`. |
| 97 | `r:packages/parser/tests/test-utils/test-utils.js` | `f:packages/parser/tests/test-utils/test-utils.ts` | 1 | right | `test-utils.js` is not a file; the hub finds its TypeScript source, `test-utils.ts`. Imported by `parser.test.ts` and `services.test.ts`. |
| 98 | `r:packages/scope-manager/src/scope/SwitchScope` | `f:packages/scope-manager/src/scope/SwitchScope.ts` | 1 | right | As 92; imported by `packages/scope-manager/src/scope/index.ts`. |
| 99 | `r:packages/type-utils/src/getDeclaration` | `f:packages/type-utils/src/getDeclaration.ts` | 1 | right | As 92; imported by `packages/type-utils/src/index.ts`. |
| 100 | `r:packages/utils/src` | `f:packages/utils/src/index.ts` | 1 | right | A directory with no `package.json`; `index.ts` is the index file. Imported as `../../src` by 4 utils tests, such as `tests/eslint-utils/deepMerge.test.ts`. |

## Uncertain causes

550 files are uncertain, with 649 reasons. `summary.json`'s `causes` has 11 keys. Three specifiers here are odd, and each falls under its class:
- the package `a` (4 reasons, 4 files), which three ast-spec `_error_` fixtures and `packages/scope-manager/tests/fixtures/import/equals1.ts:3` import, and `import 'a a' from 'mod';` at `packages/ast-spec/src/declaration/ImportDeclaration/fixtures/_error_/default-string-literal/fixture.ts:1` (1), invalid syntax that the lexer reads as an import of `'a a'`, are under `<name> is not in pnpm-lock.yaml`;
- the empty specifier of TypeScript's `import('')` type (5), such as `type T = import('');` at `packages/scope-manager/tests/fixtures/type-declaration/import-type.ts:1`, is `<name> is unresolved (invalid package name)`.

10 files fall in more than one key: 5 in `packages/integration-tests`, 2 in `packages/rule-tester`, and one each in `packages/parser`, `packages/scope-manager` and `packages/website`. "Tests reaching" counts the tests that reach a file with a reason of the class. "By own imports" counts the tests that reach such a file with their edges to `g:inputs.global` removed.

| Class (`summary.json` key) | Reasons | Files | Tests reaching | By own imports | Safe? |
|---|---|---|---|---|---|
| `<name> is not in pnpm-lock.yaml` | 139 | 110 | 1 | 1 | Safe |
| `<name> is unresolved (invalid package name)` | 5 | 5 | 0 | 0 | Safe |
| `<name> is unresolved (not found)` | 473 | 414 | 332 | 301 | Safe |
| `<name> is unresolved (virtual module)` | 2 | 2 | 0 | 0 | Safe |
| `a dynamic import with a non-literal specifier is unresolved (non-literal)` | 3 | 2 | 332 | 13 | Safe |
| `a import-equals import with a non-literal specifier is unresolved (non-literal)` | 2 | 2 | 0 | 0 | Safe |
| `a require import with a non-literal specifier is unresolved (non-literal)` | 4 | 4 | 332 | 24 | Safe |
| `a require-resolve import with a non-literal specifier is unresolved (non-literal)` | 1 | 1 | 0 | 0 | Safe |
| `lexer jsx-syntax` | 2 | 2 | 0 | 0 | Safe |
| `lexer unrecognized-import` | 16 | 16 | 0 | 0 | Safe |
| `lexer unterminated-jsx` | 2 | 2 | 0 | 0 | Safe |

**All 332 tests reach an uncertain file** and run on every plan, through the eight setup files of `inputs.global` (Precision costs, item 1). The setup files reach 23 uncertain files: `packages/integration-tests/tools/pack-packages.ts` (a non-literal dynamic import), `packages/typescript-estree/src/nativeParserRegistry.ts` (a non-literal `require`) through `tsgo-backend.mts`, and 21 files of scope-manager, type-utils and typescript-estree that import workspace packages (not found). That is why three classes reach all 332, and why no test reaches files of one class only. By their own imports, 313 tests reach an uncertain file and 19 reach none.

All eleven are safe for one reason: an uncertain file is a seed of every plan, so every test that reaches it runs.

**What the 550 are.** 391 are reached by some test: eslint-plugin 294, scope-manager 32, eslint-plugin-internal 22, and 43 in 11 more packages. The other 159 are reached by no test: ast-spec 77, website 37, scope-manager 20, integration-tests 13, website-eslint 4, parser 3, types 2, `tools/scripts` 2 and `eslint.config.mjs`. 113 of the 550 are fixtures.

**`<name> is unresolved (not found)`: workspace packages through `exports` into `dist/`.**
- **What:** 473 reasons in 414 files. 469 of them, in 410 files, import a workspace package by name: `@typescript-eslint/utils` and its subpaths 194, `@typescript-eslint/rule-tester` 134, `@typescript-eslint/types` 34, `@typescript-eslint/typescript-estree` 23, `@typescript-eslint/scope-manager` 21, `@typescript-eslint/parser` 13, `typescript-eslint` 12, `@typescript-eslint/eslint-plugin` 11, `@typescript-eslint/type-utils` 10, `@typescript-eslint/visitor-keys` 7, `@typescript-eslint/tsconfig-utils` 4, `@typescript-eslint/project-service` and `@typescript-eslint/rule-schema-to-typescript-types` 2 each, and `@typescript-eslint/eslint-plugin-internal` and `@typescript-eslint/website-eslint` 1 each. Each resolves through the workspace map to the member's `package.json`, whose `exports` name only `./dist/…` files (`types` is skipped). `dist/` is build output, not in git: 20 ⊥ file nodes.
  - The importers: eslint-plugin 294 files, scope-manager 32, eslint-plugin-internal 22, integration-tests 13, type-utils 8, typescript-estree 7, website 6, parser 5, rule-schema-to-typescript-types 5, rule-tester 4, project-service 3, ast-spec, typescript-eslint, utils and `tools/scripts` 2 each, and `eslint.config.mjs`, visitor-keys and website-eslint 1 each. 164 of the 410 are tests.
  - The other 4: `./generated/ast-spec` at `packages/types/src/index.ts:1` and `packages/types/src/ts-estree.ts:251`, a directory that `packages/types/tools/copy-ast-spec.mts` writes before types' build; `./source.json` in an ast-spec `_error_` fixture; and `./foo` at `packages/ast-spec/src/legacy-fixtures/basics/fixtures/import-type-empty/fixture.ts:4`.
- **At run time:** nx builds every dependency before a `test` target (`nx.json:87`), and CI builds every package first (`ci.yml:109`), so Vitest loads `dist/`.
- **Tests:** all 332 through the setup files. By own imports 301, and 276 of them reach no uncertain file of another class.

**`<name> is not in pnpm-lock.yaml`: names no importer installs.**
- **What:** 139 reasons.
  - ast-spec fixtures: 53 reasons in 52 files (`mod` 41, `A` 4, `bar` 2, and `my-module`, `1`, `some-module`, `foo`, `fake-module` and `B` once each), plus the 3 of `a` and the 1 of `'a a'`.
  - The website: 53 reasons in 31 files, the names that Docusaurus's webpack build provides: `@docusaurus/*` 22, `@theme/*` 20, `@theme-original/*` 2, `@site/*` 8 (Governing tsconfig) and `@generated/docusaurus.config` 1.
  - scope-manager fixtures: 15 reasons in 14 files (`foo` 11, `preact` 3, `mod` 1), plus `a` in `equals1.ts`.
  - integration-tests fixtures: 9 reasons in 5 `eslint.config.js` files (`@eslint/eslintrc`, `@stylistic/eslint-plugin` and `eslint-plugin-deprecation` twice each, `eslint-plugin-vue` twice, `eslint-plugin-markdown` once). Each fixture's own `package.json` declares them, and `pack-packages.ts` installs them in a temporary directory at run time (Finding 5).
  - parser fixtures: `bar` and `test`. rule-tester: the two `vi.mock` names of `RuleTester.test.ts` (Runner aliases).
- **Why:** Trommel reads only the root lockfile (HANDOFF §11), and a name it does not know is uncertain. The fixtures import names that exist nowhere; the parsers read them as text.
- **Tests:** 1, `packages/rule-tester/tests/RuleTester.test.ts` itself.

**`a require import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** 4 reasons in 4 files: `packages/typescript-estree/src/nativeParserRegistry.ts:32`, `require(tsgoBackendPath)`, with the constant `'./native'` at line 15 (Precision costs, item 3); `packages/rule-tester/src/RuleTester.ts:70`, `require(TYPESCRIPT_ESLINT_PARSER)`, with the constant `'@typescript-eslint/parser'` at line 64; `packages/rule-tester/src/utils/dependencyConstraints.ts:25`, `` require(`${packageName}/package.json`) ``; and `packages/website/src/theme/prism-include-languages.js:13`, `` require(`prismjs/components/prism-${lang}`) ``.
- **Tests:** all 332 through `tsgo-backend.mts`. By own imports 24: the 22 typescript-estree tests that reach `nativeParserRegistry.ts`, and `RuleTester.test.ts` and `filename.test.ts`, which reach the two rule-tester files.

**`a dynamic import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** 3 reasons in 2 files: `packages/integration-tests/tools/pack-packages.ts:81` and `:172`, which import each package's and each fixture's `package.json` by a path from `fs.readdir` (Precision costs, item 4), and `packages/ast-spec/tests/fixtures.test.ts:62` (sample 24).
- **Tests:** all 332 through `pack-packages.ts`, a setup file. By own imports 13: the 12 integration tests, through `tools/integration-test-base.ts`, and `fixtures.test.ts` itself.

**`a require-resolve import with a non-literal specifier is unresolved (non-literal)`.** `packages/website-eslint/build.mts:12`, `createRequire(__filename).resolve(targetPath)` (Finding 3). **Tests:** none.

**`a import-equals import with a non-literal specifier is unresolved (non-literal)`.** Two ast-spec `_error_` fixtures, such as `import F = require(1);` at `packages/ast-spec/src/declaration/TSImportEqualsDeclaration/fixtures/_error_/external-module-ref-non-string/fixture.ts:1`. **Tests:** none.

**`<name> is unresolved (virtual module)`.** `require('vt:eslint/rules')` at `packages/website-eslint/src/mock/eslint-rules.js:2` and `vt:eslint/linter` at `packages/website-eslint/src/mock/eslint.js:5`, names that the package's esbuild script, `build.mts`, rewrites (lines 114 and 124). **Tests:** none.

**`lexer jsx-syntax`, `lexer unterminated-jsx` and `lexer unrecognized-import`: fixtures the lexer stops on.**
- **What:** JSX with type arguments, `<GenericComponent<TypeA> />` at `packages/parser/tests/fixtures/scope-analysis/typed-jsx-element.tsx:1` and `<Foo<T> />` at `packages/scope-manager/tests/fixtures/jsx/generic-type-param.tsx:3`, each giving both JSX diagnostics; and 16 ast-spec `_error_` fixtures of invalid import and export syntax, such as `export * from;` and `import 1 from 'mod';`.
- **Tests:** none.

**`<name> is unresolved (invalid package name)`.** The 5 type positions above. **Tests:** none.

## Known-gap patterns

The five counts of spec §6, from `summary.json`'s `patterns`:

| Pattern | Count | Where it falls |
|---|---|---|
| `unlexedImports`: imports of `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet files | 42 | All in `packages/website`: 41 static imports of `./*.module.css` in 40 files under `src/` (`src/theme/CodeBlock/Layout/index.tsx` has two), and `require.resolve('./src/css/custom.css')` at `docusaurus.config.mts:50`. All 42 name existing files. They sit in 41 importer files (40 with `.module.css` imports, plus `docusaurus.config.mts`): 19 of the 40 are uncertain already, and `forwardReach` from the 332 tests over the map reaches none of the 41. The count marks no gap since DECISIONS 48 (Finding 2). |
| `fileLinks`: `file:` dependencies outside the workspace | 0 | Nowhere: no `package.json` has a `file:`, `link:` or `portal:` dependency (`git -c core.longpaths=true grep -n -E '"(file\|link\|portal):' c4bddb1 -- '*package.json'` finds nothing). |
| `createRequireSites` | 1 | `packages/website-eslint/build.mts:12`, `createRequire(__filename).resolve(targetPath)`. Since DECISIONS 41 it is a `require-resolve` record with a non-literal specifier, so the file is uncertain. No test reaches it. Finding 3. |
| `globBars`: `import.meta.glob` patterns containing `\|` | 0 | Nowhere: `git -c core.longpaths=true grep -n import.meta.glob c4bddb1` finds nothing. |
| `shadowedWorkspaces` | 7 | `@typescript-eslint/project-service`, `scope-manager`, `tsconfig-utils`, `types`, `typescript-estree`, `utils` and `visitor-keys`: workspace members that `pnpm-lock.yaml` also installs at 8.72.0. No import in the repository goes through an installed copy. Finding 1, fixed by DECISIONS 46. |

**The coarse `createRequire` rule (DECISIONS 41).** `git grep -n -w createRequire c4bddb1` gives 10 lines: `packages/website-eslint/build.mts:5` (the import) and `:12` (the chained call); 6 lines inside the code strings of two rule tests (`packages/eslint-plugin/tests/rules/no-require-imports.test.ts:20`, `:21`, `:108` and `:109`, and `no-var-requires.test.ts:16` and `:17`), which the lexer reads as strings; and 2 changelog lines (`CHANGELOG.md:4931`, `packages/eslint-plugin/CHANGELOG.md:4499`). None is a reference that is neither an import specifier nor a call, so the rule makes no file uncertain.

**The other gaps of M1's fix list (HANDOFF §8), none open:**
- **`require` as a value** (DECISIONS 52): **none on this pin.** The `require` class has the same 4 reasons as before the fix (Uncertain causes). The first pass walked TypeScript's syntax tree over the 2,814 picked files and classified each of the 179 identifiers named `require`:
  - 159 calls: 137 in `packages/eslint-plugin/src/rules/index.ts` (the lazy rule map), 7 in `packages/website/webpack.plugin.js` and the website's other files, `packages/eslint-plugin/src/raw-plugin.ts:40` and `packages/parser/src/index.ts:33` (`require('../package.json')`), the 4 non-literal calls of Uncertain causes, and one fixture, `packages/typescript-estree/tests/fixtures/moduleResolver/moduleResolver.js:1`;
  - 10 `require.resolve` calls: 6 in `packages/website/docusaurus.config.mts`, 3 in `packages/website/plugins/og-images/renderCard.ts` and 1 in `packages/website/webpack.plugin.js`;
  - 2 method calls on another object: `service.host.require?.('', '')` at `packages/project-service/tests/createProjectService.test.ts:252`, and Monaco's loader, `window.require<…>(…)`, at `packages/website/src/components/editor/loadSandbox.ts:48`;
  - 4 property names: `UnderscoreOptions.require` at `packages/eslint-plugin/src/rules/naming-convention-utils/validator.ts:262`, `createProjectService.test.ts:268` and `:273`, and `window.require.config` at `loadSandbox.ts:37`;
  - 1 object key (`packages/project-service/src/createProjectService.ts:140`), 1 enum member name (`packages/eslint-plugin/src/rules/naming-convention-utils/enums.ts:14`), and 2 bindings named `require` in a fixture: the declaration `const require = 1` at `packages/ast-spec/src/legacy-fixtures/basics/fixtures/keyword-variables/fixture.ts:21`, and the shorthand import specifier `require,` at `:55`, in `import { … } from 'fake-module'` (lines 37-69).
- **The JSX automatic runtime** (DECISIONS 44): no runtime use on this pin, and the rule applies all the same. Each of the 93 `.jsx` and `.tsx` files gets the runtime's `react/jsx-runtime` and `react/jsx-dev-runtime`: the website's 55 through `packages/website`'s own `react` declaration, and the 38 fixtures (scope-manager's tests 19, ast-spec's `src` 6, typescript-estree's tests 6, eslint-plugin's tests 5 and parser's tests 2) through the name node `p:pnpm:react@*`, which links `react@18.3.1`. No file is uncertain for it, and no test reaches any of the 93. No test is a `.jsx` or `.tsx` file. `git -c core.longpaths=true grep -n -E "@jsx(ImportSource|Runtime|Frag)?\b" c4bddb1` finds nothing, and the tsconfig `jsx` keys are in fixtures and in the website's `tsconfig.build.json` (Governing tsconfig), which no runner reads.
- **Nested project lockfiles** (DECISIONS 47): none. The tree's only lockfile is the root's `pnpm-lock.yaml` (`git ls-tree -r -z --name-only c4bddb1`, filtered for the lockfile names).
- **Phantom dependencies** (DECISIONS 45): `p:pnpm:#lockfile` links every name node, and every test reaches it (Precision costs, item 8).
- **Glob keys and runner aliases** (DECISIONS 57 and 49): none occur (the table above, and Runner aliases).

**Files TypeScript cannot parse: 51, which the check does not compare.**
- **What they are:** files the check picks, that are not uncertain, and that TypeScript's parser reads with errors. All 51 are `fixture.ts` files in ast-spec's `_error_` directories: `src/declaration` 43, `src/legacy-fixtures` 3, `src/element` 2, `src/statement` 2 and `src/type` 1.
- **Why TypeScript cannot parse them:** they are written to be invalid, so that the parsers' errors can be snapshotted: `class Foo;`, `class C<1> {}`, `export default enum Foo {}` and `for (let x! of []) {}`, for example. The `_error_` fixtures whose invalid syntax is in an import or export are uncertain (`lexer unrecognized-import` and the like), so they are not among the 51.
- **Whether a test loads one at run time:** no. `packages/ast-spec/tests/fixtures.test.ts` reads each as text (line 79), parses it with typescript-estree and Babel, and compares the result with the snapshots beside it. In the map, the only edges into any of them come from `eslint.config.mjs`'s root URL, so no module imports any of them, and `forwardReach` from the 332 tests over the map reaches none of the 51.
- **How Trommel reads them:** all 51 are lexed, by extension (`isLexed`). The lexer gives no record and no diagnostic in any of them; a diagnostic would make the file uncertain and drop it from this count. The check's own scan finds no site in any.

**Limits that still apply here:**
- **Suspended to M2** (HANDOFF §10 item 19, DECISIONS 59):
  - A third-party package that requires a workspace name it does not declare. pnpm's default hoisting into `node_modules/.pnpm/node_modules` can let such a require find a copy of an `@typescript-eslint/*` name, the workspace's or one of the installed 8.72.0 copies (Finding 1). Installed packages' code is not in git, so no command at the pin can find one.
  - A Sass or Less load path, or a bundler alias in a stylesheet: the tree's 37 stylesheets are all under `packages/website/src`, which no test reaches, and `git -c core.longpaths=true grep -n -E 'preprocessorOptions|includePaths|loadPaths|additionalData' c4bddb1` finds nothing.
  - An alias that the golden config does not declare does not occur: no runner config maps a specifier, and rule-tester's virtual modules make their importer uncertain (Runner aliases).
- **Would-skips by design:** Finding 5's, hidden today because every test reaches an uncertain file; narrowing the setup files would make `native-preview-pin.test.mts`'s live (Precision costs, item 1).
- **Every would-skip is unproven** until M2's records: anything a test reads through `fs` is invisible statically (HANDOFF §11).

## Precision costs for M4

Largest first: ordered by the tests a cost makes run on every plan, then by the tests one edit reruns. Item 1 alone makes all 332 tests run on every plan.

1. **The eight setup files are global inputs: all 332 tests on every plan, and all 332 on an edit to any of the 549 file nodes they reach.**
   - The golden config lists them in `inputs.global` (Config), so every test depends on all eight, though each serves one project.
   - Through them every test reaches 23 uncertain files (Uncertain causes). `pack-packages.ts` and `nativeParserRegistry.ts` each make all 332 run alone, whatever happens to item 2.
   - They also reach 549 file nodes: `packages/ast-spec/src` 241 through `setupVitest.mts`, `packages/scope-manager/src` 178 through scope-manager's custom matchers, `packages/typescript-estree/src` 28, `packages/type-utils/src` 23, and 79 others (18 test utilities, 17 manifests, 18 tsconfigs, the 19 Vitest configs, `pnpm-workspace.yaml` and 6 absent `dist/` entry files). An edit to any reruns every test.
   - Declaring each file for its own project instead (`inputs.declared` rules with `affects: "packages/<p>/tests/**"`, as Task 10's report suggested) leaves 320 tests on every plan, because of items 2 to 6, and frees 12: `packages/eslint-plugin/tests/util/getValueOfLiteralType.test.ts` and `lazyRules.test.ts`, `packages/project-service/tests/throttleOpenedFileCleanup.test.ts`, `packages/rule-tester/tests/flat-config-schema.test.ts`, `packages/tsconfig-utils/tests/getParsedConfigFile.test.ts`, `packages/typescript-eslint/tests/getTsconfigRootDirFromStack.test.ts`, four utils tests (`ast-utils/misc`, `eslint-utils/nullThrows`, `eslint-utils/parserSeemsToBeTSESLint`, `ts-eslint/ESLint`) and the two tools tests.
   - **Caveat:** freeing `tools/scripts/native-preview-pin.test.mts` makes a hidden would-skip live (Finding 5).
     - It reads four files through `fs`. Freed, it still reaches two of them, `pnpm-workspace.yaml` and `packages/typescript-estree/package.json`, through the default global inputs.
     - It does not reach the other two. `packages/typescript-estree/src/native/checkNativeVersion.ts` is reached by 8 typescript-estree tests and not by this one, so an edit to it reruns those 8 and escalates nothing. `docs/packages/Parser.mdx` is reached by no test, and the default `inputs.ignore` exempts it (`docs/**`).
     - So an edit to either would skip the test. This narrowing needs a rule that keeps the test on those two files, such as an `inputs.declared` rule with `affects: "tools/scripts/native-preview-pin.test.mts"`.
   - Of those 320, 49 reach an uncertain file of another class than item 2's: typescript-estree's 34 (item 3), the 12 integration tests (item 4), rule-tester's 2 (item 5) and ast-spec's 1 (item 6). That is a floor, not what fixing item 2 would leave (item 2).
2. **Workspace packages through `exports` into `dist/`: 301 tests on every plan by their own imports.**
   - 469 imports in 410 files (Uncertain causes, `<name> is unresolved (not found)`). 276 tests reach an uncertain file through this class only.
   - Resolving them needs the build's mapping from `dist/` back to `src/`: `tsconfig.build.json` sets `rootDir: ${configDir}/src` and `outDir: ${configDir}/dist`, and each package's `tsconfig.build.json` extends it. Trommel reads neither.
   - Resolving them would not free all 276. The imports would then reach the members' sources, and `packages/typescript-estree/src/index.ts` reaches `nativeParserRegistry.ts` (item 3) and `packages/rule-tester/src/index.ts` reaches both rule-tester files of item 5. Every test that loads typescript-estree or rule-tester would stay on every plan until those are fixed too.
   - HANDOFF §11 records this cost.
3. **`packages/typescript-estree/src/nativeParserRegistry.ts:32`, `require(tsgoBackendPath)`: 22 tests on every plan by their own imports, and all 34 of typescript-estree's with item 1 narrowed.**
   - `tsgoBackendPath` is the same-file constant `'./native'` (line 15), kept out of a literal so that bundlers do not follow it into the optional native backend. Reading the constant would resolve it to `src/native/index.ts`.
4. **`packages/integration-tests/tools/pack-packages.ts:81` and `:172`: the 12 integration tests on every plan.**
   - They import each package's and each fixture's `package.json` by a path built from `fs.readdir` at run time. Most of this is right: what these tests load depends on directory listings and on a build (Finding 5).
5. **`packages/rule-tester/src/RuleTester.ts:70` and `src/utils/dependencyConstraints.ts:25`: 2 tests on every plan,** `RuleTester.test.ts` and `filename.test.ts`.
   - Line 70 requires the same-file constant `'@typescript-eslint/parser'` (line 64), which goes into `dist/` like item 2, so reading the constant alone would not free them. Line 25 requires `${packageName}/package.json`, a name given at run time; that one is right, and it keeps on every plan any test that comes to reach rule-tester's sources (item 2).
6. **`packages/ast-spec/tests/fixtures.test.ts:62`: 1 test on every plan.** It imports every fixture's `config.js` by a computed URL. Right.
7. **Unreached nodes escalate (DECISIONS 29): all 332 tests on an edit to any of 8,722 nodes.**
   - 9,196 nodes are reached by no test and escalate their owning package when they change. The planner judges this reach without the lockfile node (DECISIONS 45), so this leaves out `u:` nodes, the lockfile node and the 1,816 name nodes that only it links, the root lockfile (DECISIONS 40) and the 150 nodes whose paths the default `inputs.ignore` (`**/*.md`, `docs/**`, `LICENSE*`) exempts.
   - 8,722 of them belong to the root or to one of the 16 packages that hold a Vitest config. Each of those configs is a default global input that every test reaches, so escalating the package reaches every test; escalating the root is every test.
   - They are 5,758 files, 1,813 package nodes of the root (1,721 lockfile entries, 86 lookups and 6 name nodes), 1,015 config hubs, 84 package lookups of the packages, 28 listings, 21 resolution hubs and 3 globs. The files include 3,945 `.shot` snapshots (ast-spec 3,386, scope-manager 293, eslint-plugin 266), the fixtures under `src/**/fixtures` and `tests/fixtures`, the 141 rule docs of `packages/eslint-plugin/docs/rules`, CI workflows and `eslint.config.mjs`. The package nodes are lockfile entries and lookups that no test reaches but through the lockfile node, such as `console-fail-test` (Runner aliases), `eslint-plugin-perfectionist` and the seven installed `@typescript-eslint/*@8.72.0` (Finding 1), and name nodes that an unreached file names, such as `react@*`, which the JSX fixtures name (Known-gap patterns).
   - Many of these escalations are wanted: the snapshots, docs and fixtures are what the tests read (Finding 5). The cost is the width: an edit to an ast-spec fixture runs all 332 tests for what ast-spec's one test reads.
   - The other 474 belong to `packages/website` (439), `packages/website-eslint` (33) and `packages/tseslint.com` (2), which no test reaches, so escalating them runs no test.
8. **The lockfile node: all 332 tests on a change to any of the 2,058 entries of `pnpm-lock.yaml`.**
   - Every test reaches `p:pnpm:#lockfile` (DECISIONS 45), which links all 3,881 other `p:pnpm:` nodes. 338 entries are reached by some test without it; a bump of one of those used to rerun only the tests that reach it, and now reruns all 332. The other 1,720 escalate the root anyway (item 7).
   - Under DECISIONS 29 most real bumps ran everything already (HANDOFF §10 item 18). M2's records narrow it.
9. **The default global inputs: all 332 tests on an edit to the root `package.json`, any of the 19 Vitest configs, or any of the 16 package manifests beside a package config.**
   - `package.json` and the 19 `vitest.config.*` files are inputs of every test, `packages/types/vitest.config.mts` among them, which the root config excludes and which runs no test.
   - Each of the 16 package configs imports its own `package.json` for the project name (`import packageJson from './package.json' with { type: 'json' }`, line 5, and line 8 in eslint-plugin's), so every test reaches those 16 manifests, and a version bump in any of them reruns every test (HANDOFF §11). The manifests of website, website-eslint and tseslint.com are not among them.
   - A golden config cannot narrow these: `rulesOf` (`packages/cli/src/config.ts`) adds the defaults to the config's own.
10. **Uncertain files that no test needs: 0 tests.** 159 of the 550 are reached by no test (Uncertain causes). They cost nothing today.
11. **Package `__mocks__` probes: 0 tests today.**
    - Every bare import of a package depends on the root `__mocks__` listing and on its own package directory's (samples 19, 20 and 66). typescript-eslint has no `__mocks__` directory (`git ls-tree -r --name-only c4bddb1 | grep -c __mocks__` gives 0).
    - A `__mocks__` directory added at the root would rerun every importer of a package.
12. **The coarse `createRequire` rule (DECISIONS 41): 0 files on typescript-eslint** (Known-gap patterns).

## Findings

### 1. Seven workspace packages are also installed at 8.72.0 (M6, probe 6)

- **What:** `patterns.shadowedWorkspaces` counts 7 names that are workspace members and also have lockfile entries of their own. Each copy is version 8.72.0 (package entries at `pnpm-lock.yaml:4554` to `:4587`, snapshots at `:14568` to `:14614`); the members are at 8.73.0.

  | Name | Lockfile entries that depend on the installed copy | Runtime sites in the repository |
  |---|---|---|
  | `@typescript-eslint/project-service` | `@typescript-eslint/typescript-estree@8.72.0` | 2 in 2 files |
  | `@typescript-eslint/scope-manager` | `@typescript-eslint/utils@8.72.0`, `@vitest/eslint-plugin@1.6.16` | 21 in 21 files |
  | `@typescript-eslint/tsconfig-utils` | `@typescript-eslint/project-service@8.72.0`, `@typescript-eslint/typescript-estree@8.72.0` | 4 in 4 files |
  | `@typescript-eslint/types` | the 8.72.0 copies of project-service, scope-manager, typescript-estree, utils and visitor-keys, `@es-joy/jsdoccomment@0.50.2`, `eslint-plugin-perfectionist@5.13.0` | 34 in 34 files |
  | `@typescript-eslint/typescript-estree` | `@typescript-eslint/utils@8.72.0` | 23 in 21 files |
  | `@typescript-eslint/utils` | `@vitest/eslint-plugin@1.6.16`, `eslint-plugin-perfectionist@5.13.0` | 194 in 190 files |
  | `@typescript-eslint/visitor-keys` | `@typescript-eslint/scope-manager@8.72.0`, `@typescript-eslint/typescript-estree@8.72.0` | 7 in 7 files |

- **Which copy Node loads:**
  - **For the repository's 285 runtime sites, the workspace.** The check's site scan finds each in a package that declares the name with `workspace:*` or `workspace:^` (the root declares scope-manager, types, typescript-estree and utils with `workspace:^`). pnpm links `<package>/node_modules/@typescript-eslint/<name>` to the member's directory, and Node's walk from the importer finds that link first. Trommel resolves every one of these names to the same member, and from there into `dist/` (Uncertain causes).
  - **For the lockfile entries in the table, the installed copies.** `@vitest/eslint-plugin`, `eslint-plugin-perfectionist` and `eslint-plugin-jsdoc` (which loads `@es-joy/jsdoccomment`, `pnpm-lock.yaml:16327`) are imported only by `eslint.config.mjs` (lines 7, 13 and 10). The 8.72.0 copies load one another.
- **Where it bit:** nowhere on this pin.
  - Judged as the planner judges reach, without the lockfile node, no test reaches `eslint.config.mjs`, any of the seven `p:pnpm:@typescript-eslint/*@8.72.0` nodes, or the entries of `@vitest/eslint-plugin`, `eslint-plugin-perfectionist`, `eslint-plugin-jsdoc` and `@es-joy/jsdoccomment`; through that node every test reaches them all (DECISIONS 45). The map has 62 lookups of `node_modules/@typescript-eslint/*`. Before the fix no file had an edge to any of them; now 53 do, the link lookups of the importers' own packages (sample 42).
  - A bump of an installed copy escalates the root and runs every test (DECISIONS 29), and since DECISIONS 45 every test also reaches its entry through the lockfile node.
  - The oracle links every member repository-wide, so it could not show such a case as a disagreement anyway.
- **Why unsafe in general:** a workspace name wins even where a nearer installed copy shadows it for the importer (HANDOFF §11). That is a wrong target.
- **The planned fix:** HANDOFF §8 item 3, spec §8.1's "A workspace package shadowed by a nearer installed copy" (M6, probe 6). All seven close with it.
- **Status:** `fixed in 30ccdbe` (DECISIONS 46). Each bare import of the seven names keeps its edges to the member and also has the edge of `locate`'s answer, here the importer's link lookup (sample 42), so a copy nearer than the link would be in the map. The three name nodes of workspace names that some importer does not declare are in the map too.

### 2. Stylesheet imports were not followed (M6, probe 3)

- **What:** Trommel lexed no stylesheet, `.vue` or `.mdx` file, so an imported one was a plain target, and its own imports were neither followed nor flagged (HANDOFF §11).
  - `patterns.unlexedImports` counts 42 imports, all of stylesheets in the website (Known-gap patterns). All 42 name existing files. One of those files imports another: `packages/website/src/css/custom.css:9`, `@import url('./prism.css')`.
  - The tree has 37 stylesheets, all under `packages/website/src`; 198 `.mdx` files (141 rule docs under `packages/eslint-plugin/docs/rules`, 53 under `docs/` and 4 in the website); and 7 `.vue` files (4 integration-test fixtures and 3 typescript-estree fixtures).
  - No module imports an `.mdx` or `.vue` file. `git grep -n -E "(import|from|require\(|import\()\s*['\"][^'\"]*\.(mdx|vue|svelte|astro|scss|sass|less)['\"]" c4bddb1` gives 1 line: `packages/eslint-plugin/tests/rules/no-unused-vars/no-unused-vars.test.ts:510`, `import HelloWorld from './components/HelloWorld.vue';`, inside a template-literal test case (lines 508-518) that the lexer reads as a string. The map has no edge for it.
- **Where:** in the website only. The 42 imports sit in 41 importer files (40 with `.module.css` imports, plus `docusaurus.config.mts`). 19 of the 40 are uncertain already, and `forwardReach` from the 332 tests over the map reaches none of the 41. No Vitest project compiles a stylesheet, an `.mdx` or a `.vue` file: the docs test reads the `.mdx` files as text, and the `.vue` fixtures go to ESLint and TypeScript at run time (Finding 5).
- **Why unsafe in general:** a file kind that can import, whose imports were never followed and never flagged. A runner that compiles such files loads files that the graph did not link.
- **The planned fix:** HANDOFF §8 item 1, spec §8.1's "File kinds that can import but are not lexed" (M6, probe 3). The first pass recommended making the importer uncertain; for stylesheets the fix may instead follow `@import`. Here neither forces a test: making the importers uncertain adds 22 uncertain files, and following `@import` adds one edge, from `custom.css` to `prism.css`.
- **Status:** `fixed in d6e55d8 and e152c77` (DECISIONS 48). Each stylesheet that an import or `require.resolve` names is scanned, and what it loads is followed: one edge, from `custom.css` to `prism.css`, as the first pass predicted. No import loads an `.mdx` or `.vue` file, so none is uncertain, and no test is forced.

### 3. `createRequire` not bound to `require` (M6, probe 7)

- **What:** `packages/website-eslint/build.mts:12`, `createRequire(__filename).resolve(targetPath)`, where `__filename` comes from `import.meta.url` (line 9) and `targetPath` is a parameter. Before DECISIONS 41 such a call gave no record.
- **Status:** `fixed in fa858af and 90488ea` (DECISIONS 41). It is a `require-resolve` record with a non-literal specifier, so the file is uncertain (Uncertain causes). No test reaches it.

### 4. A call with no argument counted as an import site (Task 10's class B, an oracle bug)

- **What:** `packages/ast-spec/src/expression/ImportExpression/fixtures/_error_/no-arguments/fixture.ts:1`, `import();`, a fixture of invalid syntax. The oracle counted it as a non-literal site, and the lexer, rightly, as no load (DECISIONS 14): `import()` with no argument is a syntax error. It was typescript-eslint's one disagreement in Task 10's first update. No map changed.
- **The fix:** a call with no argument is no site for the oracle; a spread still counts as an argument. The check's sites fell from 2,068 to 2,067.
- **Status:** `fixed in f7da2e2`.

### 5. Tests that pack, install and lint the packages, or read fixtures, snapshots and docs at run time

- **What and where:**
  - **The 12 integration tests.** Their global setup, `packages/integration-tests/tools/pack-packages.ts`, runs `npm pack` on every package in `packages/` that is not private (lines 56-110), so each tarball holds that package's build output, built from its `src/` (the project's `test` target depends on the `build` of every `tag:npm:public` project, `packages/integration-tests/package.json`). It writes a temporary workspace that overrides each package with its tarball, runs `pnpm install` (line 160), and copies into it the directory of `packages/integration-tests/fixtures/` named after each test file (lines 165-178). Each test then runs `pnpm exec eslint` over its copy (`tools/integration-test-base.ts:34-46`) and compares the output with `tests/__snapshots__`. By its own imports a test reaches `integration-test-base.ts`, `pack-packages.ts` and the manifests they import: no fixture, and no `src/` file of a packed package.
  - **Fixture and snapshot tests.** `packages/ast-spec/tests/fixtures.test.ts` globs `src/**/fixtures/*/fixture.ts?(x)` and the `_error_` ones (lines 35-41), reads each through `fs` (line 79), imports its `config.js` (line 62) and compares with the `snapshots/*.shot` files beside it. `packages/scope-manager/tests/fixtures.test.ts` globs `tests/fixtures/**/*.{js,ts,jsx,tsx}` (lines 17-22), reads each (line 65) and compares with `<fixture>.shot` (line 155). `packages/eslint-plugin/tests/docs.test.mts` lists and reads `docs/rules` (lines 203 and 38) and compares with `tests/docs-eslint-output-snapshots`.
  - **Typed linting and parsing.** eslint-plugin's `tests/RuleTester.ts` sets `tsconfigRootDir` to `tests/fixtures` (lines 11-12 and 26), so TypeScript reads `tests/fixtures/tsconfig*.json` and the files they include at run time. typescript-estree's and parser's tests do the same with their own `tests/fixtures` projects; the 41 fixture tsconfigs of Governing tsconfig are among those inputs.
  - **A version-pin test.** `tools/scripts/native-preview-pin.test.mts` reads `pnpm-workspace.yaml`, `docs/packages/Parser.mdx`, `packages/typescript-estree/src/native/checkNativeVersion.ts` and `packages/typescript-estree/package.json` through `fs` (lines 7-37). It checks that all four name the same `@typescript/native` preview version. Its only imports are `node:fs` and `node:path`.
- **Why not blocking M1:** a file read through `fs`, a spawned tool or a TypeScript program at run time is none of the import kinds the engine models. What static analysis cannot see by design does not block M1 (spec §2): each such skip is an unproven would-skip, and M2's records close it.
- **Hidden today:** every test reaches an uncertain file through the setup files of `inputs.global` (Precision costs, item 1), so all 332 run on every plan and none of these would-skips is live. They stay hidden by the tests' own imports too: all 12 integration tests reach `pack-packages.ts`, which is uncertain; ast-spec's `fixtures.test.ts` and eslint-plugin's `docs.test.mts` are uncertain themselves; scope-manager's `fixtures.test.ts` reaches 12 uncertain files; and 313 of the 332 tests reach one. The exception is `native-preview-pin.test.mts`, which by its own imports reaches no uncertain file. It is one of the 12 tests that Precision costs, item 1, would free, and freeing it would make its would-skip live.
- **Worth knowing:** DECISIONS 29 catches most of these inputs, coarsely.
  - No test reaches any of the 5,149 files under a `fixtures/` directory, the 3,945 `.shot` files or the 198 `.mdx` files. So an edit to one escalates its package, which every test reaches (Precision costs, item 7).
  - The exceptions are 55 files that the default `inputs.ignore` exempts, which escalate nothing: the 53 `.mdx` files under the root `docs/` (`docs/**`), and 2 `.md` files under `fixtures/` (`**/*.md`). The other 145 `.mdx` files, in `packages/eslint-plugin/docs/rules` and `packages/website/blog`, match neither pattern.
  - It does not catch two kinds of input:
    - A file that the default `inputs.ignore` exempts. One is `packages/integration-tests/fixtures/markdown/Doc.md`, which `tests/markdown.test.ts` lints (`'*.md'`). Another is `docs/packages/Parser.mdx`, which `native-preview-pin.test.mts` reads.
    - A `src/` file that other tests reach. The integration tests load such files through the build and the pack, and `native-preview-pin.test.mts` reads one, `checkNativeVersion.ts`.
  - For both, only uncertainty runs these tests today: `pack-packages.ts` for the integration tests, and the 23 uncertain files that the setup files bring for `native-preview-pin.test.mts`.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it
