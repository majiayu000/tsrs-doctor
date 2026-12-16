import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tsrs-doctor-args-"));
  mkdirSync(join(root, "node_modules/tsrs"), { recursive: true });
  mkdirSync(join(root, "node_modules/.bin"));
  writeFileSync(join(root, "node_modules/tsrs/package.json"), "{}");
  writeFileSync(join(root, "node_modules/.bin/tsrs"), "#!/bin/sh\necho 'Version 7.1 (tsrs)'\n", { mode: 0o755 });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function vscode(...args: string[]) {
  return Bun.spawnSync([process.execPath, cli, "vscode", root, ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
}

for (const args of [["other-dir"], ["--runs", "2"], ["-p", "."], ["--", "--checkers", "4"]]) {
  test(`vscode rejects ${args.join(" ")} before setup`, () => {
    const result = vscode(...args);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("vscode");
    expect(existsSync(join(root, ".vscode"))).toBe(false);
  });
}

test("invalid undo leaves workspace settings and the original backup alone", () => {
  expect(vscode().exitCode).toBe(0);
  const settings = join(root, ".vscode/settings.json");
  const backup = join(root, ".vscode/tsrs-tsdk/backup.json");
  const before = [settings, backup].map((p) => readFileSync(p, "utf8"));
  expect(vscode("--undo", "--md", "report.md").exitCode).toBe(2);
  expect([settings, backup].map((p) => readFileSync(p, "utf8"))).toEqual(before);
  expect(vscode("--undo").exitCode).toBe(0);
  expect(existsSync(backup)).toBe(false);
});
