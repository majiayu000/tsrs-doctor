import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("reports a compiler directory as an invalid executable path", () => {
  const dir = mkdtempSync(join(tmpdir(), "doctor-compiler-directory-"));
  try {
    writeFileSync(join(dir, "tsconfig.json"), "{}");
    const run = (path: string) => Bun.spawnSync([process.execPath, cli, dir, "--tsrs", path]);
    const directory = run(dir);
    expect(directory.exitCode).toBe(2);
    expect(directory.stderr.toString()).toContain(`--tsrs ${dir}: expected a compiler executable file, got a directory`);
    const missing = join(dir, "missing");
    const absent = run(missing);
    expect(absent.exitCode).toBe(2);
    expect(absent.stderr.toString()).toContain(`--tsrs ${missing}: file not found`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
