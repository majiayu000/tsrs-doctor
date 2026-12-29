import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CLI = resolve(import.meta.dir, "../src/cli.ts");

test("unsafe integer options are rejected before compiler resolution", () => {
  const dir = mkdtempSync(join(tmpdir(), "tsrs-safe-options-"));
  try {
    writeFileSync(join(dir, "tsconfig.json"), "{}");
    const missing = join(dir, "not-a-compiler");
    const run = (flag: string, value: string) => Bun.spawnSync(
      [process.execPath, CLI, dir, flag, value, "--baseline", missing, "--tsrs", missing],
      { stdout: "pipe", stderr: "pipe" },
    );
    for (const flag of ["--runs", "--timeout"]) {
      const invalid = run(flag, "9007199254740992");
      expect(invalid.exitCode).toBe(2);
      expect(invalid.stderr.toString()).toContain(flag + " must be a positive safe integer");
      const valid = run(flag, "1");
      expect(valid.exitCode).toBe(2);
      expect(valid.stderr.toString()).toContain(missing);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
