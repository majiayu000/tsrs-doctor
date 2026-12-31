#!/usr/bin/env bun
// tsrs-doctor: compare tsgo/tsc with tsrs on your own repository, and set up VS Code.

import { parse as parseJsonc, printParseErrorCode, type ParseError } from "jsonc-parser";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  alignDiagnostics,
  formatDiagnostic,
  goneInGoMode,
  hasDifferences,
  isUnstable,
  createDiagnosticParser,
  unstableKeys,
  type Diagnostic,
  type Alignment,
  type Side,
} from "./diagnostics.ts";
import { renderMarkdown, renderTerminal, differenceCount, type Measure, type Report } from "./report.ts";
import { DoctorError, resolveBaseline, resolveTsrs, tsVersionOf } from "./resolve.ts";
import { regularReportPair, writeReportPair } from "./report-files.ts";
import { crashReason, runOnce, stats, type RunResult } from "./run.ts";
import { setupVscode, undoVscode } from "./vscode.ts";

const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version as string;
export const GO_MODE_ARGS = ["--checkerAssignment", "go", "--noLazyMembers", "--checkers", "4"];

const HELP = `tsrs-doctor ${VERSION}: can this repo switch to tsrs?

Usage
  tsrs-doctor [dir] [options] [-- <compiler args>]
  tsrs-doctor vscode [dir] [--undo]

Compare options
  -p, --project <path>   tsconfig, relative to dir (default: tsconfig.json)
      --runs <n>         timed runs per compiler, median reported (default: 3)
      --tsrs <bin>       native tsrs binary (default: auto-detect)
      --baseline <bin>   baseline compiler, tsgo or tsc (default: auto-detect)
      --timeout <sec>    timeout for each version probe or compile (default: 600)
      --json <file>      write the full report as JSON
      --md <file>        write the full report as Markdown
  -- <args>              passed to both compilers, e.g. -- --checkers 4

Exit codes: 0 identical diagnostics; 1 differences or a compile crash/timeout;
2 tool error (including a version probe timeout before compilation).`;

function log(s: string) {
  console.error(s);
}

