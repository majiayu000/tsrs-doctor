import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("setup refuses unusable existing backups without changing workspace files", () => {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const root = mkdtempSync(join(tmpdir(), "doctor-setup-backup-"));
  const bin = join(root, "node_modules", ".bin", "tsrs");
  const folder = join(root, ".vscode", "tsrs-tsdk");
  const settings = join(root, ".vscode", "settings.json");
  const backup = join(folder, "backup.json");
  const shim = join(folder, "tsgo");
  try {
    mkdirSync(join(root, "node_modules", "tsrs"), { recursive: true });
    mkdirSync(join(root, "node_modules", ".bin"));
    writeFileSync(join(root, "node_modules", "tsrs", "package.json"), '{"name":"tsrs"}');
    writeFileSync(bin, '#!/bin/sh\nprintf "Version 7.1 (tsrs fixture)\\n"\n', { mode: 0o755 });
    mkdirSync(folder, { recursive: true });
    const original = '{\n  // Original workspace\n  "editor.tabSize": 4,\n}\n';
    const failures: string[] = [];
    for (const value of ["{\n", "null", '{"settingsExisted":true,"previous":[]}', "directory"]) {
      rmSync(backup, { recursive: true, force: true });
      if (value === "directory") mkdirSync(backup);
      else writeFileSync(backup, value);
      writeFileSync(settings, original);
      writeFileSync(shim, "original shim");
      const result = Bun.spawnSync([process.execPath, cli, "vscode", root]);
      const sameBackup = value === "directory" ? existsSync(backup) : readFileSync(backup, "utf8") === value;
      if (result.exitCode !== 2 || !result.stderr.toString().includes("backup") ||
          !sameBackup || readFileSync(settings, "utf8") !== original ||
          readFileSync(shim, "utf8") !== "original shim") failures.push(value);
    }
    expect(failures).toEqual([]);
    rmSync(backup, { recursive: true, force: true });
    rmSync(shim); // The valid-backup control does not also need a conflicting launcher.
    const valid = '{"settingsExisted":true,"previous":{"js/ts.experimental.useTsgo":false}}';
    writeFileSync(backup, valid);
    const setup = Bun.spawnSync([process.execPath, cli, "vscode", root]);
    expect(setup.exitCode).toBe(0);
    expect(readFileSync(backup, "utf8")).toBe(valid);
    const undo = Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]);
    expect(undo.exitCode).toBe(0);
    expect(readFileSync(settings, "utf8")).toContain('"js/ts.experimental.useTsgo": false');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
