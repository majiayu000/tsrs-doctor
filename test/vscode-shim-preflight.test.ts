import { expect, test } from "bun:test";
import { parse } from "jsonc-parser";

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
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
      const beforeMode = statSync(p.shim).mode & 0o777;
      const result = p.run();
      const unchanged = readFileSync(p.settings, "utf8") === original &&
        readdirSync(p.folder).join(",") === "tsgo" &&
        (mode === "directory"
          ? readFileSync(join(p.shim, "notes.txt"), "utf8") === "local notes"
          : readFileSync(p.shim, "utf8") === custom && (statSync(p.shim).mode & 0o777) === beforeMode);
      if (result.exitCode !== 2 || !result.stderr.toString().includes("tsgo") || !unchanged) {
        errors.push(JSON.stringify({ mode, exit: result.exitCode, unchanged }));
      }
    }
    expect(errors).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("undo removes a launcher we created but preserves a matching executable from the team", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-shim-control-"));
  try {
    const p = project(root);
    expect(p.run().exitCode).toBe(0);
    const generated = readFileSync(p.shim);
    expect(p.run("--undo").exitCode).toBe(0);
    expect(existsSync(p.shim)).toBe(false);
    mkdirSync(p.folder, { recursive: true });
    writeFileSync(p.shim, generated);
    chmodSync(p.shim, 0o750);
    expect(p.run().exitCode).toBe(0);
    expect(readFileSync(p.shim)).toEqual(generated);
    expect(p.run().exitCode).toBe(0);
    expect(readFileSync(p.shim)).toEqual(generated);
    expect(p.run("--undo").exitCode).toBe(0);
    expect(readFileSync(p.shim)).toEqual(generated);
    expect(statSync(p.shim).mode & 0o777).toBe(0o750);
    expect(readdirSync(p.folder)).toEqual(["tsgo"]);
    expect(parse(readFileSync(p.settings, "utf8"))).toEqual({ "editor.tabSize": 4 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("repeat setup and undo both preserve an edited SDK launcher", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-shim-edits-"));
  try {
    const p = project(root);
    expect(p.run().exitCode).toBe(0);
    const backup = join(p.folder, "backup.json");
    const before = [p.settings, backup].map((path) => readFileSync(path, "utf8"));
    const edited = readFileSync(p.shim, "utf8") + "# workspace customization\n";
    writeFileSync(p.shim, edited);
    const rerun = p.run();
    expect(rerun.exitCode).toBe(2);
    expect(rerun.stderr.toString()).toContain("tsgo");
    expect(readFileSync(p.shim, "utf8")).toBe(edited);
    expect([p.settings, backup].map((path) => readFileSync(path, "utf8"))).toEqual(before);
    expect(p.run("--undo").exitCode).toBe(0);
    expect(readFileSync(p.shim, "utf8")).toBe(edited);
    expect(readdirSync(p.folder)).toEqual(["tsgo"]);
    expect(parse(readFileSync(p.settings, "utf8"))).toEqual({ "editor.tabSize": 4 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a ledger from an older version cannot prove ownership of a matching launcher", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-shim-legacy-"));
  try {
    const p = project(root);
    expect(p.run().exitCode).toBe(0);
    const generated = readFileSync(p.shim);
    const backup = join(p.folder, "backup.json");
    const legacy = JSON.stringify({ settingsExisted: true, previous: {} });
    writeFileSync(backup, legacy);
    expect(p.run().exitCode).toBe(0);
    expect(readFileSync(backup, "utf8")).toBe(legacy);
    expect(p.run("--undo").exitCode).toBe(0);
    expect(readFileSync(p.shim)).toEqual(generated);
    expect(readdirSync(p.folder)).toEqual(["tsgo"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a matching non-executable launcher is reported without changing its permissions", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-shim-mode-"));
  try {
    const p = project(root);
    expect(p.run().exitCode).toBe(0);
    const generated = readFileSync(p.shim);
    expect(p.run("--undo").exitCode).toBe(0);
    mkdirSync(p.folder, { recursive: true });
    writeFileSync(p.shim, generated);
    chmodSync(p.shim, 0o640);
    const before = readFileSync(p.settings);
    const setup = p.run();
    expect(setup.exitCode).toBe(2);
    expect(setup.stderr.toString()).toContain("not executable");
    expect(readFileSync(p.settings)).toEqual(before);
    expect(readdirSync(p.folder)).toEqual(["tsgo"]);
    expect(readFileSync(p.shim)).toEqual(generated);
    expect(statSync(p.shim).mode & 0o777).toBe(0o640);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
