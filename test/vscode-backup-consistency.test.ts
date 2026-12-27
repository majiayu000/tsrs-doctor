import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("a backup cannot restore managed settings from a file that never existed", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-backup-consistency-"));
  const folder = join(root, ".vscode", "tsrs-tsdk");
  const settings = join(root, ".vscode", "settings.json");
  const backup = join(folder, "backup.json");
  const shim = join(folder, "tsgo");
  const original = '{"js/ts.experimental.useTsgo":true,"js/ts.tsdk.path":".vscode/tsrs-tsdk","editor.tabSize":4}\n';
  const previousValues = [
    {"js/ts.tsdk.path": "prior"},
    {"js/ts.tsdk.path": null},
    {"js/ts.experimental.useTsgo": false},
    {"js/ts.experimental.useTsgo": null},
    {"js/ts.tsdk.path": "", "js/ts.experimental.useTsgo": true},
  ];
  try {
    mkdirSync(join(root, "node_modules", "tsrs"), { recursive: true });
    mkdirSync(join(root, "node_modules", ".bin"));
    writeFileSync(join(root, "node_modules", "tsrs", "package.json"), '{"name":"tsrs"}');
    writeFileSync(join(root, "node_modules", ".bin", "tsrs"), '#!/bin/sh\nprintf "Version 7.1 (tsrs fixture)\\n"\n', { mode: 0o755 });
    const failures: unknown[] = [];
    const run = (args: string[]) => Bun.spawnSync([process.execPath, cli, "vscode", root, ...args]);
    for (const previous of previousValues) {
      for (const args of [[], ["--undo"]]) {
        mkdirSync(folder, { recursive: true });
        writeFileSync(settings, original);
        const raw = JSON.stringify({ settingsExisted: false, previous });
        writeFileSync(backup, raw);
        writeFileSync(shim, "original shim");
        const result = run(args);
        const unchanged = readFileSync(settings, "utf8") === original &&
          existsSync(backup) && readFileSync(backup, "utf8") === raw &&
          existsSync(shim) && readFileSync(shim, "utf8") === "original shim";
        if (result.exitCode !== 2 || !result.stderr.toString().includes("settingsExisted is false") || !unchanged) {
          failures.push({ previous, args, exit: result.exitCode, unchanged });
        }
      }
    }
    expect(failures).toEqual([]);

    rmSync(shim); // Start valid controls without the deliberately conflicting launcher.
    // A false backup with no managed previous values is valid, including
    // unrelated metadata. A true backup can restore actual previous values.
    for (const value of [
      { settingsExisted: false, previous: {} },
      { settingsExisted: false, previous: { unrelated: "metadata" } },
      { settingsExisted: true, previous: { "js/ts.experimental.useTsgo": false, "js/ts.tsdk.path": null } },
    ]) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(settings, original);
      const raw = JSON.stringify(value);
      writeFileSync(backup, raw);
      expect(run([]).exitCode).toBe(0);
      expect(readFileSync(backup, "utf8")).toBe(raw);
      expect(run(["--undo"]).exitCode).toBe(0);
      expect(existsSync(backup)).toBe(false);
      expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({
        "editor.tabSize": 4,
        ...(value.settingsExisted ? value.previous : {}),
      });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
