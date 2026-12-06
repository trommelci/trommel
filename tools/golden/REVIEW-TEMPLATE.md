# The REVIEW.md template

Every later pass of a golden-graph review follows this layout and these rules (spec §10). The final pass of spec §12 is one such pass. The six first passes were written while the rules were being settled, so their layouts differ in places. They keep them, and only their wrong facts are corrected (Ojas, 2026-12-06).

## Rules

- **Voice.** Plain, short declarative sentences, as in this directory's README and in DECISIONS.md. Repository-relative paths go in backticks. Use numbers, not adjectives.
- **Every fact is checked at the pin.** Read each source with `git -C .trommel/golden/<owner>__<name> show <pin>:<path>`. Rebuild the map through the CLI, and confirm that its SHA-256 equals `summary.json`'s `map.jsonSha256` before using it.
- **A claim of absence names its command.** "None", "no file does X" and "nowhere" each name the command that found nothing, such as a `git grep` or `git ls-tree` at the pin. If the command returns hits, account for every one: README lines, type-only imports, comments. A count of 0 from `summary.json` names its field. In a table cell, write each `|` of a command as `\|`.
- **A count says what it covers.** Write "21 `src/**/*.test.tsx` files that Vitest loads", not "21 files". Give the whole-repository count too where the two differ.
- **Safe or unsafe is spec §2's bar.** An error is unsafe when it could skip a test that should run. What static analysis cannot see by design, such as a file read through `fs`, does not block M1.
- **A correction after the sign-off** is made in place. The header gets a dated "Corrected on" line that says what changed and how it was found. Added text that stands on its own carries its date, such as "(added 2026-12-06)".

## Header

```markdown
# <owner>/<name>: review (<first pass | final pass>)

- **Pin:** commit `<sha>`, tree `<sha>`. The golden commit `<sha>` (tree `<sha>`) adds only `trommel.config.json`.
- **Engine:** `<engine id>`.
- **The map:** <n> files, <n> lexed, <n> tests, <n> nodes, <n> edges (<n> static, <n> declared), <n> uncertain files, <n> tests that reach one.
- **The check:** <n> files, <n> unparsed, <n> sites, <n> resolutions, <n> disagreements. `accepted.json` <is empty | holds …>.
- **Who:** the builder wrote this <first | final> pass on <YYYY-MM-DD>. Ojas's approval to merge the pull request is the sign-off (spec §10).
- **Corrected on <YYYY-MM-DD>:** <what changed, and how it was found>.
- **How:** <how the sources were read, how the map was rebuilt, and what each scratch script computed>.
```

- The date in "Who" is the local date of the commit that first adds the pass.
- Leave out "Corrected on" until there is a correction. Each later date gets a line of its own.

## The eight sections, in this order

1. **`## Config`:**
   - The inclusion rule, the runner, and where each project comes from.
   - A projects table: `| Project | Runner config | root | include | exclude | Tests | Reason |`.
   - The environment, `inputs.global` with the reason for each entry, and what is left out.
2. **`## Runner aliases`:** each alias or module mapper against Trommel's resolution, with its sites and a verdict (same, uncertain or wrong). Then anything else that changes what a test loads: mocks, the JSX runtime, stylesheets.
3. **`## Governing tsconfig`:** which `tsconfig.json` governs which files. Then whether a solution config or an `include` that leaves a file out hides `paths`, `baseUrl`, `rootDirs`, `customConditions` or `moduleSuffixes` that would change a resolution.
4. **`## Sampled edges`:** the summary's 100 edges, in its order.
   - It opens with "**Verdict: <n> right, <n> wrong.**"
   - The table is `| # | From | To | Prov. | Verdict | Reason |`, and each reason cites the line that makes the edge.
5. **`## Uncertain causes`:** one table, then one paragraph per class, each with What, Why and Tests.

   | Class (`summary.json` key) | Reasons | Files | Tests reaching | By own imports | Safe? |
   |---|---|---|---|---|---|

   - **Class:** the key exactly as `summary.json` writes it, in backticks. Explain under the table any key whose form is odd.
   - **Tests reaching:** the tests that reach a file with a reason of the class, in the map as built.
   - **By own imports:** the same count with every edge from `g:inputs.global` left out.
6. **`## Known-gap patterns`:**
   - The five counts of spec §6: `| Pattern | Count | Where it falls |`. Each 0 names its command.
   - Then each gap on M1's fix list that no count shows, such as `require` as a value or the JSX automatic runtime, again with its command.
7. **`## Precision costs for M4`:** numbered, largest first.
   - First by the tests that a cost makes run on every plan.
   - Then by the tests that one edit reruns.
   - Then, on a tie, by how many inputs trigger the cost, counting files and package nodes alike. The list's opening sentence says when this rule decides the order.
   - Each item's bold first line gives its measure, such as "**<cost>: <n> tests on every plan.**" or "**<cost>: all <n> tests on an edit to any of <m> files.**"
8. **`## Findings`:** one `###` per finding, numbered in the order they were found. The title says what the finding is, and its class or origin in brackets, such as "(M6, probe 3)", "(Task 10's class B)" or "(added <YYYY-MM-DD>)".

## A finding

```markdown
### <n>. <What it is, in a few words> (<class or origin>)

- **What:** <the gap, with each file and line>.
- **Where:** <every place on this pin>, and which tests could skip today, or "nowhere on this pin" and why.
- **Why unsafe:** <the clause of spec §2 it meets>. Or, for a would-skip by design, **Why not blocking M1:** <why static analysis cannot see it>.
- **The planned fix:** <the HANDOFF §8 item or spec §8.1 entry, by name>.
- **Status:** <one of the lines below>
```

A would-skip by design also says whether it is **Live today** or **Hidden today**, and by what. It can add a **Worth knowing** line on what DECISIONS 29 would catch without the uncertainty that hides it.

**Status** is one of:
- **`open`:** an unsafe finding whose fix has not landed. Add one sentence:
  - when the check reports it and `accepted.json` holds it: "M1 cannot close while it remains."
  - when a test can skip on this pin today: name those tests.
  - otherwise: "The status follows M1's fix list, not a live risk on this suite."
- **`fixed in <sha>`:** the commit that fixed it.
- **`accepted: <not-runtime | builtin | oracle-error>`:** matching its `accepted.json` entry.
- **A would-skip by design,** verbatim: `not blocking M1 (spec §2): static analysis cannot see it by design; labelled unproven; M2's records close it`.
