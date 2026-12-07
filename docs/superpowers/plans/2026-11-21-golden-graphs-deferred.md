# Golden graphs: the deferred minor notes

The 25 review notes of the golden-graphs plan (`2026-11-21-golden-graphs.md`) that its task reviews marked "minor (deferred)". The plan's whole-branch final review, after Task 14, triages them (HANDOFF §8).

- **Where they came from.** The plan's SDD ledger, which is local and git-ignored: `.superpowers/sdd/2026-11-21-golden-graphs/progress.md` in the worktree `.claude/worktrees/golden-graphs-task-11-52cdd5`. They were moved here on 2026-12-07, as Ojas decided on 2026-12-06 (D3 (a) of the triage of the outside review of Task 11). The ledger is unchanged.
- **What is not here.** The ledger has 27 lines marked "minor (deferred)". Two were closed in the plan: line 124 was folded into Task 1's fix round, and line 262 was carried out through Task 11.
- **How to read an item.** Each item gives the ledger line in brackets, the note, and the code it is about. A location is a line on `main` once this file merged, found again with `grep`; where a note names no line, the file or the function. The final review checks each note again before it fixes one.
- **The bar.** Each review that wrote one of these judged it minor: none can skip a test. Most are about precision, the strength of a test, or tidiness.
- **Ticked** means fixed or decided, with the commit, pull request or decision.

## Task 1: the lexer's `createRequire` escape (DECISIONS 41)

All four are in `packages/core/src/lex/ts.ts`, and each costs precision only: a file is uncertain where it could be precise.

- [ ] 1. (125) A declaration named `createRequire`, such as a method in a `vi.mock` factory or `function createRequire`, reads as an escape (`ts.ts:1006-1015`).
- [ ] 2. (126) The chained-call test is repeated as a negated condition, and `boundNameOf` runs twice for one name (`ts.ts:978`, called at `:983` and `:1025`).
- [ ] 3. (127) `!afterDot(i)` on alias calls (`ts.ts:1015`) and the chained-binding exclusion have no test.
- [ ] 4. (132) `const { createRequire } = require('node:module')`, a destructure of `await import('node:module')`, and `export { createRequire } from …` each add a null record, so those files are uncertain where they were precise.
- [ ] 5. (249) Any non-call use of the identifier `createRequire`, such as an object key, a property like `patterns.createRequire` or a variable, reads as an escape. It overlaps item 1.

## Task 2: the pins (`tools/golden/src/pins.ts`)

- [ ] 6. (138)
  - `NAME` accepts `.` and `..` as segments (`pins.ts:18`).
  - `dirName` replaces only the first `/` (`pins.ts:23`), which is safe because `NAME` allows one.
  - One `fail(…)` is returned and the others are not (`pins.ts:75`).
  - The pins test checks only pin 0 in full (`test/pins.test.ts:17`).

## Task 3: the trees (`tools/golden/src/tree.ts`)

- 7. (144), in parts:
  - [x] The caller's `GIT_` variables and the user's git config, such as `i18n.commitEncoding`, reach the git calls. Fixed on 2026-12-07 in `c306124`: `git()` and the program drop every `GIT_` variable, and `commit-tree` pins the encoding. The config files still apply on purpose, because a fetch may need their proxy or TLS settings (`tools/golden/README.md`).
  - [x] `rmSync` without retries for Windows' EBUSY. Fixed in #38 (`8a2f857`): `removeDir` in `src/remove.ts`.
  - [ ] The upload-pack fallback has no test, and its error replaces the first one (`tree.ts:92`).
  - [ ] `ls-tree -z` is decoded as UTF-8, which would corrupt a name that is not UTF-8 (`tree.ts:113`).
  - [ ] `goldenCommit` does not check that `repoDir` holds `pin.tree` (`tree.ts:111`).
  - [ ] `makeRepo`'s default temporary directory is never removed (`test/repo.ts:19`).
  - [ ] `const cwd = repoDir` is an alias with no purpose (`tree.ts:112`).

## Task 4: build and summary

- [ ] 8. (150) `test/build.test.ts:53`'s regex, `/graph|f{40}|unknown|revision/i`, always matches the message's own `trommel graph` prefix, so it does not prove that the CLI's stderr reaches the error. The ledger flags it for the final review.
- [ ] 9. (151)
  - `testsReachingUncertain` runs one forward search per test (`summary.ts:93-99`), O(tests × graph), where one reverse search would be O(graph).
  - The CLI builds the graph twice, once for the JSON and once for the SMAP file (`build.ts:36`, `:39`).
  - The summary's sample test checks only its length (`test/summary.test.ts:101`).
  - `kindOf` and `compare` are written twice (`sample.ts:11-12`, `summary.ts:49` and `:80`), and `summary.ts:80` lacks `sample.ts`'s guard for a key with no colon.