async function compare(dir: string, values: Record<string, string | boolean | undefined>, passthrough: string[]) {
  for (const option of ["project", "baseline", "tsrs", "json", "md"]) {
    if (values[option] === "") throw new DoctorError(`--${option} requires a non-empty path`);
  }
  if (typeof values.json === "string" && typeof values.md === "string" &&
      sameReportDestination(values.json, values.md)) {
    throw new DoctorError("--json and --md must use different output paths");
  }
  // The native compilers accept a later -p/--project and silently replace
  // this tool's validated config, leaving the report pointed at the wrong project.
  if (passthrough.some((arg) => /^--?(?:p|project)(?:=|$)/i.test(arg))) {
    throw new DoctorError("choose the project with -p/--project before --, not in compiler passthrough arguments");
  }
  const buildModeError = "compiler build mode (-b/--build) cannot compare a single project; select a project with -p/--project before --";
  if (passthrough.some((arg) => /^--?(?:b|build)(?:=|$)/i.test(arg))) throw new DoctorError(buildModeError);
  const projectDir = resolve(dir);
  // An explicitly named response file that cannot exist as a readable file
  // prevents either compiler from reaching the project. TS5083 also appears
  // for genuine project errors (e.g. missing extends), so do not reject that
  // diagnostic indiscriminately. Only a leading run of @files is unambiguous:
  // a later @token may be a value consumed by an earlier compiler option.
  // Nested response contents and subsequent arguments remain compiler-owned.
  for (const arg of passthrough) {
    if (!arg.startsWith("@")) break;
    const path = resolve(projectDir, arg.slice(1));
    let missing: boolean;
    try {
      const entry = statSync(path, { throwIfNoEntry: false });
      missing = !entry || entry.isDirectory();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!code) throw error;
      throw new DoctorError(`cannot read compiler response file: ${path} (${code})`);
    }
    if (missing) throw new DoctorError(`cannot read compiler response file: ${path} (missing or directory)`);
  }
  const project = (values.project as string | undefined) ?? "tsconfig.json";
  const projectPath = resolve(projectDir, project);
  const tsconfig = existsSync(projectPath) && statSync(projectPath).isDirectory() ? join(project, "tsconfig.json") : project;
  const tsconfigPath = resolve(projectDir, tsconfig);
  if (!existsSync(tsconfigPath)) throw new DoctorError(`tsconfig not found: ${tsconfigPath}`);
  // Opening a report replaces its contents. A symlink or hard link can name
  // the selected config even when the input and output spellings differ.
  for (const option of ["json", "md"] as const) {
    const output = values[option];
    if (typeof output === "string" && sameReportDestination(output, tsconfigPath)) {
      throw new DoctorError(`--${option} report would overwrite the selected tsconfig: ${tsconfigPath}`);
    }
    for (const compiler of ["baseline", "tsrs"] as const) {
      const binary = values[compiler];
      if (typeof output === "string" && typeof binary === "string" && sameReportDestination(output, resolve(binary))) {
        throw new DoctorError(`--${option} report would overwrite the --${compiler} compiler: ${binary}`);
      }
    }
  }
  rejectSolutionConfig(tsconfigPath, tsconfig, dir);
  const runs = positiveInt(values.runs as string | undefined, 3, "--runs");
  const timeout = positiveInt(values.timeout as string | undefined, 600, "--timeout");

  const [baseline, tsrs] = await Promise.all([
    resolveBaseline(projectDir, values.baseline as string | undefined, timeout),
    resolveTsrs(projectDir, values.tsrs as string | undefined, timeout),
  ]);
  const warnings: string[] = [];
  const portedVersion = tsVersionOf(tsrs.version);
  const baselineVersion = tsVersionOf(baseline.version);
  if (baseline.legacy) {
    warnings.push(`Baseline is TypeScript ${baselineVersion}; tsrs ports TypeScript 7, so many differences are by design. Install typescript@7 for a parity check.`);
  } else if (portedVersion && baselineVersion && portedVersion !== baselineVersion) {
    warnings.push(`tsrs ports TypeScript ${portedVersion} but the baseline is ${baselineVersion}; some differences may come from TypeScript itself.`);
  }

  // Enforce the selected project even when a response file in passthrough
  // contains -p, and keep the comparison no-emit and line-oriented.
  // Compiler timing/statistics are not type diagnostics. Override even when
  // enabled through an inherited tsconfig; Doctor measures time and RSS itself.
  // File inventory and module resolution traces are also not diagnostics, even when inherited.
  const args = [...passthrough, "-p", tsconfig, "--noEmit", "--pretty", "false", "--diagnostics", "false", "--extendedDiagnostics", "false", "--listFiles", "false", "--explainFiles", "false", "--traceResolution", "false"];
  // A file-list-only run does not type-check, and the listed paths would be
  // misclassified as diagnostics. This command-line option may also be set
  // inside a response file. Override it after any such argument.
  if (passthrough.some((arg) => /^--?listFilesOnly(?:=|$)/i.test(arg) || arg.startsWith("@"))) {
    args.push("--listFilesOnly", "false");
  }
  // Watch mode is not a one-shot compiler run: it can block until timeout
  // and emits watch status lines instead of a plain diagnostic stream.
  // Response files can also enable watch, so override it after their options.
  if (passthrough.some((arg) => /^--?(?:w|watch)(?:=|$)/i.test(arg) || arg.startsWith("@"))) {
    args.push("--watch", "false");
  }
  // These command modes print metadata or (for --init) write a new config
  // instead of checking the selected project. Response files can hide them.
  if (passthrough.some((arg) => /^--?(?:h|help|\?|v|version|all|showConfig|init)(?:=|$)/i.test(arg) || arg.startsWith("@"))) {
    args.push("--help", "false", "--all", "false", "--version", "false", "--showConfig", "false", "--init", "false");
  }
  // Type checking is required for a diagnostics comparison, including when
  // noCheck was inherited or supplied in a response file. TS versions before
  // 5.6 do not recognize this option, so keep legacy and unknown baselines compatible.
  const [baselineMajor, baselineMinor] = baselineVersion?.split(".").map(Number) ?? [];
  if (baselineMajor !== undefined &&
      (baselineMajor > 5 || (baselineMajor === 5 && baselineMinor !== undefined && baselineMinor >= 6))) {
    args.push("--noCheck", "false");
  }
  const results: { baseline: RunResult[]; tsrs: RunResult[] } = { baseline: [], tsrs: [] };
  for (let i = 0; i < runs; i++) {
    for (const [key, c] of [["baseline", baseline], ["tsrs", tsrs]] as const) {
      log(`run ${i + 1}/${runs}: ${c.name}…`);
      const run = await runOnce(c.bin, args, projectDir, timeout);
      // The compiler expands @files, including nested ones. A rejected invocation
      // can stop before type checking; matching argument errors do not prove parity.
      const invalid = passthrough.length ? rejectedCompilerArgument(run) : undefined;
      if (invalid) throw new DoctorError(`${c.name} rejected compiler arguments: ${invalid}`);
      results[key].push(run);
    }
  }

  const crashes: Report["crashes"] = [];
  for (const [key, c] of [["baseline", baseline], ["tsrs", tsrs]] as const) {
    // The report retains only the first failing sample for each compiler.
    // Once found, later samples need not scan their potentially large stderr.
    for (const run of results[key]) {
      const reason = crashReason(run);
      if (!reason) continue;
      crashes.push({ compiler: c.name, reason, stderrTail: crashTail(run) });
      break;
    }
  }

  const parseOutput = createDiagnosticParser(projectDir);
  const parse = (r: RunResult) => parseOutput(r.stdout);
  // Identical compiler output is parsed once into a shared read-only array.
  // Here both inputs are parser-produced, so identity proves exact parity
  // without allocating diagnostic location groups for every timed pair.
  const alignParsed = (b: Diagnostic[], t: Diagnostic[]): Alignment => b === t
    ? { same: b.length, missing: [], extra: [], changed: [] }
    : alignDiagnostics(b, t);
  const baseRuns = results.baseline.map(parse);
  let selectedRun = 0;
  let tsrsDiags = parse(results.tsrs[0]!);
  let align = alignParsed(baseRuns[0]!, tsrsDiags);
  const unstable = unstableKeys(baseRuns);
  const timedRunsSucceeded = crashes.length === 0;
  // An identical first pair does not establish parity when a later
  // compilation reports a different set. Keep the first differing pair
  // (not a union of diagnostics from different runs), so counts, instability
  // tags and the Go-mode comparison all refer to the same sample.
  if (timedRunsSucceeded && !hasDifferences(align)) {
    for (let i = 1; i < runs; i++) {
      const later = parse(results.tsrs[i]!);
      const comparison = alignParsed(baseRuns[i]!, later);
      if (!hasDifferences(comparison)) continue;
      selectedRun = i;
      tsrsDiags = later;
      align = comparison;
      warnings.push(`Diagnostic comparison uses timed run ${i + 1} of ${runs} (first differing pair).`);
      break;
    }
  }

  let goModeArgs: string[] | null = null;
  let gone: ReturnType<typeof goneInGoMode> | null = null;
  if (hasDifferences(align) && timedRunsSucceeded) {
    goModeArgs = [...GO_MODE_ARGS];
    log(`differences found; re-running tsrs ${goModeArgs.join(" ")}…`);
    const goRun = await runOnce(tsrs.bin, [...args, ...goModeArgs], projectDir, timeout);
    // Older or custom tsrs binaries may not support Doctor's Go-mode flags.
    // A command-line error is not evidence that a project diagnostic disappeared.
    const invalid = rejectedCompilerArgument(goRun);
    const reason = crashReason(goRun) ?? (invalid && `rejected compiler arguments: ${invalid}`);
    if (reason) {
      crashes.push({ compiler: "tsrs (Go mode)", reason, stderrTail: crashTail(goRun) });
    } else {
      gone = goneInGoMode(alignParsed(baseRuns[selectedRun]!, parse(goRun)), align.changed);
    }
  }

  const entry = (d: Diagnostic, side: Side, changedTo?: Diagnostic) => ({
    text: formatDiagnostic(d),
    unstableInBaseline: isUnstable(d, unstable),
    goneInGoMode: gone ? gone(d, side, changedTo) : null,
  });

  const measure = (rs: RunResult[]): Measure => ({
    wallMs: stats(rs.map((r) => r.wallMs)),
    cpuMs: stats(rs.map((r) => r.cpuMs)),
    maxRssBytes: stats(rs.map((r) => r.maxRssBytes)),
  });
  const perf =
    timedRunsSucceeded
      ? (() => {
          const b = measure(results.baseline);
          const t = measure(results.tsrs);
          return { baseline: b, tsrs: t, speedup: b.wallMs.median / t.wallMs.median, memoryRatio: b.maxRssBytes.median / t.maxRssBytes.median };
        })()
      : null;

  const report: Report = {
    schemaVersion: 1,
    tool: `tsrs-doctor ${VERSION}`,
    date: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}, ${navigator.hardwareConcurrency} cores`,
    projectDir,
    tsconfig,
    args,
    runs,
    baseline,
    tsrs,
    warnings,
    crashes,
    perf,
    diagnostics: {
      baselineCount: baseRuns[selectedRun]!.length,
      tsrsCount: tsrsDiags.length,
      same: align.same,
      missing: align.missing.map((d) => entry(d, "missing")),
      extra: align.extra.map((d) => entry(d, "extra")),
      changed: align.changed.map((c) => ({
        ...entry(c.baseline, "changed", c.tsrs),
        text: formatDiagnostic(c.tsrs),
        baselineText: formatDiagnostic(c.baseline),
      })),
      goModeArgs,
    },
  };

  console.log(renderTerminal(report));
  if (typeof values.json === "string" && typeof values.md === "string" && regularReportPair(values.json, values.md)) {
    writeReportPair(values.json, JSON.stringify(report, null, 2) + "\n", values.md, renderMarkdown(report));
  } else {
    if (values.json) writeReport("json", values.json as string, JSON.stringify(report, null, 2) + "\n");
    if (values.md) writeReport("md", values.md as string, renderMarkdown(report));
  }
  return crashes.length || differenceCount(report) ? 1 : 0;
}

function sameReportDestination(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    const left = statSync(a, { bigint: true });
    const right = statSync(b, { bigint: true });
    if (left.dev === right.dev && left.ino === right.ino) return true;
  } catch {
    // New reports may not exist yet.
  }
  if (basename(a) !== basename(b)) return false;
  try {
    // Use raw parent paths; lexical normalization changes `..` across symlinks.
    const left = statSync(dirname(a), { bigint: true });
    const right = statSync(dirname(b), { bigint: true });
    return left.dev === right.dev && left.ino === right.ino;
  } catch {
    return false; // Preserve the normal write error for an unavailable parent.
  }
}

function writeReport(option: "json" | "md", path: string, contents: string): void {
  try {
    writeFileSync(path, contents);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (!code) throw error;
    throw new DoctorError(`cannot write --${option} report: ${path} (${code})`);
  }
}

function rejectedCompilerArgument(run: RunResult): string | undefined {
  if (run.exitCode !== 1 && run.exitCode !== 2) return undefined;
  // Match only global argument diagnostics, including an unterminated quote
  // (TS6045) or a config-only option (TS6064/TS6230) in a response file.
  // File-located diagnostics may still be real project evidence.
  return /(?:^|[\r\n])(error TS(?:502[35]|5042|604[456]|6064|6230|6369):[^\r\n]*)/.exec(run.stdout)?.[1];
}

function crashTail(run: RunResult): string {
  return tail(run.stderr.trim() ? run.stderr : run.stdout);
}

function tail(s: string, lines = 20): string {
  const trimmed = s.trimEnd();
  // A crash can emit a large trace; locate the last physical lines before
  // splitting, rather than materializing an array for the entire output.
  let start = 0;
  let remaining = lines;
  for (let i = trimmed.length - 1; i >= 0; i--) {
    const code = trimmed.charCodeAt(i);
    if (code !== 10 && code !== 13) continue;
    if (--remaining === 0) {
      start = i + 1;
      break;
    }
    if (code === 10 && trimmed.charCodeAt(i - 1) === 13) i--;
  }
  return trimmed.slice(start).split(/\r\n?|\n/).join("\n");
}

function positiveInt(v: string | undefined, def: number, flag: string): number {
  if (v === undefined) return def;
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1) throw new DoctorError(`${flag} must be a positive safe integer, got "${v}"`);
  // Bun's subprocess timer can wrap at the signed 32-bit millisecond boundary.
  const maxTimeoutSeconds = Math.floor(0x7fff_ffff / 1000);
  if (flag === "--timeout" && n > maxTimeoutSeconds) {
    throw new DoctorError(`--timeout must be at most ${maxTimeoutSeconds} seconds`);
  }
  return n;
}

function quoteHintArgument(value: string): string {
  // The CLI would read a leading dash as an option.
  if (value.startsWith("-")) value = `./${value}`;
  if (/^[a-zA-Z0-9_./:-]+$/.test(value) || process.platform === "win32") return value;
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

// Resolve only explicit local extends paths for this preflight heuristic.
type SelectorState = "nonempty" | "empty" | "absent" | "unknown";
function inheritedSelector(
  config: Record<string, unknown>, path: string, seen: Set<string>, key: "files" | "include",
  absent = new Set<string>(),
): SelectorState {
  const selector = config[key];
  if (selector !== undefined) {
    return Array.isArray(selector) ? (selector.length ? "nonempty" : "empty") : "unknown";
  }
  if (config.extends === undefined) return "absent";
  if (seen.has(path) || seen.size >= 64) return "unknown";
  // An absent result proves the traversed subtree had no selector or
  // unresolved/cyclic edge. Cache only that result, and keep the depth
  // budget in the key so a shallow lookup cannot mask a deeper cutoff.
  const memoKey = `${seen.size}:${path}`;
  if (absent.has(memoKey)) return "absent";
  const next = new Set(seen).add(path);
  const bases = Array.isArray(config.extends) ? config.extends : [config.extends];
  // In an extends array, later bases override earlier selectors.
  for (let i = bases.length - 1; i >= 0; i--) {
    const base = bases[i];
    if (typeof base !== "string" || !(isAbsolute(base) || /^\.\.?[\\/]/.test(base))) return "unknown";
    const local = resolve(dirname(path), base);
    let file = local;
    try {
      const entry = statSync(file, { throwIfNoEntry: false });
      if (!entry?.isFile()) {
        // TypeScript tries the .json suffix when the local name is not a file
        // (including directories), but not when .json was specified explicitly.
        if (file.endsWith(".json") || (entry && !entry.isDirectory())) return "unknown";
        file += ".json";
        if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return "unknown";
      }
      const errors: ParseError[] = [];
      const parsed = parseJsonc(readFileSync(file, "utf8").replace(/^\uFEFF/, ""), errors, { allowTrailingComma: true });
      if (errors.length || parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return "unknown";
      const state = inheritedSelector(parsed, file, next, key, absent);
      if (state !== "absent") return state;
    } catch {
      return "unknown";
    }
  }
  absent.add(memoKey);
  return "absent";
}

/** A solution-style tsconfig checks no files, which would report a misleading "identical". */
function rejectSolutionConfig(tsconfigPath: string, tsconfig: string, dir: string): void {
  const errors: ParseError[] = [];
  let contents: string;
  try {
    contents = readFileSync(tsconfigPath, "utf8").replace(/^\uFEFF/, "");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new DoctorError(`cannot read tsconfig file: ${tsconfigPath}${code ? ` (${code})` : ""}`);
  }
  const config = parseJsonc(contents, errors, { allowTrailingComma: true });
  const error = errors[0];
  if (error) throw new DoctorError(`${tsconfigPath}: invalid JSONC (${printParseErrorCode(error.error)} at offset ${error.offset})`);
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    throw new DoctorError(`${tsconfigPath}: expected a JSON object at the top level`);
  }
  const hasIncludes = Array.isArray(config.include) ? config.include.length > 0 : Boolean(config.include);
  if (!Array.isArray(config.references) || hasIncludes) return;
  // Without extends, an empty reference list does not suppress the
  // compiler's TS18002 empty-files diagnostic. Let both compilers report it.
  // Keep the preflight for extending configurations: the compilers may
  // otherwise accept an inherited zero-file config without diagnostics.
  if (config.references.length === 0 && config.extends === undefined) return;
  const explicitEmptyFiles = Array.isArray(config.files) && config.files.length === 0;
  // Local inherited include selectors can keep sources in a files: [] config.
  // Do not treat unresolved/package configs as positive evidence of sources.
  if (explicitEmptyFiles && config.include === undefined &&
      inheritedSelector(config, tsconfigPath, new Set(), "include") === "nonempty") return;
  // Without extends or files, an explicit empty include disables the default **/*.
  const noImplicitFiles = config.files === undefined && config.extends === undefined &&
    Array.isArray(config.include) && config.include.length === 0 && config.references.length > 0;
  // Local extends may also supply files/include independently. Reject only
  // when both effective selectors are known and at least one is explicitly
  // empty; absent selectors alone imply the compiler's default **/*.
  const inheritedEmpty = (() => {
    if (config.files !== undefined || config.extends === undefined || config.references.length === 0) return false;
    const files = inheritedSelector(config, tsconfigPath, new Set(), "files");
    const include = inheritedSelector(config, tsconfigPath, new Set(), "include");
    return (files === "empty" || include === "empty") &&
      (files === "empty" || files === "absent") && (include === "empty" || include === "absent");
  })();
  if (!explicitEmptyFiles && !noImplicitFiles && !inheritedEmpty) return;
  const base = dirname(tsconfig);
  const refs = config.references
    .map((r: { path?: unknown } | null) => r?.path)
    .filter((p: unknown): p is string => typeof p === "string" && p.trim() !== "")
    .map((p: string) => `  tsrs-doctor ${dir === "." ? "" : quoteHintArgument(dir) + " "}-p ${quoteHintArgument(isAbsolute(p) ? p : join(base, p))}`);
  const hint = refs.length ? `Run one of:\n${refs.join("\n")}` : "Pass a project that contains source files with -p.";
  throw new DoctorError(`${tsconfig} only lists project references, so it type-checks no files. ${hint}`);
}

export async function main(argv: string[]): Promise<number> {
  const dashdash = argv.indexOf("--");
  const own = dashdash >= 0 ? argv.slice(0, dashdash) : argv;
  const passthrough = dashdash >= 0 ? argv.slice(dashdash + 1) : [];
  const { values, positionals, tokens } = parseArgs({
    args: own,
    allowPositionals: true,
    tokens: true,
    options: {
      project: { type: "string", short: "p" },
      runs: { type: "string" },
      tsrs: { type: "string" },
      baseline: { type: "string" },
      timeout: { type: "string" },
      json: { type: "string" },
      md: { type: "string" },
      undo: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (values.version) {
    console.log(VERSION);
    return 0;
  }
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option" || token.value === undefined) continue;
    if (seen.has(token.name)) throw new DoctorError(`--${token.name} may only be specified once`);
    seen.add(token.name);
  }
  if (positionals[0] === "vscode") {
    if (positionals.length > 2 || passthrough.length || Object.keys(values).some((key) => key !== "undo")) {
      throw new DoctorError("Usage: tsrs-doctor vscode [dir] [--undo]");
    }
    if (positionals[1] === "") throw new DoctorError("directory argument must not be empty");
    const root = resolve(positionals[1] ?? ".");
    if (values.undo) undoVscode(root);
    else setupVscode(root);
    return 0;
  }
  if (positionals.length > 1) throw new DoctorError(`unexpected arguments: ${positionals.slice(1).join(" ")}`);
  if (values.undo) throw new DoctorError("--undo only applies to `tsrs-doctor vscode`");
  if (positionals[0] === "") throw new DoctorError("directory argument must not be empty");
  return compare(positionals[0] ?? ".", values, passthrough);
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    if (e instanceof DoctorError || (e as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) {
      log(`tsrs-doctor: ${(e as Error).message}`);
      process.exitCode = 2;
    } else {
      console.error(e);
      process.exitCode = 2;
    }
  }
}
