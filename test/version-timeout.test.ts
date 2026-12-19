import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

for (const flag of ["--tsrs", "--baseline"]) {
  test(`times out a slow version probe from ${flag} before timing either compiler`, () => {
    const dir = mkdtempSync(join(tmpdir(), "doctor-version-timeout-"));
    try {
      writeFileSync(join(dir, "tsconfig.json"), "{}");
      const slow = join(dir, "slow");
      const good = join(dir, "good");
      writeFileSync(slow, '#!/bin/sh\nif [ "$1" = --version ]; then exec sleep 2; else touch timed; fi\n', { mode: 0o755 });
      writeFileSync(good, '#!/bin/sh\nif [ "$1" = --version ]; then echo "Version 7.1.2 (synthetic)"; else touch timed; fi\n', { mode: 0o755 });
      const other = flag === "--tsrs" ? "--baseline" : "--tsrs";
      const run = Bun.spawnSync([process.execPath, cli, dir, "--runs", "1", "--timeout", "1", flag, slow, other, good]);
      expect(run.exitCode).toBe(2);
      expect(run.stderr.toString()).toContain(`${flag} ${slow}: --version timed out after 1 second(s)`);
      expect(existsSync(join(dir, "timed"))).toBe(false);
      const control = Bun.spawnSync([process.execPath, cli, dir, "--runs", "1", flag, good, other, good]);
      expect(control.exitCode).toBe(0);
      expect(control.stdout.toString()).toContain("identical diagnostics");
      expect(existsSync(join(dir, "timed"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
