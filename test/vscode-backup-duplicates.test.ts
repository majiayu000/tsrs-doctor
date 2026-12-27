import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");
const self = resolve(import.meta.dir, "..");

test("ambiguous managed keys in an undo backup never change workspace files", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-backup-duplicates-"));
  const folder = join(root, ".vscode", "tsrs-tsdk");
  const settings = join(root, ".vscode", "settings.json");
  const backup = join(folder, "backup.json");
  const shim = join(folder, "tsgo");
  const original = '{"js/ts.experimental.useTsgo":true,"editor.tabSize":4}\n';
  const backups = [
    '{"settingsExisted":true,"settingsExisted":false,"previous":{}}',
    '{"settingsExisted":true,"previous":{"js/ts.experimental.useTsgo":false},"previous":{}}',
    '{"settingsExisted":true,"previous":{"js/ts.experimental.useTsgo":false,"js/ts.experimental.useTsgo":true}}',
    '{"settingsExisted":true,"previous":{"js/ts.tsdk.path":"original","js/ts.tsdk.path":"replacement"}}',
    '{"settingsExisted":true,"previous":{"js/ts.tsdk.path":"original","js/ts.tsdk.\\u0070ath":"replacement"}}',
  ];
  try {
    mkdirSync(join(root, "node_modules", ".bin"), { recursive: true });
    symlinkSync(join(self, "node_modules", "tsrs"), join(root, "node_modules", "tsrs"));
    symlinkSync(join(self, "node_modules", "@tsrs"), join(root, "node_modules", "@tsrs"));
    symlinkSync(join(self, "node_modules", "tsrs", "bin", "tsrs"), join(root, "node_modules", ".bin", "tsrs"));
    const failed: string[] = [];
    for (const raw of backups) {
      for (const args of [[], ["--undo"]]) {
        mkdirSync(folder, { recursive: true });
        writeFileSync(settings, original);
        writeFileSync(backup, raw);
        writeFileSync(shim, "original shim");
        const result = Bun.spawnSync([process.execPath, cli, "vscode", root, ...args]);
        if (result.exitCode !== 2 || !result.stderr.toString().includes("duplicate") ||
            !existsSync(backup) || readFileSync(backup, "utf8") !== raw ||
            !existsSync(shim) || readFileSync(shim, "utf8") !== "original shim" ||
            readFileSync(settings, "utf8") !== original) failed.push(JSON.stringify({ raw, args, exit: result.exitCode }));
      }
    }
    expect(failed).toEqual([]);

    rmSync(shim); // Remove the conflicting launcher from the invalid cases above.
    // Different scopes, including unrelated nested data, are not ambiguous managed keys.
    mkdirSync(folder, { recursive: true });
    const valid = '{"settingsExisted":true,"previous":{"js/ts.experimental.useTsgo":false,"unrelated":{"settingsExisted":true,"previous":{},"js/ts.tsdk.path":"elsewhere"}}}';
    writeFileSync(settings, original);
    writeFileSync(backup, valid);
    const setup = Bun.spawnSync([process.execPath, cli, "vscode", root]);
    expect(setup.exitCode).toBe(0);
    expect(readFileSync(backup, "utf8")).toBe(valid);
    const undo = Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]);
    expect(undo.exitCode).toBe(0);
    expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ "js/ts.experimental.useTsgo": false, "editor.tabSize": 4 });
    expect(existsSync(backup)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
