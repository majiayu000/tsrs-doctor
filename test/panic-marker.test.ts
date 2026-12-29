import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CLI = resolve(import.meta.dir, "../src/cli.ts");

test("only native panic headers in stderr are compiler crashes", () => {
  const dir = mkdtempSync(join(tmpdir(), "tsrs-panic-marker-"));
  try {
    writeFileSync(join(dir, "tsconfig.json"), "{}");
    const bin = join(dir, "compiler");
    function run(stderr: string, code: number) {
      writeFileSync(bin, [
        "#!/bin/sh",
        'if [ "$1" = --version ]; then echo "Version 7.1.0"; exit 0; fi',
        "echo 'src/panic.ts(1,1): error TS2322: diagnostic'",
        "printf '%s\\n' '" + stderr + "' >&2",
        "exit " + code,
      ].join("\n"), { mode: 0o755 });
      return Bun.spawnSync([process.execPath, CLI, dir, "--runs", "1", "--baseline", bin, "--tsrs", bin]);
    }
    const benign = run("compiler: inspecting src/panic.ts", 2);
    expect(benign.exitCode).toBe(0);
    expect(benign.stdout.toString()).toContain("identical diagnostics");
    for (const header of ["panic: failed invariant", 'thread "main" panicked at checker.rs:42:5:']) {
      const crash = run(header, 2);
      expect(crash.exitCode).toBe(1);
      expect(crash.stdout.toString()).toContain("panic in stderr");
    }
    expect(run("unexpected exit", 101).stdout.toString()).toContain("exit code 101");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
