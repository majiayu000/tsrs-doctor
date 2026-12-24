import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test.each(["tsrs", "baseline", "neither", "both"])("compares every timed pair (later diagnostic: %s)", (changed) => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-later-diags-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const compiler = (name: string) => {
      const path = join(root, name);
      writeFileSync(path, [
        "#!/bin/sh",
        'if [ "$1" = "--version" ]; then echo "Version 7.1.0"; exit 0; fi',
        'for arg in "$@"; do',
        '  if [ "$arg" = "--checkerAssignment" ]; then',
        ...(changed === "baseline" ? ['    echo "error TS1001: sample later diagnostic"; exit 1'] : ['    exit 0']),
        "  fi",
        "done",
        ...(changed === name || changed === "both" ? [
          `if [ -f ${name}.visited ]; then echo "error TS1001: sample later diagnostic"; exit 1; fi`,
          `touch ${name}.visited`,
        ] : []),
        "exit 0",
        "",
      ].join("\n"), { mode: 0o755 });
      return path;
    };
    const baseline = compiler("baseline");
    const tsrs = compiler("tsrs");
    const output = join(root, "report.json");
    const md = join(root, "report.md");
    const result = Bun.spawnSync([
      process.execPath, resolve(import.meta.dir, "../src/cli.ts"), ".", "--runs", "2",
      "--baseline", baseline, "--tsrs", tsrs, "--json", output, "--md", md,
    ], { cwd: root, stdout: "pipe", stderr: "pipe" });
    const report = JSON.parse(readFileSync(output, "utf8"));
    expect(report.crashes).toEqual([]);
    if (changed === "neither" || changed === "both") {
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString()).toContain("identical diagnostics");
      expect(report.warnings).toEqual([]);
      return;
    }
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toContain("1 diagnostic difference");
    expect(result.stdout.toString()).toContain("timed run 2 of 2");
    expect(readFileSync(md, "utf8")).toContain("timed run 2 of 2");
    const entries = changed === "tsrs" ? report.diagnostics.extra : report.diagnostics.missing;
    expect(entries).toHaveLength(1);
    expect(entries[0].text).toContain("sample later diagnostic");
    expect(entries[0].unstableInBaseline).toBe(changed === "baseline");
    expect(entries[0].goneInGoMode).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