## Task 5: the import sites (`tools/golden/src/oracle/sites.ts`)

- [ ] 10. (161)
  - `import defer` is kept but has no test: a `phaseModifier !== undefined` mutant survives (`sites.ts:203`).
  - The skip of `import type X = require()` has no test (`sites.ts:212`).
  - The header comment overstates. An ambient `.d.ts`, `declare namespace`, `declare global` and `declare const … = require()` still give sites, extras only; `NodeFlags.Ambient` would fix it.
  - The line test uses a call on one line only.
- [ ] 11. (167)
  - `export const importSites =(path` lacks a space (`sites.ts:91`).
  - The pre-pass descends into type nodes and `declare module` bodies, so a name can bind from a type position (extras only).
  - No test shows that a non-literal element key gives no site.
- [ ] 12. (185) An `import.meta.glob` site does not record its options, such as `exhaustive` or `caseSensitive: false` (`sites.ts:147`), so such a glob lands fewer files than Vite.

## Task 6: resolution, the host and globs

- [ ] 13. (179)
  - `{ ...parsed }` drops the non-enumerable `configFile` (`oracle/resolve.ts:83`), which gives extra self-name landings only.
  - The host does not follow git symlinks (`oracle/host.ts`). That is harmless while the six's only symlink is a `CLAUDE.md`, but Important if the corpus gains a symlink to code.
- [ ] 14. (189) A glob lands from each pattern's own literal base (`oracle/resolve.ts:65`), where Vite uses the common base of all positive patterns: extra landings only.
- 15. (191), in parts:
  - [ ] A bare `+` throws (`oracle/glob.ts`), so a SvelteKit-style `import.meta.glob('./routes/**/+page.svelte')` would fail loudly. The narrower rule is a `+` right after `]`, `)` or `}`.
  - [ ] A `pnpm-workspace.yaml` with no `packages:` key gives only the named root (`oracle/workspaces.ts:99-116`).
  - [x] Task 9 reports `WorkspaceError` and `GlobError` as setup errors, exit 2, naming the repository (`run.ts:124`).

## Task 7: the accepted list (`tools/golden/src/accepted.ts`)

- [ ] 16. (206)
  - `detail` is not part of an entry's match (`accepted.ts:85-87`), so one `imports` entry for a specifier absorbs both its `missing` and `type-only` findings, across lines.
  - A non-literal glob record with `patterns: undefined` would be read as literal (noise only).

## Task 8: the known-gap patterns (`tools/golden/src/patterns.ts`)

- [ ] 17. (216) The `p:pnpm:` prefix's length is reused for `p:yarn:`, equal only by chance (`patterns.ts:55-70`). `file:` tarballs count as links, as the spec says.

## Task 9: the run and the program

- [ ] 18. (231)
  - Tree entries that are not files are skipped without a word (`run.ts:153`): a comment or a count, if a later pin has any.
  - The removal of the scratch directory and the path with no `accepted.json` are not asserted.
  - `sortFindings` and `matchedTests` (`run.ts:44`, `:103`) could live in `check.ts`.
- [ ] 19. (235)
  - The catch-all for an unexpected error has no test.
  - The fail-fast order is asserted only indirectly.
  - The malformed-summary test uses one pin.
  - The junction test should unlink its link before `removeDir` (`test/main.test.ts:245`). The controller checked that `tools/golden/src` stays intact on Node 26.4, and Node 22's `rmSync` unlinks junctions.

## Task 10 and the Windows fixes

- [ ] 20. (267) `rootName` re-parses `package.json` (`patterns.ts:87-92`) instead of reusing the oracle's `objectOf` (`oracle/workspaces.ts:21`). The rule for a non-empty string is the same today.
- [ ] 21. (212) The worst case of the retry, about 5 s, could surface as a test's hook timeout instead of the EPERM if a handle is truly stuck, and the `SharedArrayBuffer` is made on every call (`src/remove.ts`, `retryTransient`, since #38).
- [x] 22. (272) `fetchPin` repaired a cache entry that is not a repository with a plain `rmSync`, which could hit the same Windows EPERM. Fixed in #38 (`8a2f857`).

## Task 11: the reviews

- [x] 23. (291) The header line that names the builder and Ojas's sign-off must read the same in all six. It does: "**Who:** the builder wrote this first pass on <date>. Ojas's approval to merge the pull request is the sign-off (spec §10)." `tools/golden/REVIEW-TEMPLATE.md` fixes it for later passes.
- [x] 24. (315) vuejs/core's `REVIEW.md:53`, the `vue` alias row, packs five facts into one table cell. Decided on 2026-12-06 (D5 (a)): the six keep their layouts, and later passes follow the template.
- [x] 25. (336) `causeClass` names three causes oddly: the package `a`, the specifier `not a module name` and the empty specifier. Fixed on 2026-12-07 in `510e8eb`, which moved prettier's and typescript-eslint's summaries.
