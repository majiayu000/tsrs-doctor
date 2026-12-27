import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("undo reports an unreadable settings path without consuming the backup", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-settings-dir-"));
  const settings = join(root, ".vscode", "settings.json");
  const backup = join(root, ".vscode", "tsrs-tsdk", "backup.json");
  const original = '{"settingsExisted":true,"previous":{}}';
  const marker = join(settings, "keep.txt");
  try {
    mkdirSync(settings, { recursive: true });
    mkdirSync(join(root, ".vscode", "tsrs-tsdk"));
    writeFileSync(backup, original);
    writeFileSync(marker, "keep");
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const result = Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString().trim()).toBe(`tsrs-doctor: cannot read VS Code settings: ${settings} (EISDIR)`);
    expect(readFileSync(backup, "utf8")).toBe(original);
    expect(readFileSync(marker, "utf8")).toBe("keep");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("undo keeps the original backup when pre-existing settings are missing", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-missing-settings-"));
  const settings = join(root, ".vscode", "settings.json");
  const state = join(root, ".vscode", "tsrs-tsdk");
  const backup = join(state, "backup.json");
  const copy = join(state, "settings.json.bak");
  const original = '{"editor.tabSize":4,"js/ts.experimental.useTsgo":false}\n';
  const metadata = '{"settingsExisted":true,"previous":{"js/ts.experimental.useTsgo":false}}';
  try {
    mkdirSync(state, { recursive: true });
    writeFileSync(backup, metadata);
    writeFileSync(copy, original);
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const undo = () => Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]);
    const result = undo();
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("cannot read VS Code settings: " + settings + " (ENOENT)");
    expect(existsSync(settings)).toBe(false);
    expect(readFileSync(backup, "utf8")).toBe(metadata);
    expect(readFileSync(copy, "utf8")).toBe(original);

    // Recreate the live workspace settings, retaining an unrelated newer edit.
    writeFileSync(settings, '{"editor.tabSize":8,"js/ts.experimental.useTsgo":true}\n');
    expect(undo().exitCode).toBe(0);
    expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({
      "editor.tabSize": 8, "js/ts.experimental.useTsgo": false,
    });
    expect(existsSync(state)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("undo cleans up when the missing settings file was created by setup", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-missing-generated-settings-"));
  const state = join(root, ".vscode", "tsrs-tsdk");
  try {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, "backup.json"), '{"settingsExisted":false,"previous":{}}');
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    expect(Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]).exitCode).toBe(0);
    expect(existsSync(state)).toBe(false);
    expect(existsSync(join(root, ".vscode", "settings.json"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
