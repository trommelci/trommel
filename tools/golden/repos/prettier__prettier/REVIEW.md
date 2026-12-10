# prettier/prettier: review (first pass)

- **Pin:** commit `ed0887e1b7dc9be28195e792c51a4be3f8bc9cd9`, tree `e7db59ff4307c41a077dd2f46130d96933470d63`. The golden commit `e833394c5fc3d1de95c7d7d24280b939952a8965` (tree `b4e3e899a545da18e377b59241fa4fdbb3bef947`) adds only `trommel.config.json`.
- **Engine:** `trommel-static-6`.
- **The map:** 9,806 files, 6,057 lexed, 1,610 tests, 14,895 nodes, 83,038 edges (81,423 static, 1,615 declared), 661 uncertain files, 1,610 tests that reach one.
- **The check:** 4,784 files, 613 unparsed, 2,522 sites, 42,732 resolutions, 0 disagreements. `accepted.json` is empty.
- **Who:** the builder wrote this first pass on 2026-12-04. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **Corrected on 2026-12-06:** Finding 8's "Worth knowing" now names the fixtures that the default `inputs.ignore` would exempt. An outside review of the six first passes found the omission, and the counts were checked again at the pin.
- **Corrected on 2026-12-07:** Finding 1 is fixed (DECISIONS 46, engine `trommel-static-6`). `scripts/release/run.js` now also has an edge to `p:npm:node_modules/prettier`, the root's lookup of the installed copy, so the check finds no disagreement and `accepted.json` is empty. The check line above, the Known-gap row for `shadowedWorkspaces`, the sites that name `prettier` and Finding 1 say so. The engine and map counts in this header are still the first pass's: with the fix the map has 79,013 edges (77,398 static).
- **Corrected on 2026-12-07:** `causeClass` was fixed, so `summary.json`'s `causes` has 13 keys, not 15. Uncertain causes, its table, two class headings and sample 49 use the new keys. The counts were computed again from the map.
- **Corrected on 2026-12-07:** the lockfile node of DECISIONS 45 moved the engine to `trommel-static-6`. `summary.json` now has 14,748 nodes (2,266 `p:`), 81,955 edges (80,340 static) and a SMAP file of 1,177,393 bytes; apart from the map's hashes and the sample, nothing else in it moved. 8 of the 100 sampled edges are new, each right by construction: 4 from the lockfile node to a name node, 1 from an entry to the lockfile node, 3 from a name node, now in the map, to an entry of that name. The sample numbers below are those of the `trommel-static-5` summary, at `e0afef9`.
- **Corrected on 2026-12-10:** nested project lockfiles (DECISIONS 47) make every bare import below `scripts/release`, `scripts/tools/bundle-test`, `scripts/tools/eslint-plugin-prettier-internal-rules` and `website` uncertain. `summary.json` now has 527 uncertain files, 13 more: the 11 of `scripts/release` that Finding 2 counted as not uncertain, and 2 in `scripts/tools/eslint-plugin-prettier-internal-rules`. The tests that reach one stay 1,610. Finding 2 is fixed. Finding 1's file, `scripts/release/run.js`, is now uncertain, so the check no longer compares it and its `open` entry was stale and is removed; the root claim it found is still HANDOFF §8 item 3. The check now compares 4,907 files, 2,526 sites and 42,750 resolutions, with no disagreement.
- **Corrected on 2026-12-07:** Finding 4 is fixed (DECISIONS 48): `website/playground/header.vue` has an uncertain node of its own, and the two `index.module.css` files are scanned and load nothing. Uncertain causes, its table and Precision costs item 1 add that file to the first pass's counts. Every test ran already, so none is forced, and the sample did not move. The map and engine lines now give `summary.json` at `trommel-static-5`, which also counts DECISIONS 51 to 57 (#42); the rest of this review does not show those yet.
- **Corrected on 2026-12-11:** DECISIONS 45 to 50 merged together on `fix/handoff8-combined`, onto `main` at `0b64b83` (which has DECISIONS 44), in merge commits `3708c16`, `52ffb52` and `bd5756f`, with `756c64e` for the imports the engine adds below a nested project. The engine is `trommel-static-6`, one bump for all of them, and the header lines above follow this `summary.json`. Against `main`: static edges 78,424 → 81,423, `p:` nodes 1,388 → 2,266, uncertain files 647 → 661; the tests that reach an uncertain file stay 1,610. The numbers in the corrections above are each fix's own, on its own branch.
- **How:** every source was read at the pin with `git -C .trommel/golden/prettier__prettier show ed0887e:<path>`. A scratch script rebuilt the map through the CLI (same SHA-256 as `summary.json`), then re-ran the lexer and the resolver on each importer to find the import line behind each edge, and resolved the two `moduleNameMapper` keys with the same resolver over the golden tree. It also ran the check's own TypeScript scan over every picked file, for the unparsed files, the unlexed imports and the `createRequire` sites, and walked TypeScript's syntax tree of every picked file for each use of the identifier `require`. Tests per uncertain class were counted with `forwardReach` on the map, once as it is and once without each test's edge to `g:inputs.global` ("by own imports"). The root tsconfig's file list is TypeScript's own reading of it (`parseJsonSourceFileConfigFileContent` over the tree). Lockfile edges were read in `yarn.lock`.

## Config

**The inclusion rule** (the same for all six): the suites of the root runner config and of each workspace's `test` script, Vitest and Jest only, minus type tests.

**The runner.** Jest 30.5.2 (root devDependency `jest: 30.5.2`, `yarn.lock:6354`), with the runner `jest-light-runner/child-process` from `jest-light-runner` 0.8.2 (`yarn.lock:6080`), or `jest-light-runner` itself when `ENABLE_CODE_COVERAGE` is set (`jest.config.js:91-95`). The root `test` script is `jest`. CI's `dev-test.yml` runs `yarn test` on Node 22 and 26 on Linux, macOS and Windows, and `yarn c8 yarn test` once with coverage. `dev-package-test.yml` runs `test:dev-package`, and `prod-test.yml` runs `test:production` and `test:production-standalone` on a build, on Node 14 to 26 (The environment). The root `package.json` has no `workspaces`. Of the nested `package.json` files, three have a `test` script, and none runs Jest (Left out). Jest is not in git, so its defaults are taken from its documentation, as in Task 10.

**The install.** Yarn 4.18.1 (`packageManager: yarn@4.18.1`, `yarnPath: .yarn/releases/yarn-4.18.1.cjs`), with a lockfile of `__metadata.version: 10`, spec §5's "Berry 10". `.yarnrc.yml` sets `nodeLinker: node-modules`, so the install is a hoisted `node_modules`, and `enableScripts: false`. It has no `packageExtensions`.
- The root `resolutions` pin `trim` to `1.0.1`. `remark-parse@npm:8.0.3` asks for `trim: "npm:0.0.1"`, which the rewrite leaves unresolved, so that dependency takes the name node `p:yarn:trim@*` (HANDOFF §11; sample 90).
- Four nested directories are Yarn projects of their own, each with a `package.json` and a `yarn.lock`: `scripts/release`, `scripts/tools/bundle-test`, `scripts/tools/eslint-plugin-prettier-internal-rules` and `website`. `tests/integration/cli/patterns-dirs/yarn.lock` is a CLI fixture with no `package.json`. Trommel reads only the root lockfile (HANDOFF §11): a name the nested project installs that the root's `yarn.lock` lacks is uncertain (Uncertain causes), and one the root also has takes the root's entry, a missing edge that M1's fix for nested project lockfiles closes (Finding 2).

**Where the project comes from.** `jest.config.js` at the root is the only Jest config: `git ls-tree -r --name-only ed0887e | grep -E '(^|/)jest\.config\.'` finds only it, and no `package.json` has a `jest` key (Runner aliases). It sets no `projects`, so it is one project, whose `<rootDir>` is the repository root. Jest names none, so the golden config calls it `default`.

**The project.** Jest's `testMatch` globs are matched with `dot: true` against the absolute path, and its haste map leaves out every file below a `node_modules` directory.

| Project | `include` | `exclude` | Tests | Reason |
|---|---|---|---|---|
| default | `tests/format/**/format.test.js`, `tests/integration/__tests__/**/*.js`, `tests/unit/**/*.js`, `tests/dts/unit/**/*.js` | `**/node_modules/**`, `tests/integration/__tests__/bundle.js` | 1,610 | The four `testMatch` globs (`jest.config.js:103-108`), without `<rootDir>/`. `**/node_modules/**` stands for the haste map's rule, since the config's own `testPathIgnorePatterns` replace Jest's default `/node_modules/`; it removes none of the 23 committed files below a `node_modules` directory, all integration fixtures. `bundle.js` is the plain run's one ignore (below); as a regex under `<rootDir>/` it matches only that file. |

