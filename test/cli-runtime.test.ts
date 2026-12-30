import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

test.skipIf(process.platform === "win32")("an unusable node shim does not fail CLI test collection or launcher cases", () => {
  const bin = mkdtempSync(join(tmpdir(), "doctor-no-node-"));
  try {
    writeFileSync(join(bin, "node"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const run = Bun.spawnSync([process.execPath, "test", "--test-name-pattern", "tool errors exit 2|the node launcher", "./test/cli.test.ts"], {
      cwd: resolve(import.meta.dir, ".."),
      env: { ...process.env, PATH: bin },
      stdout: "pipe", stderr: "pipe",
    });
    expect(run.exitCode).toBe(0);
    expect(run.stdout.toString() + run.stderr.toString()).toContain("tool errors exit 2");
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});
