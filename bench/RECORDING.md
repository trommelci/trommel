# Recording open-source test suites

How the suites of Milestone 2 are installed, run and recorded: excalidraw, vuejs/core, hono and Trommel itself. Everything is in one folder of a WSL home folder, `~/trommel-m2`, and `rm -rf ~/trommel-m2` removes it all. The results are in [README.md](README.md), and how T7 is measured is in [TARGETS.md](TARGETS.md).

## Machine

| | |
|---|---|
| Computer | AMD Ryzen AI 7 350, 16 logical CPUs |
| System | Ubuntu in WSL 2 on Windows 11, with 11 GB of memory for WSL |
| Node | 24.21.0, from nodejs.org, checked against its `SHASUMS256.txt` |

## Repositories

| Name | Commit | Vitest | Installed with |
|---|---|---|---|
| `vuejs-core` (vuejs/core) | `7de9e41b61b2d890fd4be408068da75cbeb05709` | 4.1.11 | pnpm 12.21.0 |
| `hono` (honojs/hono) | `75ff8e3ea18485589816881c6278bc9783e56602` | 5.0.1 | pnpm 12.6.0 |
| `excalidraw` (excalidraw/excalidraw) | `2c3dcc06ec807e81ab9437eceb1a8f7a3c590743` | 3.0.6 | Yarn 1.22.22 |
| `trommel` | the commit that the results name | 5.1.0 | npm |

The first three are the commits that `tools/golden/repos.json` pins, so the static map of each is already checked.

## The environment

Every command runs in a shell that has loaded `~/trommel-m2/env.sh`:

```sh
export M2="$HOME/trommel-m2"
export PATH="$M2/node/bin:/usr/local/bin:/usr/bin:/bin"      # no Windows program, no other Node
export TMPDIR="$M2/tmp"                                      # on disk: WSL's /tmp is in memory
export GIT_CEILING_DIRECTORIES="$HOME"                       # a `.git` in the home folder is not the temp folder's repository
export npm_config_cache="$M2/cache/npm" YARN_CACHE_FOLDER="$M2/cache/yarn"
export XDG_CACHE_HOME="$M2/xdg/cache" XDG_CONFIG_HOME="$M2/xdg/config" XDG_DATA_HOME="$M2/xdg/data" XDG_STATE_HOME="$M2/xdg/state"
export PUPPETEER_SKIP_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
export CI=1 WRANGLER_SEND_METRICS=false DO_NOT_TRACK=1       # no new snapshot, no usage report
yarn1() { node "$HOME/.cache/node/corepack/yarn/1.22.22/bin/yarn.js" "$@"; }
pnpm_vue() { "$M2/tools/pnpm-12.21.0/node_modules/.bin/pnpm" "$@"; }
pnpm_hono() { "$M2/tools/pnpm-12.6.0/node_modules/.bin/pnpm" "$@"; }
```

## Setup

1. **Tools.** Unpack Node into `$M2/node`. Run `npm install --prefix "$M2/tools/pnpm-<version>" pnpm@<version>` for both versions of pnpm.
2. **Checkouts.** Clone each repository with `--no-checkout`, check out its commit with `--detach`, and remove the remote. The open-source ones are in `$M2/repos/<name>` and Trommel is in `$M2/trommel`.
3. **Dependencies.** Lockfiles are frozen, and no install script runs. That also keeps out the git hooks of excalidraw and vuejs/core.

   ```sh
   (cd repos/excalidraw && yarn1 install --frozen-lockfile --ignore-scripts)
   (cd repos/vuejs-core && pnpm_vue install --frozen-lockfile --ignore-scripts --store-dir "$M2/cache/pnpm")
   (cd repos/hono && pnpm_hono install --frozen-lockfile --ignore-scripts --store-dir "$M2/cache/pnpm-hono")
   (cd trommel && npm ci --ignore-scripts)
   ```

4. **hono's build.** `build/*.test.ts` checks the declarations in `dist`, so hono is built once with its own `pnpm run build`. The build runs under `unshare -rn`, without a network. Git ignores `dist`.
5. **Trommel's file mode.** `npm ci` makes `packages/cli/src/main.ts` executable, because it is a workspace's `bin`. `chmod 644 packages/cli/src/main.ts` makes the checkout clean again.

## What each repository runs

The command is `node node_modules/vitest/vitest.mjs run <arguments>`, from the root of the checkout.

| Name | Arguments | Why |
|---|---|---|
| `vuejs-core` | `--project 'unit*'` | Its own `test-unit`. The e2e projects need a browser, so their 13 files are left out |
| `hono` | none | `--project` would flag every record. The tests below `adapters/` have their own configs and are not part of this run |
| `excalidraw` | `--minWorkers=1 --maxWorkers=4` | Its own `test:app`, with fewer workers. With the default of 15, 31 tests ran into their own time limits, most of them a wait of one second. With 8, one test did, and with 5, none |
| `trommel` | none | Its own `npm test` |

No other test file is left out.

Run one suite at a time, with nothing else on the computer and on mains power. Other work beside it, or the battery, can be enough for a test of hono or excalidraw to run into its time limit.

## Commands

A plain run, whose outcomes the recorded run must repeat:

```sh
node node_modules/vitest/vitest.mjs run <arguments> --reporter=default --reporter=json --outputFile.json="$M2/out/<name>/plain-1.json"
```

A recorded run and its summary:

```sh
CONFIG="$M2/trommel/tools/golden/repos/<owner>__<repository>/trommel.config.json"
node "$M2/trommel/packages/cli/src/main.ts" record --config "$CONFIG" --out "$M2/out/<name>/records.json" -- \
  node node_modules/vitest/vitest.mjs run <arguments>
node "$M2/trommel/bench/records-summary.ts" --config "$CONFIG" "$M2/out/<name>/records.json" "$M2/out/<name>/records.report.json"
```

Trommel has its own config, so `--config` is left out there.

The closure check overwrites tracked files, so it runs in a copy that holds a `.trommel-check` file. The copy needs its own `node_modules`, whose workspace links lead into the copy. The script refuses one where they do not: `cp -a` keeps relative links as they are, and other ways to copy may turn a link into a folder. Several copies share the work with `--shard`:

```sh
cp -a "$M2/repos/<name>" "$M2/check/<name>-1" && touch "$M2/check/<name>-1/.trommel-check" && cd "$M2/check/<name>-1"
node "$M2/trommel/bench/record-closure-check.ts" "$M2/out/<name>/records.json" --shard 1/4 -- node node_modules/vitest/vitest.mjs run
```
