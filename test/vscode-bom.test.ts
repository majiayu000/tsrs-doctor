import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "jsonc-parser";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

for (const bom of ["\uFEFF", ""]) {
  test(`VS Code setup and undo preserve ${bom ? "the UTF-8 BOM and " : ""}JSONC workspace settings`, () => {
    const root = mkdtempSync(join(tmpdir(), "doctor-vscode-bom-"));
    const settings = join(root, ".vscode", "settings.json");
    const original = bom + '{\n  // Workspace note\n  "js/ts.experimental.useTsgo": false,\n  "editor.tabSize": 4,\n}\n';
    const call = (...args: string[]) => Bun.spawnSync([process.execPath, cli, "vscode", root, ...args]);
    try {
      mkdirSync(join(root, ".vscode"));
      mkdirSync(join(root, "node_modules", ".bin"), { recursive: true });
      mkdirSync(join(root, "node_modules", "tsrs"));
      writeFileSync(join(root, "node_modules", "tsrs", "package.json"), '{"name":"tsrs"}');
      writeFileSync(join(root, "node_modules", ".bin", "tsrs"), "#!/bin/sh\nprintf 'tsrs fixture\\n'\n", { mode: 0o755 });
      writeFileSync(settings, original);
      expect(call().exitCode).toBe(0);
      const afterSetup = readFileSync(settings, "utf8");
      expect(afterSetup.startsWith("\uFEFF")).toBe(Boolean(bom));
      expect(afterSetup).toContain("// Workspace note");
      expect(parse(afterSetup.slice(bom.length))["js/ts.experimental.useTsgo"]).toBe(true);
      const backup = join(root, ".vscode", "tsrs-tsdk");
      expect(readFileSync(join(backup, "settings.json.bak"), "utf8")).toBe(original);
      expect(call("--undo").exitCode).toBe(0);
      const restored = readFileSync(settings, "utf8");
      expect(restored.startsWith("\uFEFF")).toBe(Boolean(bom));
      expect(restored).toContain("// Workspace note");
      expect(parse(restored.slice(bom.length))).toEqual({ "js/ts.experimental.useTsgo": false, "editor.tabSize": 4 });
      expect(existsSync(backup)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