The include matches 1,611 files: 1,510 `format.test.js` files (`flow` 532, `typescript` 240, `js` 238, `css` 85, `markdown` 68, `misc` 53, `graphql` 33, `jsx` 33, `angular` 31, `yaml` 31, `scss` 29, `handlebars` 28, `vue` 23, `less` 21, `json` 15, `mjml` 5, `mdx` 3, `lwc` 2), 77 integration tests, 23 unit tests and `tests/dts/unit/run.js`. The exclude removes `bundle.js`, so the map has 1,610 tests. Task 10 computed the set three ways (the runner's matching emulated, the oracle's matcher, Trommel's `discoverTests`) and got 1,610 each, and its final review recounted it. This review matched the config's patterns against the tree with the oracle's matcher and got the same 1,610 files as `map.tests`.

**The environment.** `jest.config.js` builds `testPathIgnorePatterns` from the environment (lines 7-14 and 36-84). Spec §10 wants the golden config to copy the variant a plain local run gets, and this one does. Each branch:

| Lines | When | Adds to `testPathIgnorePatterns` | A plain local run |
|---|---|---|---|
| 37-39 | `TEST_STANDALONE` is set, or `TEST_RUNTIME` (default `nodejs`, line 11) is not `nodejs` | `tests/integration/` | no |
| 40-42 | `NODE_ENV` is `production` | `tests/unit/` | no |
| 43-46 | otherwise | `tests/integration/__tests__/bundle.js` | **yes** |
| 48-63 | `TEST_RUNTIME` is `browser` | 9 format tests that load plugins or serialize an AST | no |
| 65-71 | Node 18 or older | `tests/integration/__tests__/help-options.js`, `tests/format/html/attributes/lowercase/format.test.js` | no |
| 73-84 | Node 14 or older | 6 more files; `plugin-parsers.js` and `normalize-doc.js` are absent at the pin | no |

A plain local run has no `NODE_ENV` (Jest sets `test`, so `isProduction` is false), no `TEST_STANDALONE` and no `TEST_RUNTIME`, and runs on Node 22 or later, the floor of the root `engines` (`"node": ">=22"`). Its list is `<rootDir>/tests/integration/__tests__/bundle.js` alone, which the golden config copies. It is also what CI's `dev-test.yml` runs. The other variants, counted against the tree:
- `test:dev-package` (`INSTALL_PACKAGE=1`) gets the same list, 1,610 tests. Like `SKIP_PRODUCTION_INSTALL`, it changes only where `PRETTIER_DIR` points (lines 16-29), so only which Prettier the tests load.
- `TEST_STANDALONE=1` alone: 1,534. `test:production`: 1,588 (it runs `bundle.js` and leaves out the 23 unit tests). `test:production-standalone`: 1,511. The `test:production:browser*` scripts: 1,502.
- Development on Node 18 or older: 1,608; on Node 14 or older: 1,604. `prod-test.yml` also runs Node 14, 16 and 18, where these lists combine with the production ones.

`ENABLE_CODE_COVERAGE` changes only the runner. `FULL_TEST` (`dev-test.yml`) changes which checks a format test makes (`tests/config/format-test/run-test.js:55-81`), not which tests run.

**`inputs.global`:** `tests/config/format-test-setup.js` and `tests/integration/integration-test-setup.js`, the two `setupFiles` (`jest.config.js:87-90`), which Jest runs before every test file. Neither name matches the default global input `**/jest.{config,setup}.*`. `jest.config.js` and `package.json` are default global inputs already. No config sets `setupFilesAfterEnv`, `globalSetup` or `globalTeardown`.

**Left out:**
- `scripts/release/tests` (3 files): the `test` script of `scripts/release/package.json` is `node --test` (CI's `release-script-test.yml`), a runner Trommel does not plan.
- `scripts/tools/eslint-plugin-prettier-internal-rules/test.js`: its package's `test` script is `node test.js` (CI's `eslint-rules.yml`).
- `scripts/tools/bundle-test`: its `test` script is `node ./index.js`, which bundles Prettier's build with webpack (CI's `bundler-friendly.yml`), no test runner.
- `tests/integration/__tests__/bundle.js`: the plain run ignores it (The environment).
- Type tests: none. `tests/dts/unit/run.js` is a runtime Jest test that calls TypeScript's API, and it is in.
- `benchmarks/` (scripts run with `node`), `website/` (Docusaurus and Vite, no `test` script) and `packages/plugin-oxc` and `packages/plugin-yuku` (no scripts).
- `modulePathIgnorePatterns` (`<rootDir>/dist`, `<rootDir>/website`, `<rootDir>/scripts/release`) matches no file the `testMatch` globs match, so it is not copied.

## Runner aliases

**`moduleNameMapper`** (`jest.config.js:120-123`) has two entries. Jest reads each key as a regular expression, matched anywhere in a specifier, and replaces a matching specifier with the value. Checked against the rebuilt map:

| # | Key | Target | Sites | Static resolution | Verdict |
|---|---|---|---|---|---|
| 1 | `prettier-local` | `tests/config/prettier-entry.js` | 0 | `external`, package name `prettier-local`, which `yarn.lock` does not know. A site would make its file uncertain ("`prettier-local` is not in yarn.lock"). | no site; uncertain if one appears |
| 2 | `prettier-standalone` | `tests/config/require-standalone.cjs` | 0 | the same, for `prettier-standalone` | no site; uncertain if one appears |

- **No specifier matches either key.** `git grep -n -E "prettier-local|prettier-standalone" ed0887e` finds the two keys themselves, `jest.config.js:121` and `:122`, and nothing else in any file, snapshots included. No lexer record in the 6,057 lexed files contains either string.
- **The tests reach both targets by path instead.** 31 files import `config/prettier-entry.js` relatively: 28 under `tests/integration/__tests__` (27 tests and `bundle.js`), `tests/integration/print-doc.js`, a plugin fixture and `tests/format/misc/empty/format.test.js`. `tests/config/get-prettier.js:10` names `require-standalone.cjs` with `new URL("./require-standalone.cjs", import.meta.url)`, a literal the map records.
- **How the resolution was found.** The resolver over the golden tree resolved each key as a `static`, `dynamic` and `require` import from a unit test, an integration test and `tests/config/format-test/run-prettier.js`. Each is `external` with no lockfile location, which the builder turns into an uncertain reason (Uncertain causes, `<name> is not in yarn.lock`). That is what §10 asks for when the static resolution cannot match the mapper. So whether `jest-light-runner` applies the mapper changes no resolution on this pin.

**Nothing else maps a specifier.**
- `jest.config.js` sets no `roots`, `modulePaths`, `moduleDirectories`, `moduleFileExtensions`, `resolver`, `haste` or `projects`, so Jest's defaults hold (`roots: ["<rootDir>"]`, `moduleDirectories: ["node_modules"]`).
- `git grep -n -E "alias|moduleNameMapper|modulePaths|moduleDirectories|roots|resolver|conditions|mainFields|dedupe|resolve:" ed0887e -- '*.config.*' ':!tests/format/**'` finds `jest.config.js:120`, the lint rule `unicorn/prefer-simplified-conditions` at `eslint.config.js:365`, and `website/vite.config.mjs:25`, `:39`, `:40` and a comment at `:65`. There the playground's production build aliases its dependencies to CDN URLs (`buildCdnAlias`, line 53). No Jest run reads that file. `git grep -n '"jest"' ed0887e -- '*package.json'` finds only the devDependency (`package.json:167`) and the `test` script (`:200`).
- `testEnvironmentOptions.customExportConditions: ["development"]` adds an export condition. Trommel's resolver takes the targets of every condition but `types`, so a `development` target would be among them. No `exports` or `imports` in the tree has one: `git grep -n '"development"' ed0887e -- '*package.json'` finds only `website/package.json:63`, a browserslist query.
- `modulePathIgnorePatterns` hides modules below `dist`, `website` and `scripts/release` from Jest's haste map. It can make a load fail, never send it to another file.
- The root `package.json`'s `imports` field maps `#universal` and `#universal/*` to `src/universal/*.js`, with a `browser` variant. It is Node's own, so the resolver reads it, and the check compares it: 17 imports in 17 files under `src/`. Sample 24 shows both targets.

**Jest's own setup.**
- **`transform: {}`** turns Jest's transform off, so no test file is compiled: no JSX runtime, no hoisting plugin, no import that a transform adds.
- **`setupFiles`** are the golden config's `inputs.global` (Config). Both load modules: `format-test-setup.js` reaches 32 files, and `integration-test-setup.js` reaches every file (Precision costs, items 1 and 2).
- **`runner`, `snapshotSerializers` and `watchPlugins`** name installed packages by string, not by import, and their code is not in git. No test reaches `jest-light-runner`, `jest-snapshot-serializer-ansi` or `jest-watch-typeahead`, so a bump of one escalates the root (DECISIONS 29; Precision costs, item 5). `jest-snapshot-serializer-raw` is imported by `tests/config/format-test/create-snapshot.js`, which every test reaches through `format-test-setup.js`.
- **`jest.config.js`** runs in Jest's process before any test. It imports `esm-utils`, `tests/config/install-browser.js` and `tests/config/install-prettier.js`, which every test reaches through the default global input. Its environment decides `PRETTIER_DIR`, which decides what the tests load (Precision costs, item 2).

## Governing tsconfig

Trommel reads only the nearest `tsconfig.json` (HANDOFF §11). The tree has one, at the root: `git ls-tree -r --name-only ed0887e | grep -E '(^|/)(tsconfig|jsconfig)[^/]*\.json$'` finds only `tsconfig.json`. So it governs all 6,057 lexed files, all 1,610 tests among them.

**No solution config.** It has no `references`, `files` or `extends`. `git grep -n -E '"(references|baseUrl|rootDirs|customConditions|moduleSuffixes|paths|extends|jsx|jsxImportSource)"' ed0887e -- '*.json'` finds nothing. `"files"` appears only in `cspell.json:336`, in the root `package.json:38` (the publish list) and in `tests/integration/cli/config/package/package.json:8` (a Prettier `overrides` entry of a CLI fixture).

**Its `exclude` leaves 5,515 of the 6,057 lexed files out, all tests among them.**
- It has no `include`, so TypeScript takes every file below the root minus `exclude`: `coverage/`, `test*.*`, `jest.config.js`, `bin/`, `dist*/`, `docs/`, `scripts/`, `tests/`, `website/`, `types/`, `index.js`, `standalone.js`, and 24 named sources under `src/`, 20 of which exist at the pin (12 in `src/cli`, 3 in `src/main`, `src/common/get-file-info.js`, `src/config/resolve-config.js`, `src/index.js`, `src/index.cjs`, `src/standalone.js`).
- TypeScript's own reading lists 549 files, 542 of them lexed: 527 under `src/`, the 6 lexed files of `benchmarks/`, the 4 of `packages/`, `eslint.config.js`, `knip.config.js`, `prettier.config.js`, `puppeteer.config.cjs` and `vendors/babel-code-frame-for-test.js`. The other 7 are declaration files under `src/`.
- Left out: `tests/` (5,326), `scripts/` (130), `website/` (32), `src/` (20), `.yarn/` (2), `bin/` (2), `index.js`, `jest.config.js` and `standalone.js`.
- No config anywhere sets `paths`, `baseUrl`, `rootDirs`, `customConditions` or `moduleSuffixes`. So reading only the nearest file changes no resolution here, and neither does a file that `exclude` leaves out.

**What it sets that bears on loading:** `module: NodeNext`, so `moduleResolution` is `nodenext`; `allowJs` and `checkJs`, since the sources are JavaScript; and `resolveJsonModule`. `typeRoots` and `types` affect types only. It sets no `jsx`.

## Sampled edges

The summary's 100 edges, in its order. Provenance 1 is static and 4 is declared. A ⊥ target is a path or name that does not exist, recorded so that its appearing changes the importer. The sample covers 11 strata (from-kind > to-kind), 5 to 10 edges each; `g:inputs.global` has only 5 edges, and all are in it. 62 of the 100 start at a node under `tests/format`, as 5,326 of the 6,057 lexed files are under `tests/`.

