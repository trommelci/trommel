# Corpus selection

The corpus serves two purposes, with two repository sets.

1. **Collector set.** An archive of GitHub CI history: workflow runs with every attempt, jobs, check runs, artifact listings and mirrored test reports. GitHub deletes this history after 90 days, so collection started first, before the rest of M1. Reruns of the same commit are the flake ground truth for T3, and job timings feed duration estimates.
2. **Replay set.** At least 8 repositories (at least 5 for the K1 kill gate). Each is re-executed at 200 or more historical commits in pinned containers ([TARGETS.md](TARGETS.md), [architecture.md](../docs/architecture.md) §7.3). The replay set is a subset of the collector set, so the CI history of every replay repository is archived too.

## Replay-set criteria

**Hard criteria.** A repository failing any of them is excluded.

| # | Criterion | How it is checked |
|---|---|---|
| R1 | TypeScript or JavaScript tests run by **Vitest or Jest** | The root `package.json` or a workspace manifest |
| R2 | The full suite runs **offline in under 10 minutes**: no network, no external services or databases, no GPU or display. A browser part counts only if it can be cleanly excluded | Timed run in the pinned container (pending, see below) |
| R3 | **At least 200 commits in the last 12 months** on the default branch | GitHub commits API with `since` |
| R4 | **Permissive license**: MIT, Apache-2.0, BSD-2/3-Clause or ISC | The GitHub license field, plus a manual read of the LICENSE file when the field is NOASSERTION or empty |
| R5 | A committed lockfile, so installs are reproducible | Root listing |

**Soft criteria** for balance across the set:
- a mix of Vitest and Jest;
- a mix of monorepos and single packages;
- a mix of lockfile kinds (npm, pnpm, yarn);
- at least one barrel-heavy codebase, for the §3.11 lever;
- repositories under 2 GB.

## First-pass vetting (2026-11-11)

These columns come from the GitHub API on 2026-11-11.
- "Commits" counts the last 12 months on the default branch.
- "Runner" comes from the root `package.json` only.
- "Runs, 2 days" counts all workflow runs created on 2026-11-09 and 2026-11-10. "Reruns" counts the runs among them with `run_attempt > 1`.
- R2 (offline under 10 minutes) is **not checked yet** for any repository. hono, vuejs/core and excalidraw have since run in WSL for M2 ([README.md](README.md), DECISIONS 68 and 69), but not in the pinned container, so R2 stays open.

| Repository | License | Commits | Lockfile | Runner | Runs, 2 days | Reruns | First-pass status |
|---|---|---|---|---|---|---|---|
| vuejs/core | MIT | 447 | pnpm | Vitest | 342 | 1 | candidate |
| colinhacks/zod | MIT | 590 | pnpm | Vitest | 17 | 0 | candidate |
| honojs/hono | MIT | 483 | pnpm | Vitest | 2 | 0 | candidate |
| vitejs/vite | MIT | 1239 | pnpm | Vitest | 769 | 3 | candidate (unit suite only; the playground needs browsers) |
| TanStack/query | MIT | 1860 | pnpm | Vitest | 41 | 0 | candidate |
| trpc/trpc | MIT | 494 | pnpm | Vitest | 779 | 0 | candidate |
| toss/es-toolkit | MIT | 523 | yarn | Vitest | 14 | 0 | candidate |
| sveltejs/svelte | MIT | 774 | pnpm | Vitest | 121 | 0 | candidate |
| unjs/h3 | MIT | 437 | pnpm | Vitest | 57 | 4 | candidate |
| typescript-eslint/typescript-eslint | MIT | 722 | pnpm | Vitest | 590 | 0 | candidate |
| facebook/lexical | MIT | 1035 | pnpm | Vitest | 481 | 2 | candidate (unit suite; e2e uses Playwright) |
| excalidraw/excalidraw | MIT | 284 | yarn | Vitest (and Jest) | 56 | 0 | candidate |
| vueuse/vueuse | MIT | 219 | pnpm | Vitest | 52 | 10 | candidate |
| prettier/prettier | MIT | 1524 | yarn | Jest | 641 | 20 | candidate |
| babel/babel | MIT | 573 | yarn | Jest | 380 | 1 | candidate |
| facebook/docusaurus | MIT | 642 | pnpm | Vitest | 264 | 0 | reserve (1.6 GB repository) |
| vitest-dev/vitest | MIT | 1300 | pnpm | Vitest | 316 | 1 | reserve (much of the suite needs browsers) |
| apollographql/apollo-client | MIT | 402 | npm | Jest | 127 | 16 | reserve (tests run outside GitHub Actions, so no CI history) |
| date-fns/date-fns | none detected | 321 | pnpm | Vitest | 25 | 0 | needs a license read |
| maplibre/maplibre-gl-js | NOASSERTION | 1547 | npm | Vitest | 357 | 0 | excluded: R4 unclear, 1 GB |
| mswjs/msw | MIT | 120 | pnpm | Vitest | 15 | 0 | excluded: R3 |
| pmndrs/zustand | MIT | 122 | pnpm | Vitest | 3 | 0 | excluded: R3 |
| pmndrs/jotai | MIT | 130 | pnpm | Vitest | 67 | 1 | excluded: R3 |
| immerjs/immer | MIT | 146 | yarn | Vitest | 37 | 1 | excluded: R3 |
| reduxjs/redux-toolkit | MIT | 264 | pnpm | not at root | 20 | 0 | needs a workspace check |
| withastro/starlight | MIT | 663 | pnpm | not at root | 160 | 0 | needs a workspace check |

