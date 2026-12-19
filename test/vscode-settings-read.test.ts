import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
