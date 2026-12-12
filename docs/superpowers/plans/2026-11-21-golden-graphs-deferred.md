# Golden graphs: the deferred minor notes

The 25 review notes of the golden-graphs plan (`2026-11-21-golden-graphs.md`) that its task reviews marked "minor (deferred)". The plan's whole-branch final review, after Task 14, triages them (HANDOFF §8).

- **Where they came from.** The plan's SDD ledger, which is local and git-ignored: `.superpowers/sdd/2026-11-21-golden-graphs/progress.md` in the worktree `.claude/worktrees/golden-graphs-task-11-52cdd5`. They were moved here on 2026-12-07, as Ojas decided on 2026-12-06 (D3 (a) of the triage of the outside review of Task 11). The ledger is unchanged.
- **What is not here.** The ledger has 27 lines marked "minor (deferred)". Two were closed in the plan: line 124 was folded into Task 1's fix round, and line 262 was carried out through Task 11.
- **How to read an item.** Each item gives the ledger line in brackets, the note, and the code it is about. A location is a line on `main` once this file merged, found again with `grep`; where a note names no line, the file or the function. The final review checks each note again before it fixes one.
- **The bar.** Each review that wrote one of these judged it minor: none can skip a test. Most are about precision, the strength of a test, or tidiness.
- **Ticked** means fixed or decided, with the commit, pull request or decision. An unticked item is deferred to the milestone it names.
- **The triage** (the plan's final review, 2026-12-12). Each note was checked again on `main` at `67eb828`. None can skip a test:
  - Items 1, 2, 4 and 5 make a file uncertain where it could be precise, which only runs more tests. They wait for M4 with the other precision costs, as the coarse `createRequire` rule (DECISIONS 41) does in each review's "Precision costs for M4".
  - The rest are about the golden tooling's own tests, its tidiness, or sites and landings the oracle has in excess. On the six repositories none changes an outcome: `check` exits 0 with every `accepted.json` empty.
  - Fixed: items 3, 8, 10's header comment and 11's spacing in `3a3e7ec`, and item 17 in `638a2a9`. Decided: every other item, each with its reason. Deferred to M4: items 1, 2, 4 and 5.

## Task 1: the lexer's `createRequire` escape (DECISIONS 41)

All four are in `packages/core/src/lex/ts.ts`, and each costs precision only: a file is uncertain where it could be precise.

- [ ] 1. (125) A declaration named `createRequire`, such as a method in a `vi.mock` factory or `function createRequire`, reads as an escape (`ts.ts:1006-1015`).
  - **Deferred to M4.** Still so on `main`: `function createRequire(u) {…}` and a `createRequire() {…}` method in a `vi.mock` factory each give a `require` record with no specifier, so the file is uncertain and its tests run.
- [ ] 2. (126) The chained-call test is repeated as a negated condition, and `boundNameOf` runs twice for one name (`ts.ts:978`, called at `:983` and `:1025`).
  - **Deferred to M4,** with items 1, 4 and 5, which rework the same code. Tidiness only. The test is now `chained` in the alias pass and the `directOpen`/`resOpen` branches of the record pass, and `boundNameOf` runs in both passes and again through `isExportedBinding`.
- [x] 3. (127) `!afterDot(i)` on alias calls (`ts.ts:1015`) and the chained-binding exclusion have no test.
  - **Fixed in `3a3e7ec`.** Two tests in `packages/core/test/lex/lexer.test.ts`: `obj.load('./x')` beside an alias `load` gives no record, and `const pkg = createRequire(import.meta.url)('./package.json')` binds no alias. Before them, all 109 lexer tests passed with either condition dropped; now each mutant fails one test.
- [ ] 4. (132) `const { createRequire } = require('node:module')`, a destructure of `await import('node:module')`, and `export { createRequire } from …` each add a null record, so those files are uncertain where they were precise.
  - **Deferred to M4.** Still so on `main`, for all three forms.
- [ ] 5. (249) Any non-call use of the identifier `createRequire`, such as an object key, a property like `patterns.createRequire` or a variable, reads as an escape. It overlaps item 1.
  - **Deferred to M4.** Still so on `main`: `{ createRequire: 1 }`, `patterns.createRequire += 1` and `let createRequire = 0` each give a null record.

## Task 2: the pins (`tools/golden/src/pins.ts`)

- [x] 6. (138)
  - `NAME` accepts `.` and `..` as segments (`pins.ts:18`).
  - `dirName` replaces only the first `/` (`pins.ts:23`), which is safe because `NAME` allows one.
  - One `fail(…)` is returned and the others are not (`pins.ts:75`).
  - The pins test checks only pin 0 in full (`test/pins.test.ts:17`).
  - **Decided: left as is.** A name of `.` or `..` still gives one directory, such as `owner__..`, since `dirName` joins the two segments; and the URL must be `https://github.com/<name>.git`. The character class must keep `.`, which GitHub names may start with (`.github`). The `return` before `fail` only narrows the type. The other five pins are checked in full by `fetch`, which refuses a commit whose tree is not the pin's.

## Task 3: the trees (`tools/golden/src/tree.ts`)

- 7. (144), in parts:
  - [x] The caller's `GIT_` variables and the user's git config, such as `i18n.commitEncoding`, reach the git calls. Fixed on 2026-12-07 in `c306124`: `git()` and the program drop every `GIT_` variable, and `commit-tree` pins the encoding. The config files still apply on purpose, because a fetch may need their proxy or TLS settings (`tools/golden/README.md`).
  - [x] `rmSync` without retries for Windows' EBUSY. Fixed in #38 (`8a2f857`): `removeDir` in `src/remove.ts`.
  - [x] The upload-pack fallback has no test, and its error replaces the first one (`tree.ts:92`). **Decided: left as is.** The fallback runs only with `--from`, and either way a failed fetch stops the run with a `TreeError` that names the pin. Testing it needs a clone that refuses a want by commit id.
  - [x] `ls-tree -z` is decoded as UTF-8, which would corrupt a name that is not UTF-8 (`tree.ts:113`). **Decided: left as is.** No name in the six trees fails a strict UTF-8 decode (prettier's three non-ASCII paths are valid UTF-8). A corrupt name would change the golden commit, which the committed summary names, so `check` would fail.
  - [x] `goldenCommit` does not check that `repoDir` holds `pin.tree` (`tree.ts:111`). **Decided: left as is.** Its only caller, `analyze` in `run.ts`, gets `repoDir` from `check`, which takes a clone from the cache only once `verifyPin` has found the pinned tree in it (`main.ts:118`). A missing tree makes `ls-tree` fail.
  - [x] `makeRepo`'s default temporary directory is never removed (`test/repo.ts:19`). **Decided: left as is.** The one call that takes the default, `test/build.test.ts:51`, pushes the directory onto `made`, and `afterEach` removes it.
  - [x] `const cwd = repoDir` is an alias with no purpose (`tree.ts:112`). **Decided: kept.** It lets the four git calls pass `{ cwd }`.

## Task 4: build and summary

- [x] 8. (150) `test/build.test.ts:53`'s regex, `/graph|f{40}|unknown|revision/i`, always matches the message's own `trommel graph` prefix, so it does not prove that the CLI's stderr reaches the error. The ledger flags it for the final review.
  - **Fixed in `3a3e7ec`.** The test now requires `exited with 1: trommel: `. The message's own prefix is `trommel graph --rev …`, so only the CLI's stderr (`trommel: git rev-parse … exited with 128: …`) supplies it. Dropping `stderr` from the message in `src/build.ts` fails the test.
- [x] 9. (151)
  - `testsReachingUncertain` runs one forward search per test (`summary.ts:93-99`), O(tests × graph), where one reverse search would be O(graph).
  - The CLI builds the graph twice, once for the JSON and once for the SMAP file (`build.ts:36`, `:39`).
  - The summary's sample test checks only its length (`test/summary.test.ts:101`).
  - `kindOf` and `compare` are written twice (`sample.ts:11-12`, `summary.ts:49` and `:80`), and `summary.ts:80` lacks `sample.ts`'s guard for a key with no colon.
  - **Decided: left as is.** The searches take at most 262 ms, for prettier's 1,610 tests over 14,895 nodes. The two CLI runs are on purpose: `build.ts`'s header says both outputs are what the shipped engine writes. `test/sample.test.ts` tests the sample's rules (the same map gives the same sample in any edge order, capped, sorted, and covering every stratum), and `check` compares each repository's sample with its committed summary. Every map key has a kind prefix, so the guard is never needed.

## Task 5: the import sites (`tools/golden/src/oracle/sites.ts`)

- [x] 10. (161)
  - `import defer` is kept but has no test: a `phaseModifier !== undefined` mutant survives (`sites.ts:203`).
  - The skip of `import type X = require()` has no test (`sites.ts:212`).
  - The header comment overstates. An ambient `.d.ts`, `declare namespace`, `declare global` and `declare const … = require()` still give sites, extras only; `NodeFlags.Ambient` would fix it.
  - The line test uses a call on one line only.
  - **Header fixed in `3a3e7ec`:** it now says that ambient code gives extra sites. `check` picks no `.d.ts` file. **The rest decided: left as is.** Extra sites only make the oracle stricter, and on the six every site agrees.
- [x] 11. (167)
  - `export const importSites =(path` lacks a space (`sites.ts:91`).
  - The pre-pass descends into type nodes and `declare module` bodies, so a name can bind from a type position (extras only).
  - No test shows that a non-literal element key gives no site.
  - **The space fixed in `3a3e7ec`. The rest decided: left as is,** for item 10's reason.
- [x] 12. (185) An `import.meta.glob` site does not record its options, such as `exhaustive` or `caseSensitive: false` (`sites.ts:147`), so such a glob lands fewer files than Vite.
  - **Decided: left as is.** None of the six pins has an `import.meta.glob` (`git grep -n import.meta.glob <commit>` finds nothing in each). The engine reads `caseSensitive` (DECISIONS 51). A pin that adds globs needs the options in the oracle first.

## Task 6: resolution, the host and globs

- [x] 13. (179)
  - `{ ...parsed }` drops the non-enumerable `configFile` (`oracle/resolve.ts:83`), which gives extra self-name landings only.
  - The host does not follow git symlinks (`oracle/host.ts`). That is harmless while the six's only symlink is a `CLAUDE.md`, but Important if the corpus gains a symlink to code.
  - **Decided: left as is.** The six trees still hold one symlink, es-toolkit's `CLAUDE.md`, and no submodule (`git ls-tree -r -z <tree>`, mode `120000` or `160000`). A pin that adds a symlink to code needs the host to follow it first.
- [x] 14. (189) A glob lands from each pattern's own literal base (`oracle/resolve.ts:65`), where Vite uses the common base of all positive patterns: extra landings only.
  - **Decided: left as is.** Extra landings only, and no glob in the six (item 12).
- 15. (191), in parts:
  - [x] A bare `+` throws (`oracle/glob.ts`), so a SvelteKit-style `import.meta.glob('./routes/**/+page.svelte')` would fail loudly. The narrower rule is a `+` right after `]`, `)` or `}`. **Decided: left as is.** It still throws `unsupported glob syntax … + outside a class`, which stops the run; no glob in the six (item 12).
  - [x] A `pnpm-workspace.yaml` with no `packages:` key gives only the named root (`oracle/workspaces.ts:99-116`). **Decided: correct.** pnpm's documentation of `pnpm-workspace.yaml` says that if the `packages` field is omitted, only the root package is in the workspace. The engine reads it the same way (`parsePnpmWorkspace`).
  - [x] Task 9 reports `WorkspaceError` and `GlobError` as setup errors, exit 2, naming the repository (`run.ts:124`).

## Task 7: the accepted list (`tools/golden/src/accepted.ts`)

- [x] 16. (206)
  - `detail` is not part of an entry's match (`accepted.ts:85-87`), so one `imports` entry for a specifier absorbs both its `missing` and `type-only` findings, across lines.
  - A non-literal glob record with `patterns: undefined` would be read as literal (noise only).
  - **Decided: left as is.** All six `accepted.json` are `[]`, so no entry absorbs anything. The first entry that someone adds should be written with this in mind.

## Task 8: the known-gap patterns (`tools/golden/src/patterns.ts`)

- [x] 17. (216) The `p:pnpm:` prefix's length is reused for `p:yarn:`, equal only by chance (`patterns.ts:55-70`). `file:` tarballs count as links, as the spec says.
  - **Fixed in `638a2a9`** ("read installed workspace copies by lockfile kind"): `installedNames` picks one prefix constant by the lockfile's kind and slices by its own length. Tarballs still count, as the spec says.

## Task 9: the run and the program

- [x] 18. (231)
  - Tree entries that are not files are skipped without a word (`run.ts:153`): a comment or a count, if a later pin has any.
  - The removal of the scratch directory and the path with no `accepted.json` are not asserted.
  - `sortFindings` and `matchedTests` (`run.ts:44`, `:103`) could live in `check.ts`.
  - **Decided: left as is.** No picked file in the six is a symlink or a submodule (item 13). The rest is test strength and tidiness.
- [x] 19. (235)
  - The catch-all for an unexpected error has no test.
  - The fail-fast order is asserted only indirectly.
  - The malformed-summary test uses one pin.
  - The junction test should unlink its link before `removeDir` (`test/main.test.ts:245`). The controller checked that `tools/golden/src` stays intact on Node 26.4, and Node 22's `rmSync` unlinks junctions.
  - **Decided: left as is.** Test strength only. The junction test runs in CI's Windows job on Node 22 (`npm test` includes `tools/*/test`), and the controller checked Node 26.4.

## Task 10 and the Windows fixes

- [x] 20. (267) `rootName` re-parses `package.json` (`patterns.ts:87-92`) instead of reusing the oracle's `objectOf` (`oracle/workspaces.ts:21`). The rule for a non-empty string is the same today.
  - **Decided: left as is.** The rule is still the same.
- [x] 21. (212) The worst case of the retry, about 5 s, could surface as a test's hook timeout instead of the EPERM if a handle is truly stuck, and the `SharedArrayBuffer` is made on every call (`src/remove.ts`, `retryTransient`, since #38).
  - **Decided: left as is.** 50 attempts 100 ms apart, under Vitest's 20 s `testTimeout`. A fresh 4-byte buffer per call costs nothing that matters.
- [x] 22. (272) `fetchPin` repaired a cache entry that is not a repository with a plain `rmSync`, which could hit the same Windows EPERM. Fixed in #38 (`8a2f857`).

## Task 11: the reviews

- [x] 23. (291) The header line that names the builder and Ojas's sign-off must read the same in all six. It does: "**Who:** the builder wrote this first pass on <date>. Ojas's approval to merge the pull request is the sign-off (spec §10)." `tools/golden/REVIEW-TEMPLATE.md` fixes it for later passes.
- [x] 24. (315) vuejs/core's `REVIEW.md:53`, the `vue` alias row, packs five facts into one table cell. Decided on 2026-12-06 (D5 (a)): the six keep their layouts, and later passes follow the template.
- [x] 25. (336) `causeClass` names three causes oddly: the package `a`, the specifier `not a module name` and the empty specifier. Fixed on 2026-12-07 in `510e8eb`, which moved prettier's and typescript-eslint's summaries.