**What this implies.**
- Only 2 of the 26 repositories use an npm lockfile: 19 use pnpm and 5 use yarn.
- `core/lockfile/npm` (roadmap day 8) therefore covered almost none of the replay set, and the pnpm and yarn readers were a prerequisite for M4. They are built (DECISIONS 36 and 37), and the next section shows which formats they read.
- Jest is thin among active, permissive repositories: prettier, babel, and Jest itself. So the Vitest/Jest balance will lean towards Vitest.

**Still to do before the corpus is frozen in M4:**
- time each candidate's suite offline in the pinned container (R2);
- read the licenses of date-fns, maplibre and every NOASSERTION repository;
- pin the Node version for each repository;
- measure each suite's flake rate over 3 reruns at the same commit.

## Lockfile formats (2026-11-15)

The lockfile header of each of the 24 pnpm and yarn repositories above, at its head and at its last commit before 2025-11-15. It was gathered with Ojas's approval for the lockfile design ([§5](../docs/superpowers/specs/2026-11-15-pnpm-yarn-lockfiles-design.md)).

| Format | At head | A year ago | Read |
|---|---|---|---|
| pnpm 9.0, two documents (pnpm 12) | 10: vue core, vite, TanStack/query, trpc, h3, typescript-eslint, vueuse, docusaurus, hono, starlight | none | yes |
| pnpm 9.0, one document | 9: zod, svelte, lexical, vitest, date-fns, msw, zustand, jotai, redux-toolkit | 13 | yes |
| Berry 10 | prettier, babel | none | yes (DECISIONS 37) |
| Berry 9 | none | none (prettier used it for 22 lockfile versions in between) | yes (DECISIONS 40) |
| Berry 8 | es-toolkit | prettier, babel, es-toolkit, redux-toolkit | yes (DECISIONS 37) |
| Berry 6 | none | typescript-eslint | yes (DECISIONS 40) |
| classic v1 | excalidraw, immer | excalidraw, immer, docusaurus | yes |
| other | none | lexical: npm v2; hono: `bun.lock`; date-fns: no lockfile found | npm v2 yes; bun no |

- **Every lockfile format at head is read.** Of these lockfiles, only the five samples of the design were parsed (DECISIONS 36). Formats that are not read stay unparseable, so a change to one runs every test (L3).
- **Five repositories changed lockfile kind within the year.** A replay that crosses such a change runs everything once, because a change of the lockfile's kind or path is L3.
- **The corpus check ran on 2026-11-20** (DECISIONS 40), on six clones: hono, excalidraw, vuejs/core, es-toolkit, prettier and typescript-eslint. With Berry 6 and 9 read, every pnpm and yarn version of their last 12 months reads, 959 of 979; the 20 refused are hono's bun lockfiles. Of their 548 lockfile-only and dependency commits, 546 still run every test, 520 of them because a bumped package that no test reaches escalates the root (DECISIONS 29). That bears on the replay's `inputs.ignore` (HANDOFF §10 item 18).

## Collector set

The list lives in [`tools/corpus/repos.json`](../tools/corpus/repos.json). For each repository it names the workflows to collect and whether to mirror test-report artifacts.
- **Tier 1**, collected first: the 15 replay candidates above, plus the two JUnit sources from architecture §9 item 8 (baserow and Azure/azure-iot-sdk-python).
- **Tier 2:** the rest of the §9 item 8 list.

**What a survey of the §9 item 8 list found (2026-11-11).** That list came from a code search for `--reporter=junit` or `--junitxml` plus `upload-artifact`. Recent runs tell a different story:
- Only **baserow** (`ci.yml`: Jest frontend, pytest backend and Playwright shards, with reruns) and **Azure/azure-iot-sdk-python** (`test-results-python-3.x`) actually upload JUnit reports.
- electron/forge uploads build output, and luma.gl uploads coverage (lcov).
- mozilla-conduit/review and jborean93/ansibug had no runs in the sample.
- **PostHog** created at least 2,500 runs a day, mostly bots and housekeeping. The first collection run took only `ci-frontend.yml`, and still got 4,183 runs for 2026-11-04 alone: two-thirds of everything that run collected. PostHog has been dropped since (DECISIONS.md 21).