**Verdict: 100 right, 0 wrong.** Four come from type syntax that the lexer reads as a runtime import: 31 (Flow's `declare export`), 69 and 70 (TypeScript's `typeof import()`, DECISIONS 14), and 98's importer (Flow's `import typeof`). Each adds an edge, never removes one, and each is in a fixture that no runtime loads.

| # | From | To | Prov. | Verdict | Reason |
|---|---|---|---|---|---|
| 1 | `c:src` | `f:tsconfig.json` | 1 | right | `src/tsconfig.json` is absent (recorded); the root's is next, the only one in the tree. The hub also holds the root `package.json`. |
| 2 | `c:tests/format/flow/flow-repo/dom` | `f:tsconfig.json` | 1 | right | Five absent levels, each `package.json` and `tsconfig.json` recorded, then the root's. |
| 3 | `c:tests/format/flow/flow-repo/node_tests/json_file/package2` | `f:tsconfig.json` | 1 | right | Seven absent levels (recorded), then the root's. The fixture directory `package2` holds no `package.json`. |
| 4 | `c:tests/format/graphql/scalar` | `f:package.json` | 1 | right | Four absent levels (recorded), then the root's. |
| 5 | `c:tests/format/html/yaml` | `f:package.json` | 1 | right | As 4. |
| 6 | `c:tests/format/js/assignment-expression` | `f:tsconfig.json` | 1 | right | Four absent levels (recorded), then the root's. |
| 7 | `c:tests/format/js/ignore/semi` | `f:package.json` | 1 | right | Five absent levels (recorded), then the root's. |
| 8 | `c:tests/format/js/object-prop-break-in` | `f:tsconfig.json` | 1 | right | As 6. |
| 9 | `c:tests/format/vue/vue` | `f:tsconfig.json` | 1 | right | As 6. |
| 10 | `c:tests/integration/cli/experimental-cli/test-0` | `f:package.json` | 1 | right | Five absent levels (recorded), then the root's. |
| 11 | `f:scripts/build/builders/javascript-module.js` | `p:npm:node_modules/esbuild` | 1 | right | Line 5 imports `esbuild`. The root declares `esbuild: 0.28.2`, and the lookup links `esbuild@npm:0.28.2` (`yarn.lock:4416`). |
| 12 | `f:scripts/build/transform/transforms/get-public-doc-functionality.js` | `p:npm:node_modules/make-synchronized` | 1 | right | Line 3. The root declares `make-synchronized: 0.8.0` (`yarn.lock:6708`). |
| 13 | `f:scripts/generate-builtin-plugins.js` | `f:tests/format/yaml/flow-sequence/array-key.yml` | 1 | right | Line 10, `new URL("../", import.meta.url)`, names the repository root, so the file depends on every file below it (DECISIONS 26). One of six scripts that name the root (Precision costs, item 1). |
| 14 | `f:scripts/generate-changelog.js` | `f:tests/format/js/try-statement/format.test.js` | 1 | right | Line 61, `new URL("../", import.meta.url)`, as 13. |
| 15 | `f:scripts/generate-changelog.js` | `p:npm:node_modules/@clack/prompts` | 1 | right | Line 13. The root declares `@clack/prompts: 1.9.0` (`yarn.lock:521`). |
| 16 | `f:scripts/generate-flow-estree-type-definition.js` | `f:tests/format/html/script/module-attributes.html` | 1 | right | Line 10, `new URL("../", import.meta.url)`, as 13. |
| 17 | `f:scripts/generate-flow-estree-type-definition.js` | `f:tests/format/js/decorators/rest-parameters/constructor.js` | 1 | right | As 16. |
| 18 | `f:scripts/generate-flow-estree-type-definition.js` | `f:tests/format/js/import-assertions/bracket-spacing/re-export.js` | 1 | right | As 16. |
| 19 | `f:scripts/generate-flow-estree-type-definition.js` | `f:tests/format/typescript/prettier-ignore/__snapshots__/format.test.js.snap` | 1 | right | As 16. A snapshot is a file below the root like any other. |
| 20 | `f:scripts/release/steps/show-instructions-after-npm-publish.js` | `d:__mocks__` | 1 | right | Lines 1 to 3 import `node-style-text`, `outdent` and `verkit`, packages. The resolver records the root `__mocks__` listing (absent, ⊥), where Jest finds a manual mock of a package, and `scripts/release/__mocks__` for the importer's own package directory. |
| 21 | `f:scripts/utilities/index.js` | `f:tests/format/angular/control-flow/default-never.html` | 1 | right | Line 35, `new URL("../../", import.meta.url)`, names the root, as 13. A test imports this file, which is how every test reaches every file (Precision costs, item 1). |
| 22 | `f:scripts/utilities/index.js` | `f:tests/format/js/assignment-expression/issue-1966.js` | 1 | right | As 21. |
| 23 | `f:scripts/utilities/index.js` | `f:tests/format/typescript/module/namespace-function.ts` | 1 | right | As 21. |
| 24 | `f:src/language-html/print/tag.js` | `c:src/language-html/print` | 1 | right | Its own directory's config hub. Line 5's `#universal/assert` is a subpath import of the root `package.json`'s `imports`, read through this hub; it lands on `src/universal/assert.browser.js` and `src/universal/assert.js`. |
| 25 | `f:src/universal/index.js` | `d:__mocks__` | 1 | right | Lines 2 and 19 import and re-export `url-or-path`, a package, as 20. |
| 26 | `f:src/utilities/import-from-file.js` | `u:src/utilities/import-from-file.js` | 1 | right | Line 7, `import(url)`, where `url` is `import-meta-resolve`'s result for a caller's specifier: non-literal. |
| 27 | `f:src/utilities/whitespace-utilities.js` | `c:src/utilities` | 1 | right | Its own config hub. Line 1 imports `escape-string-regexp`. |
| 28 | `f:tests/format/flow/_errors_/module-attributes-static.js` | `d:__mocks__` | 1 | right | Line 1 imports `foo.json`, a bare name, as 20. `yarn.lock` does not know it, so the file is uncertain. A fixture, read as text. |
| 29 | `f:tests/format/flow/flow-repo/annot/any/B.js` | `r:tests/format/flow/flow-repo/annot/any/A` | 1 | right | Line 1, `import A from "./A"`. |
| 30 | `f:tests/format/flow/flow-repo/computed_props/test2.js` | `r:tests/format/flow/flow-repo/computed_props/test` | 1 | right | Line 1, `require('./test')`. TypeScript cannot parse the file (Known-gap patterns, unparsed files), and its error-tolerant tree has the same site. |
| 31 | `f:tests/format/flow/flow-repo/declare_export/ES6_ExportAllFromMulti.js` | `r:tests/format/flow/flow-repo/declare_export/ES6_ExportAllFrom_Source2` | 1 | right | Line 4, `declare export * from "./ES6_ExportAllFrom_Source2"`, read as a re-export. Flow strips a `declare export`, so it loads nothing at run time; the edge is extra, in a fixture. |
| 32 | `f:tests/format/flow/flow-repo/function/call.js` | `c:tests/format/flow/flow-repo/function` | 1 | right | Its own config hub. The file imports nothing. |
| 33 | `f:tests/format/flow/flow-repo/get-imports/c.js` | `g:workspaces` | 1 | right | Line 3, `require('b')`. A bare name is looked up in the workspace map, whose one name is the root's `prettier`, so the map's set of names is evidence. |
| 34 | `f:tests/format/flow/flow-repo/haste_name_reducers_defaults/Module1.js` | `u:tests/format/flow/flow-repo/haste_name_reducers_defaults/Module1.js` | 1 | right | Line 3, `require('test')`, a Flow haste name that `yarn.lock` does not know. |
| 35 | `f:tests/format/flow/flow-repo/incremental_mixed_naming_cycle/a.js` | `d:__mocks__` | 1 | right | Line 7, `require('C')`, as 20. |
| 36 | `f:tests/format/flow/flow-repo/mapped_types/pick_and_omit.js` | `c:tests/format/flow/flow-repo/mapped_types` | 1 | right | Its own config hub. The file imports nothing. |
| 37 | `f:tests/format/flow/flow-repo/more_classes/Foo.js` | `p:npm:node_modules/Bar` | 1 | right | Line 4, `require('Bar')`. `yarn.lock` has no `Bar`: a ⊥ lookup, and the file is uncertain. |
| 38 | `f:tests/format/flow/flow-repo/name_prop/format.test.js` | `c:tests/format/flow/flow-repo/name_prop` | 1 | right | Its own config hub. A test with no imports: it calls the global `runFormatTest` that the setup file defines. |
| 39 | `f:tests/format/flow/flow-repo/new_react/props5.js` | `d:__mocks__` | 1 | right | Line 1, `require('React')`, as 20. |
| 40 | `f:tests/format/flow/flow-repo/node_tests/json_file/test.js` | `r:tests/format/flow/flow-repo/node_tests/json_file/json_false` | 1 | right | Line 21, `require('./json_false')`. No file exists with any probed extension, so the hub records each absent, and the file is uncertain. |
| 41 | `f:tests/format/flow/flow-repo/node_tests/json_file/test.js` | `r:tests/format/flow/flow-repo/node_tests/json_file/json_number` | 1 | right | Line 19, as 40. |
| 42 | `f:tests/format/flow/flow-repo/optional/format.test.js` | `g:inputs.global` | 4 | right | A test of the project. Every test depends on the global inputs. |
| 43 | `f:tests/format/flow/flow-repo/recheck/i2.js` | `r:tests/format/flow/flow-repo/recheck/i1` | 1 | right | Line 3, `require('./i1')`. |
| 44 | `f:tests/format/flow/flow-repo/refinements/tagged_union_import.js` | `r:tests/format/flow/flow-repo/refinements/constants` | 1 | right | Line 3, `import { SUCCESS, ERROR } from './constants'`. |
| 45 | `f:tests/format/flow/flow-repo/sealed/proto.js` | `c:tests/format/flow/flow-repo/sealed` | 1 | right | Its own config hub. |
| 46 | `f:tests/format/flow/import-type-specifier/test.js` | `u:tests/format/flow/import-type-specifier/test.js` | 1 | right | Lines 5 and 11 import `../module` and `../../helpers/transformRouterContext`, which do not exist. Lines 6, 8 and 9 are `import type`. |
| 47 | `f:tests/format/js/binary-expression/long-chain/format.test.js` | `g:workspaces` | 1 | right | Line 1 imports `outdent`, as 33. A test that builds its snippets with it. |
| 48 | `f:tests/format/js/deferred-import-evaluation/import-defer.js` | `p:npm:node_modules/x` | 1 | right | Line 1, `import defer * as ns from "x"`: a ⊥ lookup, and the file is uncertain. |
| 49 | `f:tests/format/js/directives/newline.js` | `p:npm:node_modules/a` | 1 | right | Line 5 imports `a`, as 48. The summary files this reason under `<name> is not in yarn.lock` (Uncertain causes; under `a is not in yarn.lock` until 2026-12-07). |
| 50 | `f:tests/format/js/export-star/export-star-as-string2.js` | `u:tests/format/js/export-star/export-star-as-string2.js` | 1 | right | Line 1 re-exports from `foo`, which `yarn.lock` does not know. |
| 51 | `f:tests/format/js/export-star/export-star-as.js` | `u:tests/format/js/export-star/export-star-as.js` | 1 | right | Line 1, `mod`, as 50. |
| 52 | `f:tests/format/js/filtered-namespaces/parse/import-module-export-names.js` | `d:__mocks__` | 1 | right | Line 1 imports `x`, as 20. |
| 53 | `f:tests/format/js/filtered-namespaces/parse/import-newline-as.js` | `u:tests/format/js/filtered-namespaces/parse/import-newline-as.js` | 1 | right | Line 1, `x`, as 50. |
| 54 | `f:tests/format/js/ignore/issue-10661.js` | `c:tests/format/js/ignore` | 1 | right | Its own config hub. |
| 55 | `f:tests/format/js/import-assertions/bracket-spacing/static-import.js` | `r:tests/format/js/import-assertions/bracket-spacing/foo.json` | 1 | right | Line 1, `import json from "./foo.json" assert { type: "json" }`. The file does not exist, so the hub records it absent, and the importer is uncertain. |
| 56 | `f:tests/format/js/import-attributes/bracket-spacing/re-export.js` | `d:__mocks__` | 1 | right | Line 1 re-exports from `foo.json`, a bare name, as 20. |
| 57 | `f:tests/format/js/import-statement/long-module-name/import-expression.js` | `u:tests/format/js/import-statement/long-module-name/import-expression.js` | 1 | right | Lines 1 and 2 (`import()`) and line 6 (`import.meta.resolve()`) name a path that does not exist. |
| 58 | `f:tests/format/js/module-string-names/module-string-names-export.js` | `d:__mocks__` | 1 | right | Line 5 re-exports from `Confucius`, a bare name, as 20. |
| 59 | `f:tests/format/js/multiparser-graphql/format.test.js` | `g:inputs.global` | 4 | right | A test, as 42. |
| 60 | `f:tests/format/js/non-strict/argument-name-clash.js` | `c:tests/format/js/non-strict` | 1 | right | Its own config hub. |
| 61 | `f:tests/format/less/function-call/format.test.js` | `g:inputs.global` | 4 | right | A test, as 42. |
| 62 | `f:tests/format/markdown/commonmark-test-suite/format.test.js` | `d:__mocks__` | 1 | right | Line 1 imports `commonmark-test-suite`, a root devDependency, as 20. |
| 63 | `f:tests/format/misc/check-ignore-pragma/disabled/js/format.test.js` | `g:inputs.global` | 4 | right | A test, as 42. |
| 64 | `f:tests/format/typescript/_errors_/modifiers/format.test.js` | `p:npm:node_modules/outdent` | 1 | right | Line 1. The root declares `outdent: 0.8.0` (`yarn.lock:7608`). |
| 65 | `f:tests/format/typescript/conformance/declarationEmit/typePredicates/format.test.js` | `g:inputs.global` | 4 | right | A test, as 42. |
| 66 | `f:tests/format/typescript/conformance/types/importEqualsDeclaration/importEqualsDeclaration.ts` | `p:npm:node_modules/glo_m4` | 1 | right | Line 1, `import glo_m4 = require("glo_m4")`, as 48. |
| 67 | `f:tests/format/typescript/conformance/types/typeParameter/format.test.js` | `c:tests/format/typescript/conformance/types/typeParameter` | 1 | right | Its own config hub, as 38. |
| 68 | `f:tests/format/typescript/import-type/comma/format.test.js` | `g:inputs.global` | 4 | right | A test, as 42. |
| 69 | `f:tests/format/typescript/import-type/long-module-name/long-module-name4.ts` | `r:tests/format/typescript/import-type/long-module-name/long/long/long/long/long/path/to/rules/no-dupe-class-members` | 1 | right | Line 8, `typeof import('./long/…/no-dupe-class-members')` in a type position, which the lexer records as a dynamic import by design (DECISIONS 14). The path does not exist. |
| 70 | `f:tests/format/typescript/import-type/long-module-name/long-module-name4.ts` | `u:tests/format/typescript/import-type/long-module-name/long-module-name4.ts` | 1 | right | The 23 such records (lines 2 to 22, 27 and 29) are all unresolved, as 69. |
| 71 | `f:tests/format/typescript/method/format.test.js` | `c:tests/format/typescript/method` | 1 | right | Its own config hub, as 38. |
| 72 | `f:tests/format/typescript/method/format.test.js` | `g:inputs.global` | 4 | right | A test, as 42. |
| 73 | `f:tests/integration/__tests__/with-parser-inference.js` | `g:workspaces` | 1 | right | Line 1 imports `outdent`, as 33. Line 2 imports `../../config/prettier-entry.js`. |
| 74 | `f:tests/integration/env.js` | `d:__mocks__` | 1 | right | Line 2 imports `esm-utils`, as 20. |
| 75 | `f:tests/integration/run-cli.js` | `f:tests/integration/__tests__/log-level.js` | 1 | right | Line 22, `new URL("./", import.meta.url)`, names `tests/integration/`, so the file depends on all 478 files below it (DECISIONS 26). It is the CLI worker's base directory. |
| 76 | `f:website/playground/buttons.jsx` | `p:npm:node_modules/vue` | 1 | right | Line 2 imports `vue`, which only `website/yarn.lock` installs: a ⊥ lookup in the root `yarn.lock`, and the file is uncertain. |
| 77 | `f:website/playground/composables/use-theme.js` | `u:website/playground/composables/use-theme.js` | 1 | right | Line 1, `vue`, as 76. |
| 78 | `g:inputs.global` | `f:jest.config.js` | 4 | right | It matches the default global input `**/jest.{config,setup}.*`; the runner config. |
| 79 | `g:inputs.global` | `f:package.json` | 4 | right | The default global input `package.json`. |
| 80 | `g:inputs.global` | `f:tests/config/format-test-setup.js` | 4 | right | The golden config's `inputs.global`, from `setupFiles`. |
| 81 | `g:inputs.global` | `f:tests/integration/integration-test-setup.js` | 4 | right | As 80. |
| 82 | `g:inputs.global` | `f:website/vite.config.mjs` | 4 | right | It matches the default global input `**/{vite,vitest}.config.*`. The playground's Vite config; no Jest run reads it (Precision costs, item 3). |
| 83 | `p:yarn:@babel/plugin-syntax-optional-catch-binding@npm:7.8.3` | `p:yarn:@babel/core@*` | 1 | right | Its entry (`yarn.lock:344`) lists `"@babel/core": ^7.0.0-0` under `peerDependencies`. A peer is an edge to the name node, which links every copy. |
| 84 | `p:yarn:@babel/plugin-syntax-optional-chaining@npm:7.8.3` | `p:yarn:@babel/helper-plugin-utils@npm:7.29.7` | 1 | right | Its entry (`yarn.lock:355`) lists `"@babel/helper-plugin-utils": "npm:^7.8.0"`, which line 138 resolves to 7.29.7. |
| 85 | `p:yarn:@typescript-eslint/type-utils@npm:8.72.2` | `p:yarn:@typescript-eslint/typescript-estree@npm:8.72.2` | 1 | right | Its entry (`yarn.lock:2943`) lists `"@typescript-eslint/typescript-estree": "npm:8.72.2"`, the entry at line 2966. |
| 86 | `p:yarn:cacheable@npm:2.5.0` | `p:yarn:qified@npm:0.10.1` | 1 | right | Its entry (`yarn.lock:3632`) lists `qified: "npm:^0.10.1"`, which line 8400 resolves to 0.10.1. |
| 87 | `p:yarn:esbuild@npm:0.28.2` | `p:yarn:@esbuild/freebsd-arm64@npm:0.28.2` | 1 | right | Its entry (`yarn.lock:4416`) lists it at line 4426, the entry at line 1220. Each platform package is an edge, installed or not. |
| 88 | `p:yarn:jest-runner@npm:30.5.2` | `p:yarn:@jest/console@npm:30.5.2` | 1 | right | Its entry (`yarn.lock:6173`) lists `"@jest/console": "npm:30.5.2"`, the entry at line 1546. |
| 89 | `p:yarn:mdast-util-from-markdown@npm:2.1.0` | `p:yarn:devlop@npm:1.1.0` | 1 | right | Its entry (`yarn.lock:6741`) lists `devlop: "npm:^1.0.0"`, which line 4248 resolves to 1.1.0. |
| 90 | `p:yarn:remark-parse@npm:8.0.3` | `p:yarn:repeat-string@npm:1.6.1` | 1 | right | Its entry (`yarn.lock:8484`) lists `repeat-string: "npm:^1.5.4"`, which line 8508 resolves to 1.6.1. Its `trim: "npm:0.0.1"`, which the root's `resolutions` rewrote, goes to the name node `p:yarn:trim@*` (Config). |
| 91 | `p:yarn:unist-util-visit-parents@npm:6.1.0` | `p:yarn:@types/unist@npm:3.0.3` | 1 | right | Its entry (`yarn.lock:9480`) lists `"@types/unist": "npm:^3.0.0"`, which line 2845 resolves to 3.0.3. |
| 92 | `r:tests/format/flow/flow-repo/annot/any/A` | `f:tests/format/flow/flow-repo/annot/any/A.js` | 1 | right | The bare path is not a file; of the extensions probed, only `.js` exists. The hub records the others and the directory as absent. Imported as `./A` by `B.js` (sample 29). |
| 93 | `r:tests/format/flow/flow-repo/cycle/B` | `f:tests/format/flow/flow-repo/cycle/B.js` | 1 | right | As 92; imported by `cycle/A.js`. |
| 94 | `r:tests/format/flow/flow-repo/deps/E` | `f:tests/format/flow/flow-repo/deps/E.js` | 1 | right | As 92; imported by `deps/C.js`. |
| 95 | `r:tests/format/flow/flow-repo/deps/G` | `f:tests/format/flow/flow-repo/deps/G.js` | 1 | right | As 92; imported by `deps/C.js`. |
| 96 | `r:tests/format/flow/flow-repo/disjoint-union-perf/jsAst` | `f:tests/format/flow/flow-repo/disjoint-union-perf/jsAst.js` | 1 | right | As 92; imported by `emit.js`. |
| 97 | `r:tests/format/flow/flow-repo/facebookisms/Bar` | `f:tests/format/flow/flow-repo/facebookisms/Bar.js` | 1 | right | As 92; imported by `facebookisms/test.js`. |
| 98 | `r:tests/format/flow/flow-repo/import_typeof/ExportCJSDefault_Number` | `f:tests/format/flow/flow-repo/import_typeof/ExportCJSDefault_Number.js` | 1 | right | As 92. Its importer, `import_typeof.js:83`, is Flow's `import typeof num_cjs_default from "./ExportCJSDefault_Number"`, a type import that the lexer reads as a value import. |
| 99 | `r:tests/format/flow/flow-repo/recheck/c1` | `f:tests/format/flow/flow-repo/recheck/c1.js` | 1 | right | As 92; imported by `recheck/c2.js`. |
| 100 | `r:tests/format/flow/flow-repo/sealed/proto` | `f:tests/format/flow/flow-repo/sealed/proto.js` | 1 | right | As 92; imported by `sealed/sealed.js`. |

