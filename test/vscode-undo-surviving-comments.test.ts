import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "jsonc-parser";
import { TSDK_DIR } from "../src/vscode.ts";

const cli = resolve(import.meta.dir, "../src/cli.ts");
for (const existed of [false, true]) {
  for (const text of [
    '{\n // workspace note\n "js/ts.tsdk.path": "x",\n "editor.tabSize": 4,\n "js/ts.experimental.useTsgo": true\n}',
    '{\n "editor.tabSize": 4,\n // workspace note\n "js/ts.tsdk.path": "x",\n "js/ts.experimental.useTsgo": true\n}',
    '{\n "js/ts.tsdk.path": "x",\n // workspace note\n "editor.tabSize": 4,\n "js/ts.experimental.useTsgo": true\n}',
    '{\n "editor.tabSize": 4,\n "js/ts.experimental.useTsgo": true,\n /* workspace note */\n "js/ts.tsdk.path": "x",\n}',
  ]) test("CLI undo retains comments with surviving settings " + existed + " " + text, () => {
    const root = mkdtempSync(join(tmpdir(), "doctor-vscode-surviving-"));
    try {
      const state = join(root, TSDK_DIR);
      const settings = join(root, ".vscode/settings.json");
      mkdirSync(state, { recursive: true });
      writeFileSync(join(state, "backup.json"), JSON.stringify({ settingsExisted: existed, previous: {} }));
      writeFileSync(settings, text);
      const result = Bun.spawnSync([process.execPath, cli, "vscode", root, "--undo"]);
      expect(result.exitCode).toBe(0);
      const output = readFileSync(settings, "utf8");
      expect(parse(output)).toEqual({ "editor.tabSize": 4 });
      expect(output).toContain("workspace note");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
}
