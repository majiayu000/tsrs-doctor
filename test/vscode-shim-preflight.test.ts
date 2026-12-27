import { expect, test } from "bun:test";
import { parse } from "jsonc-parser";

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");
const original = '{\n  // Workspace settings\n  "editor.tabSize": 4,\n}\n';
function project(root: string) {
  const folder = join(root, ".vscode", "tsrs-tsdk");
  const settings = join(root, ".vscode", "settings.json");
  const bin = join(root, "node_modules", ".bin");
  mkdirSync(folder, { recursive: true });
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(root, "node_modules", "tsrs"));
  writeFileSync(join(root, "node_modules", "tsrs", "package.json"), '{"name":"tsrs"}');
  writeFileSync(join(bin, "tsrs"), '#!/bin/sh\nprintf "Version 7.1 (tsrs fixture)\\n"\n', { mode: 0o755 });
  writeFileSync(settings, original);
  const run = (...args: string[]) => Bun.spawnSync([process.execPath, cli, "vscode", root, ...args]);
  return { folder, settings, shim: join(folder, "tsgo"), run };
}

test("new setup rejects a conflicting SDK launcher before changing workspace files", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-shim-preflight-"));
  try {
    const p = project(root);
    const errors: string[] = [];
    for (const mode of ["custom", "empty", "directory"]) {
      // Reset the isolated fixture, including partial files from a failed baseline.
      rmSync(p.folder, { recursive: true });
      mkdirSync(p.folder);
      writeFileSync(p.settings, original);
      const custom = mode === "empty" ? "" : "#!/bin/sh\nprintf 'local compiler\\n'\n";
      if (mode === "directory") {
        mkdirSync(p.shim);
        writeFileSync(join(p.shim, "notes.txt"), "local notes");
      } else writeFileSync(p.shim, custom, { mode: 0o640 });
      const result = p.run();
      const unchanged = readFileSync(p.settings, "utf8") === original &&
        readdirSync(p.folder).join(",") === "tsgo" &&
        (mode === "directory"
          ? readFileSync(join(p.shim, "notes.txt"), "utf8") === "local notes"
          : readFileSync(p.shim, "utf8") === custom && (statSync(p.shim).mode & 0o777) === 0o640);
      if (result.exitCode !== 2 || !result.stderr.toString().includes("tsgo") || !unchanged) {
        errors.push(JSON.stringify({ mode, exit: result.exitCode, unchanged }));
      }
    }
    expect(errors).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("generated team launcher is reusable without a ledger, and ordinary setup and undo are unchanged", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-shim-control-"));
  try {
    const p = project(root);
    expect(p.run().exitCode).toBe(0);
    const generated = readFileSync(p.shim);
    expect(p.run("--undo").exitCode).toBe(0);
    mkdirSync(p.folder, { recursive: true });
    writeFileSync(p.shim, generated, { mode: 0o755 });
    expect(p.run().exitCode).toBe(0);
    expect(readFileSync(p.shim)).toEqual(generated);
    expect(p.run().exitCode).toBe(0);
    expect(readFileSync(p.shim)).toEqual(generated);
    expect(p.run("--undo").exitCode).toBe(0);
    expect(existsSync(p.shim)).toBe(false);
    expect(parse(readFileSync(p.settings, "utf8"))).toEqual({ "editor.tabSize": 4 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
