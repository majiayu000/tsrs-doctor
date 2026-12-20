import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

for (const [name, args] of [
  ["project", ["-p", "one.json", "--project=two.json"]],
  ["json", ["--json=first.json", "--json", "second.json"]],
  ["runs", ["--runs", "1", "--runs=2"]],
] as const) {
  test(`rejects repeated --${name} before checking project files`, () => {
    const dir = mkdtempSync(join(tmpdir(), "doctor-repeat-"));
    try {
      const run = Bun.spawnSync([process.execPath, cli, ...args], { cwd: dir });
      expect(run.exitCode).toBe(2);
      expect(run.stderr.toString()).toContain(`--${name} may only be specified once`);
      const control = Bun.spawnSync([process.execPath, cli, ...args.slice(0, name === "json" ? 1 : 2)], { cwd: dir });
      expect(control.stderr.toString()).toContain("tsconfig not found");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
