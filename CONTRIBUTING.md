# Contributing to Trommel

Trommel is pre-release, and outside help is welcome. You do not need to read the design documents first: this page is enough for a first contribution.

## Where to start

- **Run it on your repository.** The README's [Try it on your repository](README.md#try-it-on-your-repository) takes a few minutes. If Trommel would skip a test that the commit does affect, or if it crashes, [open an issue](https://github.com/trommelci/trommel/issues/new/choose). This needs no knowledge of the code.
- **Pick an issue** labelled [good first issue](https://github.com/trommelci/trommel/labels/good%20first%20issue) or [help wanted](https://github.com/trommelci/trommel/labels/help%20wanted). Comment on it before you start, so that two people do not do the same work.
- **Suggest something else** in an issue before you write the code.

**Open an issue before changing these.** A mistake here could make Trommel skip a test that should run, so agree on the approach first:
- the engine: lexing, resolution, lockfiles and the map (`lex`, `resolve`, `lockfile`, `graph` and `smap` in `packages/core/src`);
- selection and test records (`select` and `record` in `packages/core/src`, and `packages/vitest`), which the current milestones are changing.

| To find | Look in |
|---|---|
| The commands: arguments, config, output | `packages/cli/src` |
| How imports are found and resolved | `packages/core/src/lex`, `packages/core/src/resolve` |
| How lockfiles are read | `packages/core/src/lockfile` |
| How a change selects tests | `packages/core/src/graph`, `packages/core/src/select` |
| The Vitest recorder | `packages/vitest/src` |
| Benchmarks and their results | [bench/README.md](bench/README.md) |
| The design, the plan and the reasons | [docs/architecture.md](docs/architecture.md), [docs/roadmap.md](docs/roadmap.md), [docs/adr/](docs/adr/README.md), [DECISIONS.md](DECISIONS.md) |

Each package's tests are in its `test` folder, laid out like `src`.

Report a vulnerability in private, as [SECURITY.md](SECURITY.md) says.

## Setup

- **Node.js 22.18 or newer** for development. The CLI itself supports Node 22 and later; repository scripts run TypeScript directly through Node's type stripping, which needs 22.18+. CI tests Node 22, 24 and 26 on Ubuntu, plus Node 22 on Windows.
- `npm ci` installs the development tools. Core, the CLI and the runner plugins have no runtime dependencies.

| Command | What it does |
|---|---|
| `npm test` | Unit and property tests (Vitest, fast-check) |
| `npm run lint` | ESLint with type-aware typescript-eslint rules |
| `npm run typecheck` | `tsc` in strict mode, no emit |
| `npm run check:deps` | Fails if core, the CLI or a runner plugin gains a runtime dependency |

## Ground rules

- **Zero runtime dependencies** in `packages/core`, `packages/cli`, `packages/vitest` and `packages/jest` ([ADR-0002](docs/adr/0002-zero-dependency-cli.md)). devDependencies are fine. CI enforces this.
- **Uncertainty means run.** Anything Trommel cannot resolve becomes an explicit node (`u:`, absent) or an escalation. Nothing is dropped silently.
- **Same input, same bytes out.** Outputs are canonical JSON with sorted keys and explicit tie-breaks, and never contain timestamps or random values.
- **Paths** inside Trommel are POSIX-style, repo-relative and case-sensitive, on every OS.
- **Tests first** for core algorithms. Property tests are seeded and deterministic; set `TROMMEL_FC_SEED` to explore other cases. Timing runs separately from correctness tests, and benchmark numbers are recorded under [bench/](bench/).

## Your first pull request

1. Fork the repository, clone your fork and create a branch.
2. Run `npm ci`, then `npm test`. The full suite takes a few minutes. `npx vitest run packages/core/test/lockfile` runs one folder.
3. Make the change, with a test that fails without it.
4. Run `npm test`, `npm run lint`, `npm run typecheck` and `npm run check:deps`.
5. Commit with `git commit -s`. The `-s` adds the [sign-off](#developer-certificate-of-origin) that CI checks. If you forgot it, `git rebase --signoff main` adds it to every commit on your branch.
6. Push, and open a pull request into `main`. On your first one, the checks start only after a maintainer approves the run.

## Workflow

- Work on short-lived branches and open a pull request into `main`. Never force-push `main`.
- Write small [conventional commits](https://www.conventionalcommits.org/): `feat`, `fix`, `test`, `docs`, `chore`, `ci`.
- Record non-obvious decisions in [DECISIONS.md](DECISIONS.md) as numbered entries with context, decision and evidence. A changed architecture decision gets a new ADR in [docs/adr/](docs/adr/README.md).
- When code forces a documentation change, update the document in the same pull request.
- **A pull request that changes the engine** (lexing, resolution or the map) runs the golden graphs of [tools/golden](tools/golden/README.md): `node tools/golden/src/main.ts fetch`, then `update`, then `check`. `fetch` downloads six pinned repositories from GitHub, or takes them from local clones with `--from <dir>`. `update` rewrites each `summary.json`, never `accepted.json`. The description explains every summary diff: whether it is the change's intended effect, and whether the engine id moves. [`.github/workflows/golden.yml`](.github/workflows/golden.yml) runs `fetch` and `check` in CI on Ubuntu and Windows to catch stale summaries or unaccepted disagreements.

## Developer Certificate of Origin

Every commit must be signed off. `git commit -s` adds a line like:

```
Signed-off-by: Your Name <you@example.com>
```

The e-mail must match the commit author's. CI checks every commit in a pull request. By signing off, you certify the Developer Certificate of Origin 1.1 ([developercertificate.org](https://developercertificate.org/)):

```
Developer Certificate of Origin
Version 1.1

Copyright (C) 2004, 2006 The Linux Foundation and its contributors.

Everyone is permitted to copy and distribute verbatim copies of this
license document, but changing it is not allowed.


Developer's Certificate of Origin 1.1

By making a contribution to this project, I certify that:

(a) The contribution was created in whole or in part by me and I
    have the right to submit it under the open source license
    indicated in the file; or

(b) The contribution is based upon previous work that, to the best
    of my knowledge, is covered under an appropriate open source
    license and I have the right under that license to submit that
    work with modifications, whether created in whole or in part
    by me, under the same open source license (unless I am
    permitted to submit under a different license), as indicated
    in the file; or

(c) The contribution was provided directly to me by some other
    person who certified (a), (b) or (c) and I have not modified
    it.

(d) I understand and agree that this project and the contribution
    are public and that a record of the contribution (including all
    personal information I submit with it, including my sign-off) is
    maintained indefinitely and may be redistributed consistent with
    this project or the open source license(s) involved.
```

## License

Trommel is licensed under [Apache-2.0](LICENSE). Contributions are accepted under the same license.
