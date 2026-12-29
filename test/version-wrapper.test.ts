import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("compiler wrapper metadata does not shadow the TypeScript version line", () => {
  const dir = mkdtempSync(join(tmpdir(), "doctor-wrapper-"));
  try {
    writeFileSync(join(dir, "tsconfig.json"), "{}");
    const baseline = join(dir, "baseline");
    const compiler = join(dir, "tsrs");
    const output = join(dir, "report.json");
    const probe = (path: string, banner: string) => writeFileSync(path,
      `#!/bin/sh\nif [ "$1" = --version ]; then printf '%s\\n' '/wrapper ToolVersion 5.4.0' '${banner}'; fi\n`,
      { mode: 0o755 });
    probe(compiler, "Version 7.1.2 (synthetic tsrs)");
    for (const [banner, name] of [
      ["Version 7.1.2", "tsgo"], ["Version 6.0.1", "tsc"],
      ["\x1b[1;36mVersion 7.1.2\x1b[0m", "tsgo"], ["Version \x1b[32m6.0.1\x1b[0m", "tsc"],
    ] as const) {
      probe(baseline, banner);
      const run = Bun.spawnSync([
        process.execPath, resolve(import.meta.dir, "../src/cli.ts"), dir, "--runs", "1",
        "--baseline", baseline, "--tsrs", compiler, "--json", output,
      ]);
      expect(run.exitCode).toBe(0);
      const report = JSON.parse(readFileSync(output, "utf8"));
      expect(report.baseline.name).toBe(name);
      expect(report.args).toContain("--noCheck");
      expect(report.baseline.version).toContain(banner);
      expect(report.baseline.version).toContain("ToolVersion 5.4.0");
      expect(report.warnings.length).toBe(name === "tsgo" ? 0 : 1);
      if (name === "tsc") expect(report.warnings[0]).toContain("TypeScript 6.0.1");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