## Uncertain causes

515 files are uncertain, with 1,363 reasons. `summary.json`'s `causes` has 14 keys. Three specifiers here are odd, and each falls under its class:
- the package `a`, which format fixtures import (46 reasons, 11 files), and `require('not a module name')` at `tests/format/flow/flow-repo/require/not_builtin_require.js:4` (1) are under `<name> is not in yarn.lock`;
- the empty specifier `''` at `tests/format/js/import-statement/comments.js:1`, `:6`, `:13` and `:19` (4) is `<name> is unresolved (invalid package name)`.

Until 2026-12-07, `causeClass` (`tools/golden/src/summary.ts`) kept a reason that starts with `a ` whole, and named a leading specifier only when it had no space, so these were three keys of their own. It now takes the class from the end of the reason (corrected 2026-12-07).

96 files fall in more than one key, 86 of them under `tests/format`. "Tests reaching" counts the tests that reach a file with a reason of the class. "By own imports" counts the tests that reach such a file with their edges to `g:inputs.global` removed.

| Class (`summary.json` key) | Reasons | Files | Tests reaching | By own imports | Safe? |
|---|---|---|---|---|---|
| `<name> is not in yarn.lock` | 641 | 306 | 1,610 | 2 | Safe |
| `<name> is unresolved (invalid package name)` | 4 | 1 | 1,610 | 2 | Safe |
| `<name> is unresolved (not found)` | 216 | 87 | 1,610 | 37 | Safe |
| `<name> is unresolved (remote module)` | 1 | 1 | 1,610 | 2 | Safe |
| `a .vue file that is imported is not lexed, so its own imports are unknown` | 1 | 1 | 1,610 | 2 | Safe |
| `a dynamic import with a non-literal specifier is unresolved (non-literal)` | 48 | 27 | 1,610 | 42 | Safe |
| `a meta-resolve import with a non-literal specifier is unresolved (non-literal)` | 1 | 1 | 1,610 | 2 | Safe |
| `a require import with a non-literal specifier is unresolved (non-literal)` | 13 | 8 | 1,610 | 11 | Safe |
| `a require-resolve import with a non-literal specifier is unresolved (non-literal)` | 1 | 1 | 1,610 | 7 | Safe |
| `a url import with a non-literal specifier is unresolved (non-literal)` | 14 | 13 | 1,610 | 39 | Safe |
| `lexer jsx-syntax` | 173 | 70 | 1,610 | 2 | Safe |
| `lexer unbalanced` | 29 | 28 | 1,610 | 2 | Safe |
| `lexer unrecognized-import` | 26 | 16 | 1,610 | 2 | Safe |
| `lexer unterminated-jsx` | 195 | 86 | 1,610 | 3 | Safe |

