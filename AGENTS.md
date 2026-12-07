# inkshoal: notes for coding agents

Human contributors: see [CONTRIBUTING.md](CONTRIBUTING.md). This file is the short version for agents working in this repository.

## Checks

- Run `pnpm verify` (build, typecheck, test) before saying a change is done. Several tests execute the built CLI and component runtime, so never run `pnpm test` on a stale build.
- While iterating: `pnpm build && pnpm exec vitest run test/<file>.test.ts`.
- Tests that ingest PNG or JPEG need `ffmpeg` and `ffprobe` on `PATH`.
- On Windows with `core.autocrlf=true`, a test run can rewrite `test/__snapshots__/svg.test.ts.snap` with LF line endings only. If `git diff --ignore-cr-at-eol` shows nothing, restore it with `git checkout`.

## Layout

| Path | What it holds |
| --- | --- |
| `src/core/` | Recipe format, fields, generated sources, expression evaluator, sampling, styles (`marks`), SVG and text export. Runs in Node and browsers; no dependencies |
| `src/cli/` | The `inkshoal` command: argument parsing, ffmpeg and resvg I/O, HTML and component export, `--help` text |
| `src/web/` | Browser code: the `<inkshoal-art>` component and the single-file page |
| `skill/` | The agent skill: `SKILL.md`, `references/`, and `bin/`. `pnpm build` generates `bin/` and `references/component.md` (copied from `docs/component.md`); git ignores both |
| `docs/` | `recipe-v1.md`, `component.md`, release notes, README images |
| `fixtures/` | Sources for tests and the README: the nun photo and recipe, the lock SVG |

## Rules

- Recipe format v1 is a public interface. New fields are optional; old recipes must still parse and render the same. See `docs/recipe-v1.md`.
- `fixtures/nun.recipe.json` must rebuild byte for byte (`test/cli.test.ts`). A failure there means existing output changed.
- The component runtime (`dist/inkshoal-art.runtime.js`) has a 52 KB budget and no runtime dependencies.
- A user-facing change updates, in the same change: `src/cli/help.ts`, the option catalog in `src/core/presets.ts`, `skill/SKILL.md`, and the docs. CLI output, docs and `SKILL.md` are English; Chinese appears only as user phrases in SKILL.md tables, the Chinese README, `--lang zh` page strings, and the bilingual issue forms.
- New behavior gets a test that fails before the change.
- Commits use Conventional Commits with English titles.
