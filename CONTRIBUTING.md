# Contributing to inkshoal

Thanks for helping. Found a security problem? Do not open a public issue; report it privately as described in [SECURITY.md](SECURITY.md).

## Issues

- Search existing issues first, including closed ones. One issue, one problem.
- For a bug, include the inkshoal version (`inkshoal --version`), your OS and Node version, the exact command or the sentence you gave your agent, and the recipe JSON if you have one. Remove local paths and private content first.
- For an idea, describe the problem or the picture you want before the solution.

## Pull requests

- Small fixes (typos, docs, clear bugs) can go straight to a pull request. Larger features or behavior changes: open an issue first so we can agree on the direction.
- One pull request does one thing. Unrelated changes mixed together will be asked to split.
- Fill in the pull request template: why, what changes for users, the verification you actually ran, and the risk.
- Do not commit local paths, accounts, credentials, or private images.

## Local setup

You need Node 22 or later and pnpm 12. Tests that ingest bitmaps also need `ffmpeg` and `ffprobe` on `PATH`.

```sh
pnpm install
pnpm verify    # build, then typecheck, then test
```

Always build before testing: several tests run the built CLI and the bundled component runtime, so `pnpm test` alone may test stale output. `pnpm verify` does it in the right order and is what CI runs.

Other scripts:

| Script | What it does |
| --- | --- |
| `pnpm build` | Bundles `dist/` and the self-contained `skill/bin/`, and copies `docs/component.md` into `skill/references/` |
| `pnpm pack:skill` | Builds and writes `release/inkshoal-skill-v<version>.zip` |
| `pnpm showcase` | Builds and re-renders the README images in `docs/showcase/` |

## Things to keep true

- **Recipes stay compatible.** Recipe format v1 ([docs/recipe-v1.md](docs/recipe-v1.md)) is read by every exported page and component. New fields must be optional, and existing recipes must keep rendering the same way.
- **The nun recipe rebuilds byte for byte.** `test/cli.test.ts` re-ingests `fixtures/nun-d01-512.jpg` and compares with `fixtures/nun.recipe.json`. If a change makes this fail, the change altered existing output.
- **The component stays small and dependency-free.** The runtime has a 52 KB budget (`test/web-component.test.ts`). Do not add runtime dependencies to `src/web/` or `src/core/`.
- **Make only what was asked for.** The skill's rule is that agents add no motion, interaction or format the user did not request; new defaults must respect it.
- **Docs follow behavior.** When you change a command, option or default, update `inkshoal --help` (`src/cli/help.ts`), `inkshoal options` (`src/core/presets.ts`), `skill/SKILL.md` and the docs in the same pull request.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/) with an English title, such as `fix(cli): keep the input image when -o points at it`. Write a body when the reason or the verification is not obvious from the title.

## Using AI

AI tools are welcome, but say so in the pull request: name the tool and model, and what it did (finding the problem, writing code, writing tests, writing text). You are responsible for every line: read the whole change, run it, and report only checks you actually ran. Undisclosed or unverified AI-generated pull requests will be closed.

## Code of conduct

Taking part means following the [Code of Conduct](CODE_OF_CONDUCT.md).
