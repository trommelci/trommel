# tools/golden

Golden graphs: this workspace pins six corpus repositories, checks every import of each against the TypeScript compiler, and keeps a reviewable summary of what Trommel's engine makes of each. It reads the repositories through git only. It never installs their dependencies and never runs their code. The design is in `docs/superpowers/specs/2026-11-21-golden-graphs-design.md`.

`repos.json` holds the pins: for each repository its URL, one commit, that commit's tree and the object format. The check fetches exactly those trees and nothing else.

## Commands

These are planned, and later tasks build them.

    node tools/golden/src/main.ts fetch [--from <dir>] [--cache <dir>] [--only <name>]
    node tools/golden/src/main.ts update
    node tools/golden/src/main.ts check

`fetch` brings the pinned trees into the cache, from the local clones in `--from` when given. `update` rebuilds the summaries. `check` compares the engine's graph with what TypeScript finds and with the committed summaries, and fails on any difference.

## Changing the engine

When a change touches lexing, resolution or the map, run `fetch --from ~/Projects/trommel-clones`, then `update`, then `check`. Explain each summary diff in the pull request: say whether it is the intended effect of the change, and whether the engine id moves.

## Moving a pin

A pin moves only in a reviewed pull request, together with the summaries it changes. Nothing moves a pin automatically.