**All 1,610 tests reach all 515 uncertain files** and run on every plan, through three routes, each enough alone (Precision costs, items 1 to 3):
- `tests/integration/integration-test-setup.js`, a setup file of every test, reaches every file in the tree, all 515 uncertain files among them;
- `tests/config/format-test-setup.js` reaches `tests/config/get-prettier.js`, `tests/config/format-test/run-prettier.js` and `tests/config/browser-prettier/server.js`;
- the default global input `website/vite.config.mjs` is uncertain, and so is `website/scripts/collect-dependencies.mjs`, which it imports.

So no test reaches files of one class only. By their own imports, 47 tests reach an uncertain file (39 integration, 4 format, 3 unit and the dts test), and the other 1,563 (1,506 format, 37 integration, 20 unit) reach none. Two of the 47, `tests/integration/__tests__/node-version-check.js` and `tests/unit/syntax-transform.js`, reach every file by their own imports (Precision costs, item 1), which is the 2 in most rows.

All fifteen are safe for one reason: an uncertain file is a seed of every plan, so every test that reaches it runs.

**What the 515 are.** 449 are under `tests/format`: 448 fixtures and one test. A format test reads its fixtures as text through `fs` and never loads them, and the fixtures are written to exercise the formatter: they import packages and files that do not exist, or use syntax the lexer stops on. The other 66 are Prettier's own loads by path (4 under `src/`), the test harness and the integration tests (19 under `tests/`), the build, release and lint scripts with two benchmarks and `eslint.config.js` (22), and the website (21, with `website/playground/header.vue`, DECISIONS 48).

**`<name> is not in yarn.lock`: names the root lockfile does not know.**
- **What:** 641 reasons in 306 files. 287 are format fixtures, with names such as `x`, `a`, `foo`, `react`, `Bar` and `glo_m4` (samples 34, 37, 48 to 53, 66). 16 are under `website/`: `vue`, `@codemirror/*`, `@docusaurus/*`, `@theme/*`, `react`, `vite` and the other packages that only `website/yarn.lock` installs (samples 76 and 77). The other 3 are `enquirer` at `scripts/release/steps/choose-version.js:1` and `publish-to-npm.js:1`, from `scripts/release/yarn.lock`, and `webpack` at `scripts/tools/bundle-test/index.js:4`, from that project's own lockfile.
- **Why:** Trommel reads only the root lockfile (HANDOFF §11), and a name it does not know is uncertain.
- **Tests:** by own imports, only the two that reach every file.

**`<name> is unresolved (not found)`: absent paths.**
- **What:** 216 reasons in 87 files. 69 are format fixtures. The other 18:
  - an installed package by path: `../node_modules/prettier/index.mjs` at `benchmarks/get-preferred-quote.js:3`, `benchmarks/print-doc-to-string.js:4` and `scripts/generate-flow-estree-type-definition.js:7`; `../node_modules/prettier/package.json` at `scripts/draft-blog-post.js:27`; and `../node_modules` at `scripts/build-website.js:23`;
  - build output and temporary files: `../../../dist/` at `tests/config/format-test/run-prettier.js:91` and `tests/config/browser-prettier/server.js:6`, the 14 `dist/prettier/…` imports of `tests/dts/unit/cases/parsers.ts`, and `.tmp` paths at `scripts/release/steps/post-publish-steps.js:25`, `scripts/update-babel-plugin-tests.js:18` and `scripts/tools/bundle-test/index.js:29`;
  - fixture paths that integration tests name with `new URL()` and that are not in git: `tests/integration/__tests__/config-invalid.js:115`, `config-resolution.js` (11 reasons), `file-info.js` (8), `infer-parser.js:264` and `resolve-config-file.js:12`;
  - `../../src/__dummy.js` at `tests/unit/syntax-transform.js:7`, a file name the test hands to the transform, and `website/static/service-worker.mjs:3` and `:4`, which import from `website/static/lib/`, a directory `.gitignore` keeps out.
- **Tests:** by own imports, 37: the 36 that reach `browser-prettier/server.js` through `tests/config/get-prettier.js` (Precision costs, item 4) and the dts test, which reaches `parsers.ts` through its `cases` URL.

**`<name> is unresolved (remote module)`.** `website/static/service-worker.mjs:1` imports `sw-toolbox` from a `cdnjs.cloudflare.com` URL. **Tests:** the two that reach every file.

**`a dynamic import with a non-literal specifier is unresolved (non-literal)`: loads by path.**
- **What:** 48 reasons in 27 files.
  - Prettier itself loads plugins and config files by path: `src/main/plugins/load-plugin.js:14`, `:18` and `:23`, `src/utilities/import-from-file.js:7` (sample 26) and `src/config/prettier-config/loaders.js:29`.
  - The harness loads Prettier from `PRETTIER_DIR`: `tests/config/get-prettier.js:11`, `:17` and `:28`, `tests/integration/cli-worker.js:25`, `:30` and `:106`, `tests/config/format-test/run-prettier.js:98` (the built plugins), and `tests/config/browser-prettier/main.js:73` and `:91`.
  - Two integration tests and one format test load by path: `tests/integration/__tests__/mockable.js:5`, `plugin-name.js:19`, and `tests/format/misc/plugins/embed-async-printer/format.test.js`.
  - 8 scripts under `scripts/`, 2 files under `website/static` and 7 format fixtures.
- **Tests:** by own imports, 42. 36 reach `get-prettier.js`. The dts test, `tests/integration/__tests__/help-options.js` and the unit tests `config-loader.js` and `invalid-config.js` reach Prettier's own loaders, and `mockable.js` and `embed-async-printer/format.test.js` are such files themselves.

