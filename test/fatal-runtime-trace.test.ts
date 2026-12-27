import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { crashReason, type RunResult } from "../src/run.ts";

test("distinguishes Go fatal runtime traces from ordinary compiler stderr", () => {
  const result: RunResult = {
    wallMs: 1, cpuMs: 1, maxRssBytes: 1, exitCode: 2, signal: null, timedOut: false,
    stdout: "index.ts(1,1): error TS2322: partial diagnostic", stderr: "",
  };
  for (const eol of ["\r", "\n", "\r\n"]) {
    for (const header of ["runtime stack:", "goroutine 1 [running]:", "goroutine 9 gp=0x1 m=2 [running]:"]) {
      const stderr = ["native context", "\x1b[31mfatal error:\x1b[0m concurrent map writes", "", header, "stack frame"].join(eol);
      expect(crashReason({ ...result, stderr })).toBe("fatal runtime error in stderr");
    }
  }
  for (const stderr of [
    "index.ts(1,1): error TS9999: fatal error: sample\n\ngoroutine 1 [running]:",
    "fatal error: example from a diagnostic\n\nordinary continuation",
    "context\u2028fatal error: sample\n\ngoroutine 1 [running]:",
    "fatal error: sample\n\ngoroutine 1 [running]: unrelated text",
  ]) {
    expect(crashReason({ ...result, stderr })).toBe(undefined);
  }
});

test("partial matching stdout cannot establish parity after a Go fatal runtime trace", () => {
  const dir = mkdtempSync(join(tmpdir(), "doctor-fatal-runtime-"));
  try {
    writeFileSync(join(dir, "tsconfig.json"), "{}");
    const baseline = join(dir, "baseline");
    const tsrs = join(dir, "tsrs");
    for (const bin of [baseline, tsrs]) {
      writeFileSync(bin, [
        "#!/bin/sh",
        'if [ "$1" = --version ]; then echo "Version 7.1.0"; exit 0; fi',
        "echo 'index.ts(1,1): error TS2322: partial diagnostic'",
        ...(bin === baseline ? ["printf 'fatal error: concurrent map writes\\n\\ngoroutine 7 [running]:\\n' >&2"] : []),
        "exit 2", "",
      ].join("\n"), { mode: 0o755 });
    }
    const json = join(dir, "report.json");
    const md = join(dir, "report.md");
    const run = Bun.spawnSync([
      process.execPath, resolve(import.meta.dir, "../src/cli.ts"), dir, "--baseline", baseline,
      "--tsrs", tsrs, "--runs", "1", "--json", json, "--md", md,
    ]);
    expect(run.exitCode).toBe(1);
    const report = JSON.parse(readFileSync(json, "utf8"));
    expect(report.crashes).toHaveLength(1);
    expect(report.crashes[0].compiler).toBe("tsgo");
    expect(report.crashes[0].reason).toBe("fatal runtime error in stderr");
    expect(report.perf).toBe(null);
    expect(report.diagnostics.same).toBe(1);
    for (const output of [run.stdout.toString(), readFileSync(md, "utf8")]) {
      expect(output).toContain("diagnostic comparison incomplete");
      expect(output).not.toContain("identical diagnostics");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
