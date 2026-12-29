import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("CLI fixtures reuse the test runner when Bun is not on PATH", () => {
  const emptyPath = mkdtempSync(join(tmpdir(), "doctor-empty-path-"));
  try {
    const root = resolve(import.meta.dir, "..");
    const fixture = "./test/safe-option-integers.test.ts";
    const run = Bun.spawnSync([process.execPath, "test", fixture], {
      cwd: root,
      env: { ...process.env, PATH: emptyPath },
      stdout: "pipe", stderr: "pipe",
    });
    expect(run.exitCode).toBe(0);
    expect(run.stderr.toString() + run.stdout.toString()).toContain(
      "unsafe integer options are rejected before compiler resolution",
    );
  } finally {
    rmSync(emptyPath, { recursive: true, force: true });
  }
});
