import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const ignoreRules = "backup.json\nsettings.json.bak\n";
const original = '{\n  // existing settings\n  "editor.tabSize": 4,\n}\n';

function fixture(preexistingIgnore: boolean) {
  const root = mkdtempSync(join(tmpdir(), "doctor-ignore-ownership-"));
  const folder = join(root, ".vscode", "tsrs-tsdk");
  const settings = join(root, ".vscode", "settings.json");
  const backup = join(folder, "backup.json");
  const ignore = join(folder, ".gitignore");
  const copy = join(folder, "settings.json.bak");
  const shim = join(folder, "tsgo");
  mkdirSync(join(root, "node_modules", "tsrs"), { recursive: true });
  mkdirSync(join(root, "node_modules", ".bin"));
  writeFileSync(join(root, "node_modules", "tsrs", "package.json"), '{"name":"tsrs"}');
  writeFileSync(join(root, "node_modules", ".bin", "tsrs"), '#!/bin/sh\nprintf "Version 7.1 (tsrs fixture)\\n"\n', { mode: 0o755 });
  mkdirSync(folder, { recursive: true });
  writeFileSync(settings, original);
  if (preexistingIgnore) writeFileSync(ignore, ignoreRules);
  const run = (...args: string[]) => Bun.spawnSync([process.execPath, cli, "vscode", root, ...args]);
  return { root, settings, backup, ignore, copy, shim, run };
}

test("malformed or repeated ignore ownership must not consume a pre-existing ignore file", () => {
  const fragments = [
    '"ignoreExisted":false',
    '"ignoreExisted":null',
    '"ignoreExisted":0',
    '"ignoreExisted":""',
    '"ignoreExisted":"true"',
    '"ignoreExisted":[]',
    '"ignoreExisted":true,"ignoreExisted":false',
    '"ignoreExisted":false,"ignoreExisted":true',
    '"ignoreExisted":true,"ignoreExisted":true',
    '"ignoreExisted":true,"ignore\\u0045xisted":true',
  ];
  const failures: unknown[] = [];
  for (const fragment of fragments) {
    for (const args of [[], ["--undo"]]) {
      const f = fixture(true);
      try {
        expect(f.run().exitCode).toBe(0);
        const legitimate = readFileSync(f.backup, "utf8");
        expect(JSON.parse(legitimate).ignoreExisted).toBe(true);
        const malformed = legitimate.replace('"ignoreExisted": true', fragment);
        expect(malformed).not.toBe(legitimate);
        writeFileSync(f.backup, malformed);
        const paths = [f.settings, f.backup, f.ignore, f.copy, f.shim];
        const before = paths.map((path) => readFileSync(path, "utf8"));
        const result = f.run(...args);
        const unchanged = paths.every((path, i) => existsSync(path) && readFileSync(path, "utf8") === before[i]);
        if (result.exitCode !== 2 || !result.stderr.toString().includes("backup") || !unchanged) {
          failures.push({ fragment, args, exit: result.exitCode, unchanged, ignoreRetained: existsSync(f.ignore) });
        }
      } finally {
        rmSync(f.root, { recursive: true, force: true });
      }
    }
  }
  expect(failures).toEqual([]);
}, 30_000);

test("valid and legacy ignore ownership preserve setup and undo behavior", () => {
  for (const preexistingIgnore of [true, false]) {
    const f = fixture(preexistingIgnore);
    try {
      expect(f.run().exitCode).toBe(0);
      const backup = readFileSync(f.backup, "utf8");
      expect(JSON.parse(backup).ignoreExisted).toBe(preexistingIgnore ? true : undefined);
      // A nested unknown field with this spelling is unrelated metadata.
      const valid = backup.replace(/\n}\n$/, ',\n  "extra": {"ignoreExisted": false}\n}\n');
      expect(JSON.parse(valid).extra).toEqual({ ignoreExisted: false });
      writeFileSync(f.backup, valid);
      expect(f.run().exitCode).toBe(0);
      expect(readFileSync(f.backup, "utf8")).toBe(valid);
      expect(f.run("--undo").exitCode).toBe(0);
      expect(existsSync(f.backup)).toBe(false);
      expect(readFileSync(f.settings, "utf8")).toContain('"editor.tabSize": 4');
      expect(existsSync(f.ignore)).toBe(preexistingIgnore);
      if (preexistingIgnore) expect(readFileSync(f.ignore, "utf8")).toBe(ignoreRules);
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  }
});
