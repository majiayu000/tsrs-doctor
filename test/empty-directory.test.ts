import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("an explicitly empty directory does not fall back to the working directory", () => {
  const cwd = mkdtempSync(join(tmpdir(), "doctor-empty-directory-"));
  try {
    for (const args of [[""], ["vscode", "", "--undo"]]) {
      const run = Bun.spawnSync([process.execPath, cli, ...args], { cwd });
      expect(run.exitCode).toBe(2);
      expect(run.stderr.toString()).toContain("directory argument must not be empty");
    }
    const omitted = Bun.spawnSync([process.execPath, cli], { cwd });
    expect(omitted.stderr.toString()).toContain("tsconfig not found:");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