**Mirroring policy.**
- Test-report archives are mirrored only from repositories with a permissive license (R4).
- baserow, luma.gl and AutoGPT report NOASSERTION, and mariadb-connector-nodejs is LGPL-2.1. Until their licenses are reviewed, these contribute metadata only.
- Artifact names must match `junit|test[-_ ]?(results?|reports?)` and must not match `coverage|screenshot|video|trace`. Each artifact is capped at 100 MiB, and a collection run mirrors at most 1,500 MiB.

**How it runs.**
- One scheduled workflow a day, with a time budget of 320 minutes.
- **Oldest days first.** It works through the oldest uncollected days first, back to 89 days ago, because GitHub deletes the oldest days first. Then it re-collects the last 2 days for new attempts.
- **Shares.** Every repository may spend 1,000 requests before any repository gets more. Time left after that goes to whatever is still open, in plan order. One busy repository therefore cannot starve the others.
- Each manifest reports coverage of the window and the requests spent per repository, so lost days stay visible.

**First run (2026-11-11, before the shares).**
- The run spent 24,581 requests over 320 minutes and collected 6,208 runs, 6,258 attempts and 83,523 jobs, with no errors.
- It still covered only 1.7 of the 7 recent days it re-collected first, and none of the backfill.
- PostHog alone was two-thirds of the runs.
- Only 68 artifacts (0.2 MB, all meshery) matched the test-report pattern: the replay candidates upload no JUnit. Their value is the run, attempt and job history.

**Collection so far (to the 2026-11-14 manifest).** The shares and oldest-days-first order (DECISIONS.md 21) took effect with the third run, collector `ac7a25f`.
- Requests per run stay near 25,000: 24,581, 25,086, 26,079, 23,978 and 24,934. Every run spent its 320-minute budget.
- Work items still pending fell from 2,270 and 2,197 under the old collector to 1,082, 703 and then 407.
- After the fifth run, 12 of the 25 repositories have every day of the 87-day window (89 to 3 days ago). The slowest six (AutoGPT, TanStack/query, baserow, lexical, prettier, luma.gl) have 48 days, vuejs/core 49, vite 50, meshery 52, svelte 66, trpc 75, and babel and typescript-eslint 85.
- The fifth run added about 17 days to each of the slowest six. Collection goes oldest day first, so what was still missing after it was mostly the recent end of the window, the furthest from expiring.
- The fifth run, the first after the move to `trommelci`, mirrored no test-report archives; the fourth mirrored 15. The data is almost all run, attempt and job metadata, as the first run suggested.

**The backlog is cleared (to the 2026-11-19 manifest).** Every daily run from 2026-11-15 to 2026-11-19 succeeded.
- The backlog was clear by the tenth run, on 2026-11-19, eight days after the first: faster than the 2–3 weeks estimated from the first run. Its manifest has nothing pending, and the run was not stopped early.
- 24 of the 25 repositories have every day of the 87-day window. lexical has 86: its backfill item for 2026-11-15 ended in an error, "GET https://api.github.com/repos/facebook/lexical/actions/artifacts/14178703494/zip returned 301: expected a redirect to the archive", and every other lexical day is complete. The eighth and ninth runs had ended it the same way (below).

**lexical's artifact 301 (to the 2026-11-19 manifest; DECISIONS.md 39).** The eighth, ninth and tenth runs each ended that item with the same 301, so retrying does not help.
- facebook/lexical moved to meta/lexical. The API answers the old path with a 301 to another API address, and the collector took only a 302, to blob storage, as an artifact's redirect. It now follows a redirect within the API with its token, and takes the first one that leaves the API as the archive.
- The repository list keeps `facebook/lexical`: the API redirects every request, and the corpus paths stay `facebook__lexical`.
- The artifact expires on 2026-11-22. If the fix runs before then, the day completes with its archive; if not, the archive is skipped as expired and the day completes without it. No lexical day had mirrored an archive before.
- **It ran in time:** the eleventh run, on 2026-11-20, completed the day with its archive.

**Every repository is complete (to the 2026-12-30 manifest).** In each manifest from the eleventh run, on 2026-11-20, to the fiftieth, on 2026-12-30, all 25 repositories have every day of the 87-day window and nothing is pending. One item failed in that time: baserow's re-collection of 2026-12-07 met a 502 from the API, and the next day's run completed it. A run now needs a fraction of its budget: the fiftieth made 4,633 requests.

**Where the data lives.** It goes in a separate public repository, [trommelci/trommel-corpus](https://github.com/trommelci/trommel-corpus), created on 2026-11-11. Its template is in [`tools/corpus/corpus-repo/`](../tools/corpus/corpus-repo/README.md).
- Daily manifests and the collector state are committed to git.
- Raw NDJSON and artifact archives are uploaded as release assets. Releases have no retention limit, and keeping the data out of git keeps the repository small.
- The workflow writes with its own `GITHUB_TOKEN`, so no secret is needed (DECISIONS.md entry 9).
