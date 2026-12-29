// End-to-end: run the CLI against small fixture projects with the bundled tsrs and tsgo.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CLI = resolve(import.meta.dir, "..", "src", "cli.ts");
let dir: string;

function project(name: string, files: Record<string, string>): string {
  const p = join(dir, name);
  mkdirSync(join(p, "src"), { recursive: true });
  writeFileSync(
    join(p, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, target: "es2022", module: "preserve", types: [] }, include: ["src"] }),
  );
  for (const [f, src] of Object.entries(files)) writeFileSync(join(p, "src", f), src);
  return p;
}

function run(args: string[]) {
  const r = Bun.spawnSync([process.execPath, CLI, ...args], { stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "tsrs-doctor-cli-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("cli", () => {
  test.skipIf(process.platform === "win32")("Markdown report keeps pipes in project filenames inside their cells", () => {
    const p = project("report-pipe", { "a.ts": "export {};\n" });
    const config = "demo tsconfig|variant.json";
    writeFileSync(join(p, config), readFileSync(join(p, "tsconfig.json")));
    const md = join(p, "report.md");
    const json = join(p, "report.json");
    const r = run([p, "-p", config, "--runs", "1", "--md", md, "--json", json]);
    expect(r.code).toBe(0);
    const markdown = readFileSync(md, "utf8");
    expect(r.out).toContain("args: -p 'demo tsconfig|variant.json' --noEmit --pretty false");
    expect(markdown).toContain("| project | `demo tsconfig\\|variant.json` |");
    expect(markdown).toContain("| command | `<compiler> -p 'demo tsconfig\\|variant.json' --noEmit --pretty false --diagnostics false --extendedDiagnostics false --listFiles false --explainFiles false --traceResolution false --noCheck false` |");
    const report = JSON.parse(readFileSync(json, "utf8"));
    expect(report.tsconfig).toBe(config);
    expect(report.args).toEqual(["-p", config, "--noEmit", "--pretty", "false", "--diagnostics", "false", "--extendedDiagnostics", "false", "--listFiles", "false", "--explainFiles", "false", "--traceResolution", "false", "--noCheck", "false"]);
  });

  test("Markdown report keeps backticks in the project path and command code spans", () => {
    const p = project("report-backticks", { "a.ts": "export {};\n" });
    const config = "`demo ``variant.json";
    writeFileSync(join(p, config), readFileSync(join(p, "tsconfig.json")));
    const md = join(p, "report.md");
    const json = join(p, "report.json");
    const r = run([p, "-p", config, "--runs", "1", "--md", md, "--json", json]);
    expect(r.code).toBe(0);
    const markdown = readFileSync(md, "utf8");
    expect(markdown).toContain("| project | ``` `demo ``variant.json ``` |");
    expect(markdown).toContain("| command | ```<compiler> -p '`demo ``variant.json' --noEmit --pretty false --diagnostics false --extendedDiagnostics false --listFiles false --explainFiles false --traceResolution false --noCheck false``` |");
    const report = JSON.parse(readFileSync(json, "utf8"));
    expect(report.tsconfig).toBe(config);
    expect(report.args).toEqual(["-p", config, "--noEmit", "--pretty", "false", "--diagnostics", "false", "--extendedDiagnostics", "false", "--listFiles", "false", "--explainFiles", "false", "--traceResolution", "false", "--noCheck", "false"]);
  });

  test("identical diagnostics exit 0 and write JSON and Markdown", () => {
    const p = project("errors", { "a.ts": `const x: number = "s";\nexport function f(a) { return a; }\n` });
    const json = join(dir, "r.json");
    const md = join(dir, "r.md");
    const r = run([p, "--runs", "2", "--json", json, "--md", md]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("identical diagnostics");
    const report = JSON.parse(readFileSync(json, "utf8"));
    expect(report.schemaVersion).toBe(1);
    expect(report.diagnostics).toMatchObject({ baselineCount: 2, tsrsCount: 2, same: 2 });
    expect(report.perf.tsrs.maxRssBytes.median).toBeGreaterThan(1024 * 1024);
    expect(report.perf.speedup).toBeGreaterThan(0);
    const mdText = readFileSync(md, "utf8");
    expect(mdText).toContain("## Performance");
    expect(mdText).toContain("Project settings and compiler arguments control incremental caching.");
    expect(mdText).not.toContain("no incremental cache");
    expect(mdText).toMatch(/img\.shields\.io\/badge\/tsrs-(?:[\d.]+%C3%97%20(?:faster|slower)|same%20speed)/);
  });

  test("comparison stays no-emit when passthrough requests emission", () => {
    const p = project("no-emit-passthrough", { "a.ts": "export const value = 1;\n" });
    for (const args of [[], ["--noEmit", "false"], ["--NOEMIT", "false"]]) {
      const r = run([p, "--runs", "1", "--", ...args]);
      expect(r.code).toBe(0);
      expect(existsSync(join(p, "src", "a.js"))).toBe(false);
    }
  });

  test("pretty passthrough cannot turn source excerpts into diagnostics", () => {
    const p = project("pretty-passthrough", { "a.ts": 'const x: number = "s";\n' });
    const json = join(p, "report.json");
    for (const args of [[], ["--pretty", "true"], ["--Pretty", "true"], ["--pretty", "false"]]) {
      const r = run([p, "--runs", "1", "--json", json, "--", ...args]);
      expect(r.code).toBe(0);
      const report = JSON.parse(readFileSync(json, "utf8"));
      expect(report.diagnostics).toMatchObject({ baselineCount: 1, tsrsCount: 1, same: 1, missing: [], extra: [], changed: [] });
    }
  });

  for (const option of ["json", "md"]) {
    test(`reports a missing --${option} output directory without a stack trace`, () => {
      const p = project(`output-error-${option}`, { "a.ts": "export {};" });
      const dest = join(dir, "missing", "report." + option);
      const r = run([p, "--runs", "1", "--" + option, dest]);
      expect(r.code).toBe(2);
      expect(r.err).toContain(`tsrs-doctor: cannot write --${option} report: ${dest} (ENOENT)`);
      expect(r.err).not.toMatch(/\n\s+at /);
    });
  }

  test("a baseline that disagrees is reported as differences, exit 1", () => {
    // A fake baseline that reports a different diagnostic than tsrs.
    const p = project("diff", { "a.ts": `export function f(a) { return a; }\n` });
    const fake = join(dir, "fake-baseline.sh");
    writeFileSync(fake, `#!/bin/sh\nif [ "$1" = --version ]; then echo "Version 7.1.0-dev.20260930.4"; exit 0; fi\necho "src/a.ts(1,9): error TS9999: made up."\nexit 2\n`, { mode: 0o755 });
    const r = run([p, "--runs", "1", "--baseline", fake]);
    expect(r.code).toBe(1);
    expect(r.out).toContain("missing in tsrs 1, extra in tsrs 1");
    expect(r.out).toContain("- src/a.ts(1,9): error TS9999: made up.");
    expect(r.out).toContain("+ src/a.ts(1,19): error TS7006");
  });

  test("a crashing compiler is reported, exit 1", () => {
    const p = project("crash", { "a.ts": `export {};\n` });
    const fake = join(dir, "crash.sh");
    writeFileSync(fake, `#!/bin/sh\nif [ "$1" = --version ]; then echo "Version 7.1.0-dev.20260930.4"; exit 0; fi\necho "thread main panicked at checker.rs" >&2\nexit 101\n`, { mode: 0o755 });
    const reportPath = join(p, "report.md");
    const r = run([p, "--runs", "1", "--tsrs", fake, "--md", reportPath]);
    expect(r.code).toBe(1);
    expect(r.out).toContain("CRASH tsrs: exit code 101");
    const headline = "tsrs: diagnostic comparison incomplete (compiler run failed)";
    const markdown = readFileSync(reportPath, "utf8");
    for (const output of [r.out, markdown]) {
      expect(output).toContain(headline);
      expect(output).not.toContain("identical diagnostics");
    }
  });

  test("a timed-out compile is reported, exit 1", () => {
    const p = project("compile-timeout", { "a.ts": "export {};\n" });
    const slow = join(dir, "slow-compile.sh");
    const good = join(dir, "fast-compile.sh");
    const probe = '#!/bin/sh\nif [ "$1" = --version ]; then echo "Version 7.1.2"; exit 0; fi\n';
    writeFileSync(slow, probe + "exec sleep 3\n", { mode: 0o755 });
    writeFileSync(good, probe + "exit 0\n", { mode: 0o755 });
    const r = run([p, "--runs", "1", "--timeout", "1", "--baseline", good, "--tsrs", slow]);
    expect(r.code).toBe(1);
    expect(r.out).toContain("CRASH tsrs: timed out");
  });

  test("reports malformed project JSONC before making a solution suggestion", () => {
    const p = project("malformed-config", { "a.ts": "export {};\n" });
    const config = join(p, "tsconfig.json");
    writeFileSync(config, '{ "files": [], "references": [{ "path": "./lib" }], "broken": }');
    const r = run([p]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(config + ": invalid JSONC");
    expect(r.err).not.toContain("only lists project references");
    expect(r.out).toBe("");

    writeFileSync(config, '\uFEFF{ // valid JSONC\n "include": ["src"], }');
    const valid = run([p, "--runs", "1"]);
    expect(valid.code).toBe(0);
    expect(valid.out).toContain("identical diagnostics");
  });

  test("a solution-style tsconfig is an error that lists the referenced projects", () => {
    const p = join(dir, "solution");
    project("solution/packages/a", { "a.ts": `export const x: number = "s";\n` });
    writeFileSync(join(p, "tsconfig.json"), `{ "files": [], "references": [{ "path": "./packages/a" }, { "path": "./tsconfig.lib.json" }] }`);
    const r = run([p]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(`-p packages/a`);
    expect(r.err).toContain(`-p tsconfig.lib.json`);

    // Run the suggested directory, not an explicit tsconfig path substituted by the test.
    const command = r.err.match(/^  tsrs-doctor (.+) -p (packages\/a)$/m);
    expect(command).not.toBeNull();
    const json = join(dir, "referenced.json");
    const referenced = run([command![1]!, "-p", command![2]!, "--runs", "1", "--json", json]);
    expect(referenced.code).toBe(0);
    expect(referenced.out).toContain("identical diagnostics");
    const report = JSON.parse(readFileSync(json, "utf8"));
    expect(report.diagnostics).toMatchObject({ baselineCount: 1, tsrsCount: 1, same: 1 });
  });

  test("project accepts relative and absolute directories as well as explicit config files", () => {
    const p = project("directory", { "a.ts": "export {};\n" });
    for (const config of [".", "./", p, join(p, "tsconfig.json")]) {
      const r = run([p, "-p", config, "--runs", "1"]);
      expect(r.code).toBe(0);
      expect(r.out).toContain("identical diagnostics");
    }
  });

  test("a solution-style directory resolves suggestions relative to its config", () => {
    const p = join(dir, "nested-solution");
    const solution = join(p, "packages", "solution");
    mkdirSync(solution, { recursive: true });
    writeFileSync(join(solution, "tsconfig.json"), `{ "files": [], "references": [{ "path": "../a" }] }`);
    const r = run([p, "-p", "packages/solution"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("-p packages/a");
  });

  test("recognizes a references-only config with empty include and no files", () => {
    const p = project("solution-implicit-files", { "a.ts": "export {};\n" });
    const config = join(p, "tsconfig.json");
    const missing = join(p, "no-such-baseline");
    const references = [{ path: "./lib" }];
    writeFileSync(config, JSON.stringify({ include: [], references }));
    const result = run([p, "--baseline", missing]);
    expect(result.code).toBe(2);
    expect(result.out).toBe("");
    expect(result.err).toContain("-p lib");

    writeFileSync(join(p, "base.json"), JSON.stringify({ files: ["src/a.ts"] }));
    for (const valid of [
      { references },
      { include: [], references, extends: "./base.json" },
      { include: [], references, files: ["src/a.ts"] },
    ]) {
      writeFileSync(config, JSON.stringify(valid));
      const control = run([p, "--baseline", missing]);
      expect(control.code).toBe(2);
      expect(control.err).toContain(missing);
      expect(control.err).not.toContain("-p lib");
    }
  });

  test("solution hints keep absolute project references absolute", () => {
    const p = join(dir, "absolute-reference");
    const solution = join(p, "nested");
    const referenced = project("referenced-external", { "a.ts": "export {};\n" });
    mkdirSync(solution, { recursive: true });
    writeFileSync(join(solution, "tsconfig.json"), JSON.stringify({
      files: [], references: [{ path: referenced }, { path: "./local" }],
    }));
    const hint = run([p, "-p", "nested"]);
    expect(hint.code).toBe(2);
    expect(hint.err.split("\n")).toContain(`  tsrs-doctor ${p} -p ${referenced}`);
    expect(hint.err.split("\n")).toContain(`  tsrs-doctor ${p} -p ${join("nested", "local")}`);
    const suggestion = hint.err.split("\n").find((line) => line.includes(referenced))!;
    const projectArg = suggestion.split(" -p ")[1]!;
    expect(run([p, "-p", projectArg, "--runs", "1"]).code).toBe(0);
  });

  test.skipIf(process.platform === "win32")("solution hints preserve spaces and apostrophes in project arguments", () => {
    const p = join(dir, "workspace one");
    const reference = "editor's tools";
    mkdirSync(join(p, reference), { recursive: true });
    writeFileSync(join(p, "tsconfig.json"), JSON.stringify({ files: [], references: [{ path: reference }] }));
    const hint = run([p]);
    expect(hint.code).toBe(2);
    const command = hint.err.split("\n").find((line) => line.startsWith("  tsrs-doctor "))!;
    const shell = Bun.spawnSync(["/bin/sh", "-c", 'capture() { printf "%s\\n" "$@"; }; ' + command.replace("tsrs-doctor", "capture")]);
    expect(shell.exitCode).toBe(0);
    expect(shell.stdout.toString().trimEnd().split("\n")).toEqual([p, "-p", reference]);
  });

  test("solution hints for a project directory starting with a dash can be run", () => {
    const p = join(dir, "dash-solution");
    project("dash-solution/-app", { "a.ts": "export {};\n" });
    writeFileSync(join(p, "tsconfig.json"), JSON.stringify({ files: [], references: [{ path: "./-app" }] }));
    const hint = run([p]);
    expect(hint.code).toBe(2);
    expect(hint.err.split("\n")).toContain(`  tsrs-doctor ${p} -p ./-app`);
    expect(run([p, "-p", "./-app", "--runs", "1"]).code).toBe(0);
  });

  test("a project directory without tsconfig.json is a tool error", () => {
    const p = join(dir, "no-config");
    mkdirSync(p);
    const r = run([p, "-p", "."]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(`tsconfig not found: ${join(p, "tsconfig.json")}`);
    expect(r.err).not.toContain("EISDIR");
  });

  test("the node launcher forwards arguments and the exit code", () => {
    const launcher = resolve(import.meta.dir, "..", "bin", "tsrs-doctor.js");
    const r = Bun.spawnSync(["node", launcher, "--bogus"], { stdout: "pipe", stderr: "pipe" });
    expect(r.exitCode).toBe(2);
    expect(r.stderr.toString()).toContain("tsrs-doctor:");
  });

  test.skipIf(!!Bun.spawnSync(["node", "-p", "process.versions.bun ?? ''"]).stdout.toString().trim())(
    "the node launcher explains that Bun is required when it is missing",
    () => {
      const launcher = resolve(import.meta.dir, "..", "bin", "tsrs-doctor.js");
      const node = Bun.which("node")!;
      const r = Bun.spawnSync([node, launcher], { stdout: "pipe", stderr: "pipe", env: { PATH: "/nonexistent" } });
      expect(r.exitCode).toBe(2);
      expect(r.stderr.toString()).toContain("needs Bun");
    },
  );

  test.skipIf(process.platform === "win32")("failed version probes report stdout when stderr is empty", () => {
    const p = project("version-output", { "a.ts": "export {};\n" });
    const binary = join(p, "fake-compiler");
    writeFileSync(binary, "#!/bin/sh\nprintf 'compiler setup incomplete\\n'\nexit 7\n");
    chmodSync(binary, 0o755);
    const r = run([p, "--baseline", binary]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("--version failed (exit 7): compiler setup incomplete");
    writeFileSync(binary, "#!/bin/sh\nprintf 'secondary output\\n'\nprintf 'primary diagnostic\\n' >&2\nexit 7\n");
    const control = run([p, "--baseline", binary]);
    expect(control.code).toBe(2);
    expect(control.err).toContain("--version failed (exit 7): primary diagnostic");
    expect(control.err).not.toContain("secondary output");
  });

  test("an existing but non-executable compiler is a concise tool error", () => {
    const p = project("cannot-execute", { "a.ts": "export {};\n" });
    const bad = join(dir, "not-executable.sh");
    writeFileSync(bad, "#!/bin/sh\nexit 0\n", { mode: 0o644 });
    const good = join(dir, "executable.sh");
    writeFileSync(good, '#!/bin/sh\necho "Version 7.1.0"\n', { mode: 0o755 });
    for (const [tsrs, baseline, flag] of [[bad, good, "--tsrs"], [good, bad, "--baseline"]]) {
      const r = run([p, "--runs", "1", "--tsrs", tsrs!, "--baseline", baseline!]);
      expect(r.code).toBe(2);
      expect(r.err).toContain(`tsrs-doctor: ${flag} `);
      expect(r.err).toContain("could not run --version");
      expect(r.err).not.toContain("at binaryVersion");
    }
  });

  test("tool errors exit 2", () => {
    expect(run([join(dir, "nope")]).code).toBe(2);
    expect(run([project("args", { "a.ts": "export {};\n" }), "--runs", "0"]).code).toBe(2);
    expect(run(["--bogus"]).code).toBe(2);
  });
});

test("solution guidance tolerates null and malformed reference entries", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-solution-refs-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
      files: [], references: [null, 42, {}, { path: "" }, { path: "./packages/valid" }],
    }));
    const result = Bun.spawnSync([process.execPath, resolve(import.meta.dir, "../src/cli.ts"), "."], {
      cwd: root, stdout: "pipe", stderr: "pipe",
    });
    const stderr = result.stderr.toString();
    expect(result.exitCode).toBe(2);
    expect(stderr).toContain("only lists project references");
    expect(stderr).toContain("tsrs-doctor -p " + join("packages", "valid"));
    expect(stderr.match(/tsrs-doctor -p /g)).toHaveLength(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("solution configs with explicit empty includes cannot report identical diagnostics", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-solution-include-"));
  try {
    mkdirSync(join(root, "package"));
    writeFileSync(join(root, "package", "tsconfig.json"), JSON.stringify({ files: ["source.ts"] }));
    writeFileSync(join(root, "package", "source.ts"), "export {};\n");
    writeFileSync(join(root, "source.ts"), "export {};\n");
    const configPath = join(root, "tsconfig.json");
    const runConfig = (include: string[]) => {
      writeFileSync(configPath, JSON.stringify({ files: [], include, references: [{ path: "./package" }] }));
      return run([root, "--runs", "1"]);
    };

    const actual = runConfig(["source.ts"]);
    expect(actual.code).toBe(0);
    expect(actual.out).toContain("identical diagnostics");

    const solution = runConfig([]);
    expect(solution.err).toContain("only lists project references");
    expect(solution.err).toContain("-p package");
    expect(solution.code).toBe(2);
    expect(solution.out).toBe("");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a slower compiler is described as slower in CLI output and the saved badge", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-slower-compiler-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const fast = join(root, "baseline");
    const slow = join(root, "tsrs");
    const compiler = (delay: boolean) =>
      '#!/bin/sh\nif [ "$1" = --version ]; then echo "Version 7.1.0"; exit 0; fi\n'
      + (delay ? "sleep 0.3\n" : "") + "exit 0\n";
    writeFileSync(fast, compiler(false), { mode: 0o755 });
    writeFileSync(slow, compiler(true), { mode: 0o755 });
    const md = join(root, "report.md");
    const json = join(root, "report.json");
    const r = run([root, "--runs", "1", "--baseline", fast, "--tsrs", slow, "--md", md, "--json", json]);
    expect(r.code).toBe(0);
    const report = JSON.parse(readFileSync(json, "utf8"));
    expect(report.perf.speedup).toBeLessThan(1);
    expect(r.out).toContain("slower");
    expect(r.out).not.toContain("faster");
    const markdown = readFileSync(md, "utf8");
    expect(markdown).toContain("%20slower");
    expect(markdown).not.toContain("%20faster");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test.skipIf(process.platform === "win32")("compiler diagnostic parity tolerates CR-only adapter output", () => {
  const p = project("cr-only", { "a.ts": "export {};\n" });
  const first = "src/a.ts(1,7): error TS2322: Type mismatch.";
  const second = "error TS5110: Option mismatch.";
  const base = join(dir, "baseline-cr.sh");
  const native = join(dir, "native-lf.sh");
  for (const [path, separator] of [[base, "\\r"], [native, "\\n"]]) {
    writeFileSync(path!, `#!/bin/sh\nif [ "$1" = --version ]; then echo "Version 7.1.0-dev.20260930.4"; exit 0; fi\nprintf '%s${separator}%s${separator}' '${first}' '${second}'\nexit 2\n`, { mode: 0o755 });
  }
  const r = run([p, "--runs", "1", "--baseline", base, "--tsrs", native]);
  expect(r.code).toBe(0);
  expect(r.out).toContain("identical diagnostics");
});

test.skipIf(process.platform === "win32")("preserves timed results when only the Go-mode rerun fails", () => {
  const p = project("go-crash-stats", { "a.ts": "export {};\n" });
  const baseline = join(p, "baseline");
  const tsrs = join(p, "tsrs");
  const json = join(p, "report.json");
  const md = join(p, "report.md");
  const probe = '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Version 7.1.0"; exit 0; fi\n';
  writeFileSync(baseline, probe + 'echo "error TS1001: baseline only"\nexit 1\n', { mode: 0o755 });
  writeFileSync(tsrs, probe + [
    'for arg in "$@"; do',
    '  if [ "$arg" = "--checkerAssignment" ]; then echo "go rerun failed" >&2; exit 3; fi',
    "done", "exit 0", "",
  ].join("\n"), { mode: 0o755 });

  const r = run([p, "--runs", "1", "--baseline", baseline, "--tsrs", tsrs, "--json", json, "--md", md]);
  expect(r.code).toBe(1);
  const report = JSON.parse(readFileSync(json, "utf8"));
  expect(report.crashes).toEqual([{ compiler: "tsrs (Go mode)", reason: "exit code 3", stderrTail: "go rerun failed" }]);
  expect(report.diagnostics.missing[0].goneInGoMode).toBeNull();
  expect(report.perf).not.toBeNull();
  expect(r.out).toContain("performance, median of 1 run:");
  expect(readFileSync(md, "utf8")).toContain("## Performance");
});

test.skipIf(process.platform === "win32")("nonzero compile with empty stdout cannot establish parity", () => {
  const p = project("empty-compile-output", { "a.ts": "export {};\n" });
  const probe = '#!/bin/sh\nif [ "$1" = --version ]; then echo "Version 7.1.0"; exit 0; fi\n';
  const good = join(p, "good");
  const bad = join(p, "bad");
  const json = join(p, "report.json");
  writeFileSync(good, probe + "exit 0\n", { mode: 0o755 });
  for (const code of [1, 2]) {
    writeFileSync(bad, probe + "printf ' \\n'; echo 'cannot load compiler' >&2; exit " + code + "\n", { mode: 0o755 });
    const r = run([p, "--baseline", good, "--tsrs", bad, "--runs", "1", "--json", json]);
    expect(r.code).toBe(1);
    expect(r.out).toContain("diagnostic comparison incomplete");
    expect(r.out).not.toContain("identical diagnostics");
    const report = JSON.parse(readFileSync(json, "utf8"));
    expect(report.perf).toBeNull();
    expect(report.crashes).toEqual([{
      compiler: "tsrs", reason: "exit code " + code + " without diagnostic output on stdout",
      stderrTail: "cannot load compiler",
    }]);
  }
});

test("an explicit empty files list does not erase inherited includes", () => {
  const p = project("solution-inherited-include", { "a.ts": 'export const x: number = "s";\n' });
  const config = join(p, "tsconfig.json");
  writeFileSync(join(p, "base.json"), readFileSync(config));
  mkdirSync(join(p, "lib"));
  writeFileSync(join(p, "lib", "tsconfig.json"), JSON.stringify({ compilerOptions: { composite: true, types: [] }, files: ["a.ts"] }));
  writeFileSync(join(p, "lib", "a.ts"), "export {};\n");
  const child = { extends: "./base.json", files: [], references: [{ path: "./lib" }] };
  writeFileSync(config, JSON.stringify(child));
  const json = join(p, "report.json");
  const result = run([p, "--runs", "1", "--json", json]);
  expect(result.code).toBe(0);
  const report = JSON.parse(readFileSync(json, "utf8"));
  expect(report.diagnostics).toMatchObject({ baselineCount: 1, tsrsCount: 1, same: 1 });

  // Explicitly overriding both selectors still makes this a known solution.
  writeFileSync(config, JSON.stringify({ ...child, include: [] }));
  const solution = run([p, "--runs", "1"]);
  expect(solution.code).toBe(2);
  expect(solution.err).toContain("only lists project references");
  expect(solution.err).toContain("-p lib");

  // A base carrying only compiler options does not supply source files.
  const original = JSON.parse(readFileSync(join(p, "base.json"), "utf8"));
  for (const base of [{ compilerOptions: original.compilerOptions }, { ...original, include: [] }]) {
    writeFileSync(join(p, "base.json"), JSON.stringify(base));
    writeFileSync(config, JSON.stringify(child));
    const empty = run([p, "--runs", "1"]);
    expect(empty.code).toBe(2);
    expect(empty.err).toContain("only lists project references");
  }

  // Chained and array extends honor the last actual selector.
  writeFileSync(join(p, "base.json"), JSON.stringify(original));
  writeFileSync(join(p, "options.json"), '{ "compilerOptions": { "strict": true } }');
  writeFileSync(join(p, "chain.json"), '{ "extends": "./base" }');
  for (const extendsValue of ["./chain", ["./base", "./options"]]) {
    writeFileSync(config, JSON.stringify({ ...child, extends: extendsValue }));
    expect(run([p, "--runs", "1"]).code).toBe(0);
  }
  writeFileSync(join(p, "empty.json"), '{ "include": [] }');
  writeFileSync(config, JSON.stringify({ ...child, extends: ["./base", "./empty"] }));
  expect(run([p, "--runs", "1"]).err).toContain("only lists project references");

  writeFileSync(join(p, "cycle.json"), '{ "extends": "./cycle" }');
  writeFileSync(join(p, "broken.json"), '{ "include": [ }');
  for (const extendsValue of ["./missing", "./cycle", "./broken", "unresolved-package", ["./base", "./missing"]]) {
    writeFileSync(config, JSON.stringify({ ...child, extends: extendsValue }));
    expect(run([p, "--runs", "1"]).err).toContain("only lists project references");
  }
});
