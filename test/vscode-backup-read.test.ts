import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("interrupted backup gets a concise undo error and leaves settings intact", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-vscode-backup-"));
  const settings = join(root, ".vscode", "settings.json");
  const backup = join(root, ".vscode", "tsrs-tsdk", "backup.json");
  try {
    mkdirSync(join(root, ".vscode", "tsrs-tsdk"), { recursive: true });
    const original = '{"editor.tabSize": 4}\n';
    writeFileSync(settings, original);
    writeFileSync(backup, "{\n");
    const cli = new URL("../src/cli.ts", import.meta.url).pathname;
    const undo = () => Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]);
    const result = undo();
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString().trim()).toMatch(/^tsrs-doctor: .*backup\.json is not valid JSON; fix it before undoing\.$/);
    expect(readFileSync(settings, "utf8")).toBe(original);
    expect(readFileSync(backup, "utf8")).toBe("{\n");
    writeFileSync(backup, '{"settingsExisted":true,"previous":{}}');
    expect(undo().exitCode).toBe(0);
    expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ "editor.tabSize": 4 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a directory occupying the undo backup path gets a concise read error", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-vscode-backup-dir-"));
  const settings = join(root, ".vscode", "settings.json");
  const backup = join(root, ".vscode", "tsrs-tsdk", "backup.json");
  try {
    mkdirSync(backup, { recursive: true });
    const original = '{"editor.tabSize": 4}\n';
    const marker = join(backup, "keep.txt");
    writeFileSync(settings, original);
    writeFileSync(marker, "keep");
    const cli = new URL("../src/cli.ts", import.meta.url).pathname;
    const result = Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString().trim()).toBe(`tsrs-doctor: cannot read VS Code undo backup: ${backup} (EISDIR)`);
    expect(readFileSync(settings, "utf8")).toBe(original);
    expect(readFileSync(marker, "utf8")).toBe("keep");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
