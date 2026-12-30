# Security policy

Trommel is pre-release. There are no published versions, so only the current `main` is supported.

## Reporting a vulnerability

[Report it privately on GitHub](https://github.com/trommelci/trommel/security/advisories/new). Please do not open a public issue for it.

Say which commit of Trommel you used, the command you ran, and the smallest repository or input that shows the problem. The reply comes in the same private report.

## What counts

- `trommel graph`, `diff`, `plan` or `explain` runs code from the repository it reads, or writes a file you did not ask for. These commands should be safe on a repository you do not trust.
- A pull request from a fork can change the map that other plans use, or gets more than read access in one of this repository's workflows.
- Trommel sends data from your machine anywhere.

## What does not

- **`trommel record` runs the command you give it,** and so the repository's tests and plugins, as your test runner does. Use it only on code you would run anyway.
- **A test that Trommel would skip and should not.** That is a bug, and an important one: [open an issue](https://github.com/trommelci/trommel/issues/new/choose). Today every plan still runs every test.

The server, the GitHub App and the web UI do not exist yet. Their security design is in [docs/threat-model.md](docs/threat-model.md).
