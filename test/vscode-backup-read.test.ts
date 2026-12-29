import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("interrupted backup gets a concise undo error and leaves settings intact", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-vscode-backup-"));
  const settings = join(root, ".vscode", "settings.json");
  const backup = join(root, ".vscode", "tsrs-tsdk", "backup.json");
  try {
    mkdirSync(join(root, ".vscode", "tsrs-tsdk"), { recursive: true });
    const original = '{"editor.tabSize": 4}\n';
    writeFileSync(settings, original);
    writeFileSync(backup, "{\n");
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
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
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const result = Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString().trim()).toBe(`tsrs-doctor: cannot read VS Code undo backup: ${backup} (EISDIR)`);
    expect(readFileSync(settings, "utf8")).toBe(original);
    expect(readFileSync(marker, "utf8")).toBe("keep");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("undo rejects structurally invalid JSON backups before touching the workspace", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-vscode-backup-shape-"));
  const settings = join(root, ".vscode", "settings.json");
  const backup = join(root, ".vscode", "tsrs-tsdk", "backup.json");
  const original = '{"js/ts.experimental.useTsgo": true, "editor.tabSize": 4}\n';
  try {
    mkdirSync(join(root, ".vscode", "tsrs-tsdk"), { recursive: true });
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const undo = () => Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]);
    const failures: string[] = [];
    for (const value of [null, [], {}, { settingsExisted: "false", previous: {} },
      { settingsExisted: true, previous: null }, { settingsExisted: true, previous: [] }]) {
      mkdirSync(join(root, ".vscode", "tsrs-tsdk"), { recursive: true });
      writeFileSync(settings, original);
      const raw = JSON.stringify(value);
      writeFileSync(backup, raw);
      const result = undo();
      const retained = Bun.file(backup).size > 0 && readFileSync(backup, "utf8") === raw;
      if (result.exitCode !== 2 || result.stderr.toString().trim() !==
          `tsrs-doctor: ${backup} has an invalid undo backup structure; fix it before undoing.` ||
          !retained || readFileSync(settings, "utf8") !== original) failures.push(raw);
    }
    expect(failures).toEqual([]);
    writeFileSync(backup, JSON.stringify({ settingsExisted: true, previous: { "js/ts.experimental.useTsgo": false } }));
    expect(undo().exitCode).toBe(0);
    expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ "js/ts.experimental.useTsgo": false, "editor.tabSize": 4 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
