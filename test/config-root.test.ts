import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("a syntactically valid tsconfig must still have an object root", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-config-root-"));
  try {
    const cli = resolve(import.meta.dir, "../src/cli.ts");
    const config = join(root, "tsconfig.json");
    const missing = join(root, "missing-compiler");
    const run = () => Bun.spawnSync([process.execPath, cli, ".", "--tsrs", missing], {
      cwd: root, stdout: "pipe", stderr: "pipe",
    });
    for (const source of ["null", "[]", '"config"', "42", "false"]) {
      writeFileSync(config, source);
      const result = run();
      expect(result.exitCode).toBe(2);
      expect(result.stderr.toString()).toContain(realpathSync(config) + ": expected a JSON object at the top level");
      expect(result.stdout.toString()).toBe("");
      expect(result.stderr.toString()).not.toContain("file not found");
    }
    writeFileSync(config, "\uFEFF{ // comment\n \"files\": [], }");
    expect(run().stderr.toString()).toContain("file not found");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
