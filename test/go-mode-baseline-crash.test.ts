import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test.each([true, false])("only compares with Go mode against a healthy baseline (crash=%p)", (crash) => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-go-baseline-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const baseline = join(root, "baseline");
    const tsrs = join(root, "tsrs");
    const output = join(root, "report.json");
    writeFileSync(baseline, [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "Version 7.1.0"; exit 0; fi',
      'echo "error TS1001: sample baseline diagnostic"',
      ...(crash ? ["printf ' \n' >&2"] : []),
      crash ? "exit 3" : "exit 1",
      "",
    ].join("\n"), { mode: 0o755 });
    writeFileSync(tsrs, [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "Version 7.1.0"; exit 0; fi',
      'for argument in "$@"; do',
      '  if [ "$argument" = "--checkerAssignment" ]; then',
      '    echo "error TS1001: sample baseline diagnostic"; exit 1',
      "  fi",
      "done",
      "exit 0",
      "",
    ].join("\n"), { mode: 0o755 });

    const result = Bun.spawnSync([
      process.execPath, resolve(import.meta.dir, "../src/cli.ts"), ".", "--runs", "1",
      "--baseline", baseline, "--tsrs", tsrs, "--json", output,
    ], { cwd: root, stdout: "pipe", stderr: "pipe" });
    expect(result.exitCode).toBe(1);
    const headline = result.stdout.toString().trimEnd().split("\n").at(-1);
    if (crash) {
      expect(headline).toBe("tsrs: diagnostic comparison incomplete (compiler run failed)");
    } else {
      expect(headline).toContain("1 diagnostic difference");
    }
    const report = JSON.parse(readFileSync(output, "utf8"));
    expect(report.crashes.map((item: { reason: string }) => item.reason)).toEqual(crash ? ["exit code 3"] : []);
    if (crash) expect(report.crashes[0]?.stderrTail).toBe("error TS1001: sample baseline diagnostic");
    expect(result.stderr.toString().includes("re-running tsrs")).toBe(!crash);
    expect(report.diagnostics.goModeArgs).toEqual(crash ? null : ["--checkerAssignment", "go", "--noLazyMembers", "--checkers", "4"]);
    expect(report.diagnostics.missing[0]?.goneInGoMode).toBe(crash ? null : true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
