import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("broken TypeScript package metadata gets a path-specific CLI error", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-pkg-meta-"));
  try {
    const pkg = join(root, "node_modules", "typescript");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const manifest = join(pkg, "package.json");
    const run = () => Bun.spawnSync([
      process.execPath, resolve(import.meta.dir, "../src/cli.ts"), ".", "--tsrs", process.execPath,
    ], { cwd: root, stdout: "pipe", stderr: "pipe" });
    for (const broken of ["{invalid", "null", '{"version":7}', '{"version":"garbled"}']) {
      writeFileSync(manifest, broken);
      const result = run();
      const stderr = result.stderr.toString();
      expect(result.exitCode).toBe(2);
      expect(stderr).toContain("tsrs-doctor: " + realpathSync(manifest) + ":");
      expect(stderr).not.toContain(" at readVersion");
    }
    writeFileSync(manifest, '{"version":"7.0.0"}');
    const result = run();
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("has no lib/getExePath.js");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
