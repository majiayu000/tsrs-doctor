import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("a directory occupying the tsconfig file path gets a short CLI error", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-config-file-"));
  try {
    mkdirSync(join(root, "project", "tsconfig.json"), { recursive: true });
    const cli = resolve(import.meta.dir, "../src/cli.ts");
    const run = (p: string) => Bun.spawnSync([process.execPath, cli, "-p", p], { cwd: root, stderr: "pipe" });
    const result = run("project");
    expect(result.exitCode).toBe(2);
    const stderr = result.stderr.toString().trim();
    expect(stderr).toMatch(/^tsrs-doctor: cannot read tsconfig file: .*tsconfig\.json \(EISDIR\)$/);
    expect(run("missing.json").stderr.toString()).toContain("tsconfig not found:");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
