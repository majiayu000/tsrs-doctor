import { test, expect } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "jsonc-parser";
import { setupVscode, TSDK_DIR } from "../src/vscode.ts";

const quiet = () => {};

function withProject(run: (root: string, bin: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "doctor-vscode-preflight-"));
  try {
    mkdirSync(join(root, "node_modules", "tsrs"), { recursive: true });
    writeFileSync(join(root, "node_modules", "tsrs", "package.json"), '{"name":"tsrs"}');
    mkdirSync(join(root, "node_modules", ".bin"));
    run(root, join(root, "node_modules", ".bin", "tsrs"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("an unavailable local compiler does not create VS Code settings", () => {
  withProject((root, bin) => {
    writeFileSync(bin, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    expect(() => setupVscode(root, quiet)).toThrow("--version failed");
    expect(existsSync(join(root, ".vscode"))).toBe(false);
  });
});

test("a non-tsrs executable does not change existing JSONC or create a backup", () => {
  withProject((root, bin) => {
    writeFileSync(bin, "#!/bin/sh\nprintf 'Version 7.1\\n'\n", { mode: 0o755 });
    const original = '{\n  // Existing workspace note\n  "editor.tabSize": 4,\n}\n';
    const folder = join(root, ".vscode");
    const settings = join(folder, "settings.json");
    mkdirSync(folder);
    writeFileSync(settings, original);
    expect(() => setupVscode(root, quiet)).toThrow("not tsrs");
    expect(readdirSync(folder)).toEqual(["settings.json"]);
    expect(readFileSync(settings, "utf8")).toBe(original);
  });
});

test("a healthy local compiler still produces a working relative shim", () => {
  withProject((root, bin) => {
    writeFileSync(bin, [
      "#!/bin/sh",
      'if [ "$#" -eq 1 ] && [ "$1" = --version ]; then echo "Version 7.1 (tsrs fixture)"; exit 0; fi',
      'if [ "$#" -eq 2 ] && [ "$1" = --lsp ] && [ "$2" = --stdio ]; then exec cat; fi',
      "exit 2",
    ].join("\n") + "\n", { mode: 0o755 });
    setupVscode(root, quiet);
    const settings = parse(readFileSync(join(root, ".vscode", "settings.json"), "utf8"));
    expect(settings["js/ts.tsdk.path"]).toBe(TSDK_DIR);
    const message = "Content-Length: 2\r\n\r\n{}";
    const probe = Bun.spawnSync([join(root, TSDK_DIR, "tsgo"), "--lsp", "--stdio"], { stdin: Buffer.from(message) });
    expect(probe.exitCode).toBe(0);
    expect(probe.stdout.toString()).toBe(message);
  });
});
