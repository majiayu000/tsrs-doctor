import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("vscode setup validates the launcher in the selected workspace", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-vscode-cwd-"));
  try {
    const caller = join(root, "caller");
    const workspace = join(root, "workspace with spaces");
    mkdirSync(caller);
    mkdirSync(join(workspace, "node_modules", "tsrs"), { recursive: true });
    mkdirSync(join(workspace, "node_modules", ".bin"));
    writeFileSync(join(workspace, "node_modules", "tsrs", "package.json"), '{"name":"tsrs"}');
    writeFileSync(join(workspace, "node_modules", ".bin", "tsrs"),
      '#!/bin/sh\n[ "$1" = "--version" ] || exit 9\ncat .fixture-version\n', { mode: 0o755 });
    const probe = (cwd: string, dir: string, ...args: string[]) =>
      Bun.spawnSync([process.execPath, cli, "vscode", dir, ...args], { cwd });
    const settings = join(workspace, ".vscode/settings.json");
    writeFileSync(join(caller, ".fixture-version"), "Version 7.1 (caller)\n");
    writeFileSync(join(workspace, ".fixture-version"), "Version 7.1 (tsrs workspace)\n");
    for (const [cwd, dir] of [[caller, "../workspace with spaces"], [workspace, "."]] as const) {
      const setup = probe(cwd, dir);
      expect(setup.exitCode).toBe(0);
      expect(setup.stdout.toString()).toContain("tsrs workspace");
      expect(JSON.parse(readFileSync(settings, "utf8"))["js/ts.tsdk.path"]).toBe(".vscode/tsrs-tsdk");
      expect(probe(cwd, dir, "--undo").exitCode).toBe(0);
      expect(existsSync(settings)).toBe(false);
    }
    // Programmatic callers may also pass a nested relative root.
    const direct = join(root, "direct.mjs");
    const moduleUrl = pathToFileURL(resolve(import.meta.dir, "../src/vscode.ts")).href;
    writeFileSync(direct, `import { setupVscode, undoVscode } from ${JSON.stringify(moduleUrl)};
setupVscode("workspace with spaces"); undoVscode("workspace with spaces");`);
    expect(Bun.spawnSync([process.execPath, direct], { cwd: root }).exitCode).toBe(0);
    expect(existsSync(settings)).toBe(false);

    writeFileSync(join(caller, ".fixture-version"), "Version 7.1 (tsrs caller)\n");
    writeFileSync(join(workspace, ".fixture-version"), "Version 7.1 (other compiler)\n");
    const rejected = probe(caller, workspace);
    expect(rejected.exitCode).toBe(2);
    expect(rejected.stderr.toString()).toContain("not tsrs");
    expect(existsSync(settings)).toBe(false);
    expect(existsSync(join(workspace, ".vscode/tsrs-tsdk"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
