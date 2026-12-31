# tsrs-doctor

[![CI](https://github.com/majiayu000/tsrs-doctor/actions/workflows/ci.yml/badge.svg)](https://github.com/majiayu000/tsrs-doctor/actions/workflows/ci.yml)
[![tested with tsrs 0.18.0](https://img.shields.io/badge/tsrs-0.18.0-00a3a3)](https://github.com/oxc-project/tsrs)
[![TypeScript 7](https://img.shields.io/badge/TypeScript-7.1%20nightly-3178c6)](https://github.com/microsoft/TypeScript)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Compare tsgo (TypeScript 7) and [tsrs](https://github.com/oxc-project/tsrs), the Rust port of the TypeScript compiler, on your own repo: one command for a diagnostics diff, a speed and memory benchmark, and VS Code setup.**

To run the [published npm release](https://www.npmjs.com/package/tsrs-doctor) pinned to 0.1.0:

```sh
bunx tsrs-doctor@0.1.0 /path/to/your-project
```

For the behavior documented below, run a source checkout with [Bun](https://bun.sh) ≥ 1.2.6. For example, [v0.1.0](https://github.com/majiayu000/tsrs-doctor/blob/v0.1.0/src/cli.ts#L86-L90) compares diagnostics from the first timed pair; the current checkout also detects differences that appear only in later pairs.

```sh
git clone https://github.com/majiayu000/tsrs-doctor.git
cd tsrs-doctor
bun install --frozen-lockfile
bun bin/tsrs-doctor.js /path/to/your-project
```

```
performance, median of 5 runs:
                wall                 cpu (user+sys)          peak RSS
  tsgo          7.17s (6.27s–7.47s)  22.57s (21.37s–24.16s)  7562 MiB (7212 MiB–7916 MiB)
  tsrs          2.29s (2.13s–2.61s)  8.40s (8.28s–8.75s)     1881 MiB (1877 MiB–1893 MiB)
  tsrs vs tsgo  3.1× faster                                  4.0× less memory

diagnostics: tsgo 0, tsrs 0; same 0, missing in tsrs 0, extra in tsrs 0, text differs 0

tsrs vs tsgo on this repo: 3.1× faster, 4.0× less memory; identical diagnostics
```

Real output on [type-fest](https://github.com/sindresorhus/type-fest) (Apple Silicon). More in [`examples/`](examples).

## How it compares

| | tsrs-doctor | tsrs `bench/run.py` | [ts-checker-bench](https://github.com/danfry1/ts-checker-bench) | [tsc-diagnostics-diff-action](https://github.com/beerose/tsc-diagnostics-diff-action) |
|---|---|---|---|---|
| Runs on **your** repo | ✅ | ❌ fixed projects | ❌ fixed projects | ✅ one compiler |
| One command, no tsrs build | ✅ | ❌ `cargo build` | ⚠️ clone the repo | ✅ |
| Wall time, CPU, peak RSS | ✅ | ✅ | ✅ | ❌ |
| Diagnostics matched by file, line and code | ✅ | ❌ counts only | ⚠️ +n / −m | ⚠️ text diff |
| Flags tsgo run-to-run noise and Go-mode-only differences | ✅ | ❌ | ❌ | ❌ |
| TypeScript version-skew warning | ✅ | ⚠️ docs | ⚠️ footnote | ❌ |
| VS Code setup for tsrs ([#661](https://github.com/oxc-project/tsrs/issues/661)) | ✅ | ❌ manual symlink | ❌ | ❌ |

The full feature comparison, including the tsrs companion projects, is in [docs/comparison.md](docs/comparison.md).

## Why

The tsrs README asks users for feedback on performance, memory and conformance, but you can't get a useful answer from `diff`ing two compiler outputs:

- tsgo's diagnostic order changes from run to run, so a plain diff is mostly noise.
- Some differences come from checker order or lazy members and go away with `--checkerAssignment go --noLazyMembers`. Others are real.
- Your project's tsgo nightly may not be the TypeScript commit that tsrs ports.
- Running the npm launchers adds Node startup time and measures Node's memory, not the compiler's.

tsrs-doctor handles all four.

## What it does

1. **Finds both compilers.** It uses the project's own `tsrs` and `typescript@7` / `@typescript/native-preview` when they are installed. Otherwise it falls back to the pair it bundles: tsrs 0.18.0 and the exact TypeScript 7.1 nightly that tsrs ports. It always runs the native binaries directly.
2. **Times them fairly.** Runs alternate between the two compilers (`--runs`, default 3), each in a fresh process with `--noEmit` enforced after compiler passthrough arguments. Project settings and compiler arguments still control incremental caching. It reports the median and range of wall time, CPU time and peak RSS.
3. **Aligns diagnostics by file, line and error code**, so output order doesn't matter. Doctor forces plain compiler output (`--pretty false`) after the passthrough arguments so diagnostic parsing is consistent. Doctor disables compiler timing/statistics output (including inherited configuration), because its own measurements are reported separately from type diagnostics. Doctor also disables file-list-only mode in passthrough arguments (including response files), because listing files does not type-check them. It also disables compiler help, version, show-config and initialization modes (including in response files), so they cannot replace diagnostics or create a new configuration. With TypeScript 5.6+ baselines, Doctor also enforces `--noCheck false` after compiler arguments, including inherited configuration and response files: this is a type-diagnostics comparison, not a no-check transpilation benchmark. Each difference is classified as missing in tsrs, extra in tsrs, or a change in column, category or text. Differences can also be tagged:
   - *baseline unstable*: tsgo itself didn't agree across runs.
   - *gone in Go mode*: tsrs re-run with `--checkerAssignment go --noLazyMembers --checkers 4` no longer differs.

   *Go mode unverified* means the re-run was skipped or failed. An untagged difference is the kind worth [reporting upstream](https://github.com/oxc-project/tsrs/issues).

   When all timed runs complete successfully, Doctor reports the first pair with different diagnostics, or the first pair if all match.
4. **Warns about version skew** between the TypeScript commit tsrs ports and your tsgo.
5. **Writes reports**: `--json` for CI and `--md` to paste into an issue.

Exit codes: `0` for identical diagnostics; `1` for differences or a compile that crashes or times out; `2` for a tool error, including a compiler version probe that times out before compilation. If Bun itself is terminated by a signal, the npm launcher exits with 128 plus the signal number (for example, 143 for SIGTERM on POSIX).

## Install

Requires [Bun](https://bun.sh). Supported platforms are macOS arm64 and Linux x64/arm64, the ones tsrs ships binaries for.

To run from a source checkout, use its absolute path from any directory:

```sh
bun /absolute/path/to/tsrs-doctor/bin/tsrs-doctor.js /path/to/your-project
```

## Usage

```
tsrs-doctor [dir] [options] [-- <compiler args>]
tsrs-doctor vscode [dir] [--undo]

  -p, --project <path>   tsconfig, relative to dir (default: tsconfig.json)
      --runs <n>         timed runs per compiler (default: 3)
      --tsrs <bin>       native tsrs binary (default: auto-detect)
      --baseline <bin>   baseline compiler, tsgo or tsc (default: auto-detect)
      --timeout <sec>    timeout for each version probe or compile (default: 600)
      --json <file>      full report as JSON
      --md <file>        full report as Markdown
  -- <args>              passed to both compilers, e.g. -- --checkers 4
```

Choose the configuration with Doctor’s `-p` / `--project` option before `--`. Doctor enforces that configuration after compiler passthrough (including response files), so the checked project matches the report. Compiler build mode (`-b` / `--build`) is unsupported: select an individual project to compare instead.

For a solution-style root such as `{"files":[],"references":[{"path":"./lib"}]}`, tsrs-doctor stops and prints a `-p` command for each referenced project. If the root contains only `{"references":[{"path":"./lib"}]}`, TypeScript still uses its default file selection. Run Doctor at the root to compare those files, or use `-p` to select a referenced project.

If the project keeps legacy TypeScript under `typescript` and installs the native compiler as an npm alias under `typescript7` (for example `"typescript7": "npm:typescript@7.1.0-beta"`), Doctor can use that project alias instead of the bundled compiler. A project `typescript` version 7 or later or `@typescript/native-preview` takes precedence over the alias. Use `--baseline <bin>` to choose an exact binary, including for other alias names.

### In CI

Save this workflow in the project you want to check. It checks out that project and Doctor side by side, so the project's compiler does not pick up Doctor's sources. The project install step assumes a Bun lockfile; replace it with your project's usual install command if needed.

```yaml
# .github/workflows/tsrs-doctor.yml
name: Compare TypeScript diagnostics
on: [push, pull_request]

jobs:
  compare:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          path: project
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
        working-directory: project
      - uses: actions/checkout@v4
        with:
          repository: majiayu000/tsrs-doctor
          path: doctor
      - run: bun install --frozen-lockfile
        working-directory: doctor
      - name: Compare the project
        run: bun doctor/bin/tsrs-doctor.js project --md "$GITHUB_STEP_SUMMARY"
```

The comparison writes Markdown directly to its own job-summary file. A diagnostics difference still fails the step (exit 1); an early setup error does not start a second, failing report step.

## VS Code

The TypeScript 7 extension looks for an executable named `tsgo` or `tsc` in `js/ts.tsdk.path`, and the `tsrs` package ships neither ([oxc-project/tsrs#661](https://github.com/oxc-project/tsrs/issues/661)). The documented workaround is a hand-made symlink in your home directory, redone on every machine.

```sh
bun add -d tsrs
bun /absolute/path/to/tsrs-doctor/bin/tsrs-doctor.js vscode .
```

This writes two things:

- `.vscode/tsrs-tsdk/tsgo`: a three-line `sh` script that runs `node_modules/.bin/tsrs`. It contains no absolute paths, so you can commit it and every teammate gets the tsrs from the lockfile.
- Two keys merged into `.vscode/settings.json`, keeping your comments and other settings: `"js/ts.tsdk.path": ".vscode/tsrs-tsdk"` and `"js/ts.experimental.useTsgo": true`.

It checks that the workspace tsrs binary runs before making any changes, then backs up the original settings into `.vscode/tsrs-tsdk/` (git-ignored). `bun /absolute/path/to/tsrs-doctor/bin/tsrs-doctor.js vscode . --undo` puts back the previous values of those two keys, leaves other workspace settings in place, and removes the generated files. If the SDK directory contains additional files or subdirectories, undo leaves them in place. First-time setup stops before writing if the SDK `.gitignore` has custom rules. If it needs to save existing workspace settings and `settings.json.bak` is already present without `backup.json`, move that snapshot aside and run setup again. Undo keeps a preexisting matching `.gitignore` or one edited after setup. If a settings file that existed before setup is missing, undo keeps the recovery files. Restore `.vscode/settings.json` from your preferred copy (the pre-setup snapshot is `.vscode/tsrs-tsdk/settings.json.bak`) and run undo again.

In VS Code: install `TypeScriptTeam.native-preview`, trust the workspace, accept the prompt to use the workspace version, then run "TypeScript 7: Restart Server".

## Example results

| project | config | tsgo | tsrs | speed | memory | diagnostics |
|---|---|---|---|---|---|---|
| [type-fest](examples/type-fest.md) | `tsconfig.json` | 7.17s / 7562 MiB | 2.29s / 1881 MiB | 3.1× | 4.0× | identical (0) |
| [hono](examples/hono-pinned.md) | `tsconfig.spec.json` | 0.10s / 196 MiB | 0.05s / 94 MiB | 1.8× | 2.1× | identical (6) |
| [ky](examples/ky.md) | `tsconfig.json` | 0.06s / 67 MiB | 0.03s / 42 MiB | 1.9× | 1.6× | identical (0) |

Measured on an Apple Silicon Mac, 2026-10-22, against `typescript@7.1.0-dev.20260930.4`, the nightly tsrs 0.18.0 ports.

hono shows why the version check matters. Its own `@typescript/native-preview@7.0.0-dev.20260210` [disagrees with tsrs on 3 diagnostics](examples/hono.md). Against the matching 7.1 nightly the diagnostics are identical, so all 3 come from TypeScript changes between the two nightlies, not from tsrs. Two of them are a 7.1 regression ([microsoft/TypeScript#64431](https://github.com/microsoft/TypeScript/issues/64431), first reported against tsrs as oxc-project/tsrs#664) that tsrs faithfully ports.

## License

MIT