**`a require import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** 13 reasons in 8 files: `src/utilities/require-from-file.js:5`, `tests/integration/env.js:8` (`require(path.join(PRETTIER_DIR, "package.json"))`), `tests/integration/__tests__/experimental-cli.js:29` and `:30` (Known-gap patterns, `shadowedWorkspaces`), `tests/integration/__tests__/bundle.js:33`, `:36` and `:216` (a test the plain run leaves out), `scripts/tools/bundle-test/index.js:92`, and 5 in three format fixtures.
- **Tests:** by own imports, 11: those that reach `require-from-file.js` or `env.js`, and `experimental-cli.js` itself.

**`a require-resolve import with a non-literal specifier is unresolved (non-literal)`.** `src/config/prettier-config/loaders.js:23`, `require.resolve(…)` through the `require` that line 21 creates for a config file. **Tests:** by own imports, 7.

**`a meta-resolve import with a non-literal specifier is unresolved (non-literal)`.** `scripts/build/packages/prettier.js:24`. **Tests:** the two that reach every file.

**`a url import with a non-literal specifier is unresolved (non-literal)`.**
- **What:** 14 reasons in 13 files: `eslint.config.js:16` and `website/scripts/update-stable-docs.mjs:49` (Task 10's class C, Finding 6), `tests/config/browser-prettier/server.js:13`, four integration tests (`cache.js:6`, `experimental-cli.js:65`, `file-info.js:143` and `:196`, `ignore-path.js:10`), 5 scripts under `scripts/`, and `website/docusaurus.config.js:20`.
- **Tests:** by own imports, 39: the 36 through `server.js`, and `cache.js`, `ignore-path.js` and `experimental-cli.js` themselves.

**`lexer jsx-syntax`, `lexer unbalanced`, `lexer unrecognized-import` and `lexer unterminated-jsx`: fixtures the lexer stops on.**
- **What:** 423 diagnostics in 104 format fixtures, all under `tests/format`. Range and cursor markers such as `<<<PRETTIER_RANGE_START>>>` and `<|>` (`tests/format/js/range/array.js`, `tests/format/js/cursor/range-0.js`) and Flow and TypeScript generics in arrow types (`type F = <T>(T) => T` at `tests/format/flow/generic/type.js:1`) read as JSX. Phase imports the lexer does not recognise, such as `import.defer("foo")` and `import.sync("./foo.js")` (`tests/format/js/deferred-import-evaluation/dynamic-import.js:1`, `tests/format/js/import-sync/import-sync.js:1`), give `unrecognized-import`.
- **Tests:** by own imports, the two that reach every file, and for `unterminated-jsx` also `tests/format/js/bom/format.test.js`, whose `new URL("../eol/", import.meta.url)` names three such fixtures.

**`<name> is unresolved (invalid package name)`.** The empty specifier of `tests/format/js/import-statement/comments.js` (above). **Tests:** the two that reach every file.

## Known-gap patterns

The five counts of spec §6, from `summary.json`'s `patterns`:

| Pattern | Count | Where it falls |
|---|---|---|
| `unlexedImports`: imports of `.vue`, `.svelte`, `.astro`, `.mdx` or stylesheet files | 6 | `./SomeCSSFile.css` at `tests/format/flow/flow-repo/config_module_name_mapper_filetype/test.js:3` and `:4` (no such file); `react-tweet/theme.css` at `website/docusaurus.config.js:111`, through the `require` that line 9 creates; `./header.vue` at `website/playground/index.jsx:7`; `./index.module.css` at `website/src/pages/index.jsx:9` and `website/src/pages/users/index.jsx:7`. All five importers are uncertain already, and no Jest run loads any of them. Finding 4 (fixed, DECISIONS 48). |
| `fileLinks`: `file:` dependencies outside the workspace | 0 | Nowhere: `git grep -n '"file:' ed0887e -- '*package.json'` finds nothing. |
| `createRequireSites` | 22 | Calls through a `createRequire` result: 8 `require.resolve` calls in `scripts/build/packages/prettier.js`, 4 in `scripts/build/builders/javascript-module.js` (lines 48, 51, 96, 97), 3 in `tests/integration/__tests__/experimental-cli.js` (lines 29 and 30), 2 in `scripts/draft-blog-post.js`, and 1 each in `scripts/tools/bundle-test/index.js`, `src/config/prettier-config/loaders.js`, `src/utilities/require-from-file.js`, `tests/config/install-browser.js` and `website/docusaurus.config.js`. Since DECISIONS 41 each is a record. Two of the nine files are not uncertain, `javascript-module.js` and `tests/config/install-browser.js:4` (`createRequire(import.meta.url)("make-synchronized")`), and the check compares their sites and finds no disagreement. Finding 5. |
| `globBars`: `import.meta.glob` patterns containing `\|` | 0 | Nowhere: `git grep -n import.meta.glob ed0887e` finds nothing. |
| `shadowedWorkspaces` | 1 | `prettier`: the root's name, which Trommel claims as a workspace at the root (`packages/core/src/resolve/resolver.ts:718-720`), and also installed by `yarn.lock` as `prettier@npm:3.10.1` (line 8126) from the devDependency `"prettier": "3.10.1"`. prettier has no workspaces. Below, and Finding 1. Since DECISIONS 46 every bare import of the name also has an edge to `p:npm:node_modules/prettier`, beside the root's files. |

**The four sites that name `prettier`** (the check's TypeScript scan over every picked file):
- `scripts/generate-builtin-plugins.js:7` (`import { format } from "prettier"`) and `scripts/generate-unused-typescript-specifiers.js:5` are in the root's package scope, so Node resolves them by self-reference through the root's `exports`, as Trommel does: to `src/index.js`, and Trommel adds `src/index.cjs`.
- `scripts/release/run.js:9` is in another package scope, where Node loads the installed copy. Finding 1, fixed by DECISIONS 46: the import now also has the copy's edge, and the `open` entry is gone.
- `tests/integration/__tests__/experimental-cli.js:30` loads `prettier/package.json` through `createRequire(require.resolve("@prettier/cli/package.json"))`, from `@prettier/cli`'s install, where Node also finds `node_modules/prettier`. Its base is not the file's own, so DECISIONS 41 makes it a non-literal record, and the file is uncertain. Task 10 counted it among the self-references.

**The coarse `createRequire` rule (DECISIONS 41).** `git grep -n -w createRequire ed0887e` gives 20 lines: 9 imports, 8 bindings `const require = createRequire(…)`, the 2 chained calls `tests/config/install-browser.js:4` and `experimental-cli.js:30`, and the text of an esbuild banner inside a template literal (`scripts/build/esbuild-plugins/shim-commonjs-objects.js:23`). None is a reference that is neither an import specifier nor a call, so the rule makes no file uncertain.

Two more gaps on M1's fix list:
- **`require` as a value** (`const r = require; r('./x')`, `foo(require)`), which gives no record and no uncertainty: **present in one file,** `.yarn/releases/yarn-4.18.1.cjs` (Finding 3). A walk of TypeScript's syntax tree over the 6,057 picked files classified each of the 462 identifiers named `require`:
  - 68 outside `tests/format`: 29 calls; 18 members (15 `require.resolve`, `require.cache`, `require.main`, and `require.apply` in the Yarn release); 10 declarations (the 8 `createRequire` bindings and two `{ require } = createEsmUtils(import.meta)`, `tests/integration/env.js:4` and `tests/integration/__tests__/bundle.js:12`); 3 object keys; 3 `typeof require`; 3 property names `x.require` in the Yarn release; and the 2 value uses at `.yarn/releases/yarn-4.18.1.cjs:4`;
  - 394 in format fixtures, which no runtime loads: 379 calls, 4 `require.resolve`, `require.call(null, "DoesNotExist")` (`tests/format/flow/flow-repo/require/require.js:35`, in an uncertain file), 7 declarations (four format tests' `const { require } = createEsmUtils(import.meta)`, a Flow `function require` and two TypeScript `export function require()`), 1 type position, the type alias `type require = number` (`not_builtin_require2.js:3`), and `new require(/* comment */)` (`tests/format/js/call-expression/no-argument/special-cases.js:2`), which has no argument and loads nothing.
- **The JSX automatic runtime:** **no use on this pin.** `transform: {}` compiles nothing, and Node cannot load JSX, so no test loads a `.jsx` or `.tsx` file as a module. Of the 40 such files, 28 are format fixtures, 11 belong to the website build (Vite with `@vitejs/plugin-vue-jsx`, and Docusaurus), and 1 is a CLI fixture. The tsconfig sets no `jsx`. `git grep -n -E "@jsx(ImportSource|Runtime)?\b" ed0887e` finds two classic pragmas in Flow fixtures, `@jsx React.DOM` (`tests/format/flow/flow-repo/more_react/App.react.js:4`) and `@jsx JSX` (`tests/format/flow/flow-repo/multiflow/jsx.js:2`), and the two snapshot files that quote them; no `@jsxImportSource`.

**Files TypeScript cannot parse: 622, which the check does not compare.**
- **What they are:** files the check picks, that are not uncertain, and that TypeScript's parser reads with errors. 619 are format fixtures, each in a directory with a `format.test.js`: `tests/format/flow` 399 (276 of them in `flow-repo`), `tests/format/js` 188, `tests/format/typescript` 30 and `tests/format/jsx` 2. The other 3 are CLI fixtures: `tests/integration/cli/syntax-errors/invalid-1.js`, `invalid-2.js` and `tests/integration/cli/write/invalid.js`. By extension: 592 `.js`, 28 `.ts`, 2 `.tsx`.
- **Why TypeScript cannot parse them:** Flow syntax in `.js` files (`'…' expected` is the first error in 290 of the `tests/format/flow` fixtures), proposals that TypeScript has no syntax for (`tests/format/js/structs` 46, `discard-binding` 15, `babel-plugins` 14, and the pipeline operator, `do` expressions, function bind and module blocks), deliberately invalid input (`_errors_` directories, 50 files), cursor and range markers (`js/cursor` 15, `typescript/cursor` 10, `typescript/range` 7), sloppy-mode octal literals and escapes, and the CLI fixtures' `foo (+-) bar` and `this is invalid!`.
- **Whether a test loads one at run time:** no.
  - The format tests read their fixtures as text (`tests/config/format-test/get-fixtures.js:25` and `:39`) and hand them to Prettier. The integration tests hand the three CLI fixtures to the CLI, which reports a syntax error for each (`tests/integration/__tests__/__snapshots__/line-after-filepath-with-errors.js.snap`).
  - No module imports any of them. Besides the six scripts that name the root, the only edges into them are directory URLs and fixture-to-fixture imports: `scripts/update-babel-plugin-tests.js:11` (14 files in `tests/format/js/babel-plugins`), `tests/format/js/bom/format.test.js:2` (`eol/cursor-1.js`, which it reads as text), the `tests/integration` URLs of `run-cli.js`, `cli-worker.js` and `path-serializer.js` (the 3 CLI fixtures), and imports between `flow-repo` fixtures, which land on 9 of them.
- **How Trommel reads them:** all 622 are lexed, by extension (`isLexed`), each in the dialect of its extension, and the lexer reports no diagnostic in any of them; one would make the file uncertain and drop it from this count. 37 have lexer records, 67 in all, 56 of them runtime, in 33 files, all under `tests/format/flow/flow-repo`. In 29 of the 33, TypeScript's error-tolerant tree gives the same runtime sites. In the other 4 (`import_typeof/import_typeof.js` and three files of `type_only_vars/`), Flow's `import typeof A from "./A.js"` is a type import that the lexer reads as a value import and TypeScript misreads as a bare `import`. So the lexer has an edge more, never one fewer, and since no runtime loads these files, their imports cannot change what a test loads.

## Precision costs for M4

Largest first: ordered by the tests a cost makes run on every plan, then by the tests one edit reruns. Items 1 to 3 each make all 1,610 tests run on every plan, and each would alone; item 1 also reruns all of them on an edit to any file.

1. **Every test reaches every file: all 1,610 tests on every plan, and all 1,610 on an edit to any of the 9,806 files.**
   - Jest runs both setup files before every test file, so every test depends on `tests/integration/integration-test-setup.js`, which imports `tests/integration/run-cli.js`. Its line 22, `new URL("./", import.meta.url)`, names `tests/integration/`, so it depends on all 478 files below it (DECISIONS 26, sample 75).
   - One of them, `tests/integration/__tests__/node-version-check.js`, imports `scripts/utilities/index.js`, whose line 35, `new URL("../../", import.meta.url)`, names the repository root (sample 21). So each test reaches all 9,806 files and all 515 uncertain files, `yarn.lock` and the four nested lockfiles among them.
   - Neither URL is read as a directory of modules: `run-cli.js` resolves each CLI run's working directory against it (line 142), and `scripts/utilities/index.js` derives five paths from the root (`DIST_DIR`, `WEBSITE_DIR`, `SOURCE_DIR`, `TEMPORARY_DIRECTORY`, `PACKAGES_DIRECTORY`). `node-version-check.js` uses only its constant `PRODUCTION_MINIMAL_NODE_JS_VERSION`.
   - Two tests also reach every file by their own imports: `node-version-check.js`, and `tests/unit/syntax-transform.js` through `scripts/build/transform/index.js`, which imports `scripts/utilities/index.js`.
   - The other five scripts that name the root (`scripts/check-deps.js:6`, `generate-builtin-plugins.js:10`, `generate-changelog.js:61`, `generate-flow-estree-type-definition.js:10`, `release/steps/install-dependencies.js:4`) are reached only through this one.
   - A dependency on a directory's listing, where the code only builds paths from it, would remove this cost.
2. **The harness loads Prettier from an environment path: all 1,610 tests on every plan.**
   - Every test reaches `tests/config/get-prettier.js` and `tests/config/format-test/run-prettier.js` through `format-test-setup.js`. `get-prettier.js` imports Prettier from a path built from `process.env.PRETTIER_DIR` (line 28), from `PRETTIER_INSTALLED_DIR` (17) or from a URL held in a variable (11), and `run-prettier.js` reads `dist/` (line 91) and imports the built plugins by computed URL (98). It also reaches `tests/config/browser-prettier/server.js` (line 6 names `dist/`).
   - In the plain run, `jest.config.js` sets `PRETTIER_DIR` to the repository root (lines 16-18 and 34), so the tests load the root `index.js`, which is `export * from "./src/index.js"`. That is decided in Jest's process from the environment, beyond what a static reading of the importer sees; M2's records see the file loaded.
3. **`website/vite.config.mjs`, a default global input: all 1,610 tests on every plan.**
   - It matches `**/{vite,vitest}.config.*` and configures the playground's Vite build, which no Jest run reads. Its four packages come from `website/yarn.lock`, so it is uncertain, and so is `website/scripts/collect-dependencies.mjs`, which it imports. That is spec §5's first-look cause.
   - The default global inputs also make every test rerun on an edit to `package.json` (a version bump, HANDOFF §11), to `jest.config.js` and the 5 files it reaches, or to the playground config.
   - A golden config cannot narrow these: `rulesOf` (`packages/cli/src/config.ts`) adds the defaults to the config's own.
4. **Uncertain files that the tests reach by their own imports: 47 tests on every plan.**
   - 36 reach `tests/config/get-prettier.js` (item 2): 35 through `tests/config/prettier-entry.js`, the two of item 1 among them, and `tests/format/js/cursor/format.test.js` directly.
   - 7 reach Prettier's own loaders (`src/config/prettier-config/loaders.js`, `src/utilities/import-from-file.js`, `src/utilities/require-from-file.js`, and for 5 of them `src/main/plugins/load-plugin.js`), which load plugins and config files by path.
   - 5 reach `tests/integration/env.js`, which reads `PRETTIER_DIR`. The dts test reaches `tests/dts/unit/cases/parsers.ts` through its `cases` URL, though it skips that case outside production (`run.js:17`). 12 tests are uncertain themselves (10 integration tests, `tests/unit/syntax-transform.js` and `embed-async-printer/format.test.js`). `tests/format/js/bom/format.test.js` reaches three uncertain fixtures through `../eol/`.
   - Most of these are right: the file loaded depends on input at run time.
5. **Package nodes that no test reaches: all 1,610 tests on a bump of any of 196.**
   - 196 of the 1,388 package nodes are reached by no test, among them `jest-light-runner`, `jest-snapshot-serializer-ansi` and `jest-watch-typeahead`, which `jest.config.js` names by string, and lint and build tools such as `cspell`, `knip` and `c8`. A bump of one is an unreached package, which escalates the root (DECISIONS 29; HANDOFF §10 item 18), and prettier has no workspaces.
   - Today item 1 already makes `yarn.lock` a file that every test reaches.
6. **Format fixtures are lexed: 0 tests beyond items 1 and 4.**
   - 448 of the 515 uncertain files are format fixtures, which no runtime loads. They matter only through item 1's URLs and `tests/format/js/bom/format.test.js`'s `../eol/`.
   - Without item 1 they would reach no test, and an edit to one would escalate the root as an unmapped input (DECISIONS 29), which here means every test.
7. **Flow type imports read as runtime imports: 0 tests.** `import typeof … from` (6 fixture files: `git grep -l "import typeof" ed0887e -- 'tests/format/**/*.js'`) and `declare export * from` (sample 31) give value edges between fixtures.
8. **Package `__mocks__` probes: 0 tests today.**
   - Every bare import of a package depends on the root `__mocks__` listing and on its own package directory's. prettier has no `__mocks__` directory (`git ls-tree -r --name-only ed0887e | grep -c __mocks__` gives 0).
   - A `__mocks__` directory added at the root would rerun every importer of a package.
9. **The coarse `createRequire` rule (DECISIONS 41): 0 files on prettier** (Known-gap patterns).

## Findings

### 1. `prettier/package.json` from the release script resolves to the repository's own `package.json` (Task 10's class D; M6, probe 6)

- **What:** `scripts/release/run.js:9`, `await import("prettier/package.json", { with: { type: "json" } })`, reads `previousVersion`; lines 15 to 17 read the root's own `package.json` for `previousVersionOnDefaultBranch`.
  - **Node:** the importer's package scope is `scripts/release/package.json`, which has no `name`, so Node does no self-reference. Its `node_modules` walk passes `scripts/release/node_modules`, where `scripts/release/yarn.lock` installs no `prettier`, and reaches the root's `node_modules/prettier`. The root `yarn.lock` installs that as `prettier@npm:3.10.1` (line 8126), from the devDependency `"prettier": "3.10.1"` (`nodeLinker: node-modules`).
  - **Trommel** claims the root's name as a workspace at the root for every importer (`packages/core/src/resolve/resolver.ts:718-720`). It resolves the import to the repository's `package.json`, and the map has no `p:` edge for `prettier@npm:3.10.1` (`p:npm:node_modules/prettier` is one of the 196 package nodes no test reaches).
- **Where:** this one site. The check reports it (check 4, no package edge), and `accepted.json` holds it as `open`. No test loads `run.js`: every test reaches it only through item 1's root URL, which also reaches `yarn.lock`. So it can skip no test today.
- **Why unsafe:** a wrong target, and a missing edge to the lockfile entry that the import goes through (spec §2). A bump of the installed `prettier` would not reach the importer.
- **The planned fix:** §8.1, "A workspace package shadowed by a nearer installed copy" (M6, probe 6), which adds the installed copy's `p:` edge. As the entry's reason says, the fix must also cover Trommel's unconditional root claim (`resolver.ts:718-720`) for an importer outside the root's package scope, where Node does no self-reference and no workspace link exists.
- **Status:** `fixed in 0ac8ac4` (DECISIONS 46, corrected 2026-12-07). Trommel still claims the root's files for this importer, a superset, and the import now also has an edge to `p:npm:node_modules/prettier`, the root's lookup, whose hash is the id `prettier@npm:3.10.1`. A bump of the installed copy reaches `run.js`. The check finds no disagreement, and the `open` entry is removed from `accepted.json`.

### 2. A nested Yarn project's lockfile is not read (new in this review)

- **What:** four directories are Yarn projects of their own, with their own `yarn.lock` (Config). Trommel reads only the root lockfile (HANDOFF §11), so a bare import in a nested project resolves against the root's `yarn.lock`.
  - A name the root does not know is uncertain: `enquirer` in `scripts/release` and `webpack` in `scripts/tools/bundle-test`, and the website's packages (Uncertain causes).
  - A name the root also installs takes the root's entry. In `scripts/release`, 24 imports in 14 files link the root's `node-style-text` (9), `verkit` (7), `outdent` (4), `nano-spawn` (3) and `fast-glob` (1), such as `scripts/release/utilities.js:5` to `:7`. 20 of them are in the 11 files that are not uncertain; the other 4 are in `steps/choose-version.js`, `steps/post-publish-steps.js` and `steps/publish-to-npm.js`, which are uncertain for other reasons. The count covers all 24 lexed files of `scripts/release`, `tests/` included, and every import kind: the lexer's records and the check's own site scan (`importSites`), each resolved with the resolver and located in the root lockfile, list the same 24 imports, all static. `git grep -n -E 'from "(verkit|fast-glob|node-style-text|outdent|nano-spawn)"' ed0887e -- scripts/release` finds the same 24 lines.
  - When that project is installed, Node loads `scripts/release/node_modules/<name>`, the entry of `scripts/release/yarn.lock`, and the map has no edge to it.
  - `scripts/tools/eslint-plugin-prettier-internal-rules` declares no dependencies, and its lockfile installs nothing, so its 3 imports find the root's copies, as Trommel has them. The website's one such import, `yaml` at `website/docusaurus.config.js:6`, is in an uncertain file.
- **Where it bites:** nowhere on this pin.
  - The Jest runs install only the root. `dev-test.yml` has no `defaults` and no `working-directory`: it runs `yarn --immutable` (line 61), then `yarn test` (line 65) or `yarn c8 yarn test` (line 69), at the root, where Node finds the root's copies, as Trommel links them.
  - Two other jobs install `scripts/release`, and neither runs Jest. `release-script-test.yml` sets `working-directory: scripts/release` for every step (lines 3 to 5) and runs `yarn --immutable` (line 44) and `yarn test` (line 47), which is `node --test`. `lint.yml` runs `yarn` there (lines 84 to 88) and no test.
  - In the map, every test in the golden set reaches the 27 `scripts/release` files, but only through the root URLs of Precision costs, item 1. By their own imports, only `tests/integration/__tests__/node-version-check.js` and `tests/unit/syntax-transform.js` reach one, both through `scripts/utilities/index.js:35`. With the file edges of the six scripts that name the root removed, no test reaches one, and no file outside `scripts/release` imports one.
  - Today both lockfiles pin the same five versions.
- **Why unsafe:** a missing edge to the lockfile entry that an import goes through (spec §2). A bump of `verkit` in `scripts/release/yarn.lock` alone changes no `p:` node, only that file. A test that loaded `scripts/release/steps/bump-prettier.js` in an installed checkout would rerun only if it also reached that file, or, when no test reaches it, through DECISIONS 29's escalation of the root. When another test reaches the file and this one does not, this one skips. No oracle sees it: the check installs no package (spec §7.2), so there is no `accepted.json` entry.
- **The planned fix:** a new item of M1's fix list, "nested project lockfiles": a coarse and sound fix, designed in its own pull request. For example, a file inside a directory that holds its own lockfile resolves its bare specifiers through that lockfile, or its bare imports become uncertain. A later task adds the item to HANDOFF §8.
- **Status:** fixed on 2026-12-10 (DECISIONS 47): each bare import below a nested project is uncertain, and its file depends on that lockfile.

### 3. `require` as a value in Yarn's release file

- **What:** `.yarn/releases/yarn-4.18.1.cjs:4` binds `Ae` to `require` through esbuild's shim, `var Ae=(t=>typeof require<"u"?require:…)(function(t){if(typeof require<"u")return require.apply(this,arguments);…})`. The bundle then loads its modules as `Ae("…")`: 353 calls, 351 of them Node builtins, plus `Ae("supports-color")` inside a `try` (line 417) and `Ae(e[r])`, a computed name (line 143). Two more forms hide `require`: `jS=eval("require")` (line 142), called once with a path, and React's scheduler, which loads `timers` as ``var b=("require"+Math.random()).slice(0,7);LI=(uP&&uP[b]).call(uP,"timers")`` (line 294). The lexer gives the file no record and no uncertainty, and the check's TypeScript scan finds no site either.
- **Where it bites:** nowhere on this pin. Yarn runs the file as the package manager (`yarnPath`), and nothing imports it. Every test reaches it only through item 1's root URL. Of what it loads, only `supports-color` and the two computed loads are not builtins, which get no edge anyway.
- **Why unsafe in general:** runtime loads that the lexer misses without marking the file uncertain (spec §2). The oracle does not track them either, so the check reports nothing, and there is no `accepted.json` entry.
- **The planned fix:** HANDOFF §8, the M1 lexer fix for `require` used as a value. For this file it must make the file uncertain on the bare `require` used as a value at line 4. `eval("require")` at line 142 and the computed `"require"` at line 294 are beyond any lexer; they are covered only because the same file has that bare value use. Making the file uncertain forces no test beyond item 1.
- **Status:** `open`. toss/es-toolkit's review records the same pattern in Yarn 4.12.0's release file.

### 4. `.vue` and stylesheet imports are not followed (M6, probe 3)

- **What:** Trommel lexes no `.vue` or stylesheet file, so an imported one is a plain target, and its own imports are neither followed nor flagged (HANDOFF §11).
  - `patterns.unlexedImports` counts 6 imports (Known-gap patterns). Three name an existing file: `website/playground/header.vue` and the two `index.module.css` files under `website/src/pages`. `./SomeCSSFile.css` has no target, and `react-tweet/theme.css` names a package that `website/yarn.lock` installs.
  - The tree has 100 `.vue` files and 334 stylesheets. 96 and 324 of them are format fixtures, which the format tests read as text. The other 4 `.vue` files are the playground's components, and the other 10 stylesheets are 6 CLI fixtures and 4 website files.
- **Where:** in the website and one Flow fixture. All five importers are uncertain already, and no Jest run compiles a `.vue` file or a stylesheet.
- **Why unsafe in general:** a file kind that can import, whose imports are never followed and never flagged. A runner that compiles such files loads files that the graph does not link.
- **The planned fix:** §8.1, "File kinds that can import but are not lexed" (M6, probe 3), which names `.vue` and stylesheets. The review recommends making the importer uncertain. Here that adds no uncertain file and forces no test.
- **Now:** `header.vue` has an uncertain node of its own, which `website/playground/index.jsx` reaches; the two `index.module.css` files are scanned and load nothing; `./SomeCSSFile.css` is uncertain already, and `react-tweet/theme.css` stays a package edge (DECISIONS 48). Every test reaches the new node through the root URLs of Precision costs, item 1, and two (`node-version-check.js` and `syntax-transform.js`) by their own imports, but every test ran already, so no test is forced.
- **Status:** `fixed in d6e55d8 and e152c77` (DECISIONS 48).

### 5. `createRequire` not bound to `require` (M6, probe 7)

- **What:** 22 calls through a `createRequire` result in 9 files (Known-gap patterns), such as `tests/config/install-browser.js:4`, `createRequire(import.meta.url)("make-synchronized")`, which `jest.config.js` imports. Before DECISIONS 41 none gave a record.
- **Now:** each is a record. The calls whose base is the file's own URL and whose argument is a literal resolve as `require` does, and the others are non-literal, so their files are uncertain. The check compares the sites of the two files that are not uncertain, `scripts/build/builders/javascript-module.js` and `tests/config/install-browser.js`, and finds no disagreement.
- **Status:** `fixed in fa858af and 90488ea` (DECISIONS 41).

### 6. `new URL(<identifier>, import.meta.url)` gave no record (Task 10's class C)

- **What:** `eslint.config.js:16`, `const toPath = (file) => url.fileURLToPath(new URL(file, import.meta.url))`, whose callers pass ESLint globs, and `website/scripts/update-stable-docs.mjs:49`, `return new URL(path, import.meta.url)`, whose callers pass paths that `fs` reads and writes. The lexer recorded `new URL(` only when the first argument began with a string or a template; any other expression gave no record and no uncertainty. The check reported both (check 1, a non-literal site with no record). Three more such sites were in files uncertain for other reasons: `scripts/tools/eslint-plugin-prettier-internal-rules/index.js:23`, `tests/config/browser-prettier/server.js:13` and `website/docusaurus.config.js:20`.
- **The fix:** a module-relative URL with a computed path is a non-literal record (DECISIONS 42), so both files are uncertain, and the check no longer compares them. prettier's uncertain files rose from 512 to 514, and its tests that reach one stayed at 1,610. The engine stays `trommel-static-4`.
- **Status:** `fixed in 11d7d01 and 49cf54e`.

### 7. A call with no argument counted as an import site (Task 10's class B, an oracle bug)

- **What:** `tests/format/js/call-expression/no-argument/special-cases.js:1`, `require(/* comment */)`, a format fixture. The oracle counted it as a non-literal site, and the lexer, rightly, as no load (DECISIONS 14): `require()` throws `ERR_INVALID_ARG_TYPE`. No map changed.
- **The fix:** a call with no argument is no site for the oracle; a spread still counts as an argument.
- **Status:** `fixed in f7da2e2`.

### 8. Tests that read fixtures, run the CLI or run TypeScript at run time

- **What and where:**
  - **The 1,510 format tests** call the global `runFormatTest(import.meta, …)` from the setup file. It reads every file in the test's own directory through `fs` (`tests/config/format-test/get-fixtures.js:25` and `:39`), formats each with the Prettier that `get-prettier.js` loaded, and compares the output with `__snapshots__/format.test.js.snap` through Jest's snapshot state. In the map a format test has no edge to its fixtures or its snapshot by its own imports; `tests/format/js/bom/format.test.js`, which names `../eol/` with a URL, is the exception.
  - **54 of the 76 integration tests** call `runCli`, which forks `tests/integration/cli-worker.js` (`run-cli.js:19`) in a directory under `tests/integration/`. The worker loads Prettier's CLI and API by paths built from `PRETTIER_DIR` (`tests/integration/env.js:8-22`; `cli-worker.js:25`, `:30` and `:106`, non-literal, so the worker is uncertain). The CLI then reads the fixture directories, their config files (`prettier.config.*`, `.prettierrc`, `package.json`, `.editorconfig`) and plugins from committed `node_modules` directories by path, none of which is an import kind the engine models.
  - **`tests/dts/unit/run.js`** runs `ts.createProgram` over `tests/dts/unit/cases` (the URL at line 11, which the map records). TypeScript then reads the declaration files that the cases' imports name: `src/index.d.ts`, `src/document/public.d.ts` and `src/standalone.d.ts` for `../../../../src/index.js` and the like. The map links the cases to the `.js` files only.
- **Why not blocking M1:** a file read through `fs`, a spawned process or a tool at run time is none of the import kinds the engine models. What static analysis cannot see by design does not block M1 (spec §2): each such skip is an unproven would-skip, and M2's records close it.
- **Hidden today:** every test reaches every file and every uncertain file (Precision costs, items 1 to 3), so all 1,610 run on every plan, and none of these would-skips is live. By their own imports, 1,563 tests reach no uncertain file, and no format test but `bom/format.test.js` reaches a file it reads.
- **Worth knowing:** without items 1 to 3, DECISIONS 29 would catch most of it. A fixture, a snapshot or one of the declaration files under `src/` that no test reaches is an unmapped input, which escalates its owning package, and prettier has no workspaces, so that is the root and every test. Today it is the setup file's route through `run-cli.js:22` (item 1) that makes every test reach every integration fixture.
  - One exception (2026-12-06): the default `inputs.ignore` exempts every `.md` file (`**/*.md`), and an exempt file escalates nothing.
  - 315 `.md` files under `tests/` are inputs of this kind:
    - 282 under `tests/format/markdown/`, the fixtures of its 68 `format.test.js` files;
    - 31 under `tests/format/misc/`;
    - 2 in fixture directories of the CLI tests under `tests/integration/cli/`.
  - Without items 1 to 3, an edit to one would skip the tests that read it. Today the exemption never applies, because every test reaches every file.
- **Status:** not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it
