# tools/golden

Golden graphs: this workspace pins six corpus repositories, checks every import of each against the TypeScript compiler, and keeps a reviewable summary of what Trommel's engine makes of each. It reads the repositories through git only. It never installs their dependencies and never runs their code. The design is in `docs/superpowers/specs/2026-11-21-golden-graphs-design.md`.

`repos.json` holds the pins: for each repository its URL, one commit, that commit's tree and the object format. The check fetches exactly those trees and nothing else.

## Commands

    node tools/golden/src/main.ts fetch  [--from <dir>] [--cache <dir>] [--only <name>] [--root <dir>]
    node tools/golden/src/main.ts update [--cache <dir>] [--only <name>] [--root <dir>]
    node tools/golden/src/main.ts check  [--cache <dir>] [--only <name>] [--root <dir>]

`--root` is the directory holding `repos.json` and `repos/<owner>__<name>/` (default: this workspace). `--cache` is where the trees live (default: `.trommel/golden` under the repository root). `--only <name>` limits a run to one pin, such as `honojs/hono`; an unknown name is an error.

`fetch` brings the pinned trees into the cache, from the local clones in `--from` when given, and is the only command that fetches. `update` rewrites each `summary.json`, never `accepted.json`, and exits 1 if any disagreement is unaccepted or any accepted entry is stale. `check` compares the engine's graph with what TypeScript finds and with the committed summaries, and fails on any difference. Both print each `open` entry with the number of findings it absorbs.

Exit codes: 0 clean; 1 drift, an unaccepted disagreement or a stale entry; 2 a usage or setup error, such as a tree that is missing or not the pinned one (run `fetch` first), a golden config the CLI rejects, or a project in it without `include` and `exclude`.

Every git the commands run, the engine's and the oracle's included, runs without the caller's `GIT_` variables, so a hook's `GIT_DIR` cannot point them at another repository. The user's and the system's git config files still apply, because a fetch from GitHub may need their proxy or TLS settings. They cannot change what is checked: git checks each fetched object against its id, the tool checks the pinned tree, and the golden commit pins its commit encoding.

## T6

`src/t6.ts` serves `bench/golden-graph.ts`, which measures T6 on the six trees in the cache (see [bench/README.md](../../bench/README.md)). It picks the file to edit, makes the edit commit on top of the golden commit, and checks that the edit left the graph's structure alone. It never fetches, and its git runs without the caller's `GIT_` variables too.

## Changing the engine

When a change touches lexing, resolution or the map, run `fetch --from ~/Projects/trommel-clones`, then `update`, then `check`. Explain each summary diff in the pull request: say whether it is the intended effect of the change, and whether the engine id moves.

## Reviews

Each `repos/<owner>__<name>/REVIEW.md` is that repository's review (spec §10). A later pass follows `REVIEW-TEMPLATE.md`. A correction after the sign-off is made in the review itself and dated in its header.

## Moving a pin

A pin moves only in a reviewed pull request, together with the summaries it changes. Nothing moves a pin automatically.
