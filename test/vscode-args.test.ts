import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tsrs-doctor-args-"));
  mkdirSync(join(root, "node_modules/tsrs"), { recursive: true });
  mkdirSync(join(root, "node_modules/.bin"));
  writeFileSync(join(root, "node_modules/tsrs/package.json"), "{}");
  writeFileSync(join(root, "node_modules/.bin/tsrs"), "#!/bin/sh\necho 'Version 7.1 (tsrs)'\n", { mode: 0o755 });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function vscode(...args: string[]) {
  return Bun.spawnSync([process.execPath, cli, "vscode", root, ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
}

for (const args of [["other-dir"], ["--runs", "2"], ["-p", "."], ["--", "--checkers", "4"]]) {
  test(`vscode rejects ${args.join(" ")} before setup`, () => {
    const result = vscode(...args);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("vscode");
    expect(existsSync(join(root, ".vscode"))).toBe(false);
  });
}

test("invalid undo leaves workspace settings and the original backup alone", () => {
  expect(vscode().exitCode).toBe(0);
  const settings = join(root, ".vscode/settings.json");
  const backup = join(root, ".vscode/tsrs-tsdk/backup.json");
  const before = [settings, backup].map((p) => readFileSync(p, "utf8"));
  expect(vscode("--undo", "--md", "report.md").exitCode).toBe(2);
  expect([settings, backup].map((p) => readFileSync(p, "utf8"))).toEqual(before);
  expect(vscode("--undo").exitCode).toBe(0);
  expect(existsSync(backup)).toBe(false);
});

test("setup refuses duplicate managed keys, including escaped names, before writing a backup", () => {
  mkdirSync(join(root, ".vscode"));
  const settings = join(root, ".vscode/settings.json");
  const original = '{"js/ts.tsdk.path":"a", /* other */ "js\\u002fts.tsdk.path":"b",}';
  writeFileSync(settings, original);
  const result = vscode();
  expect(result.exitCode).toBe(2);
  expect(result.stderr.toString()).toContain("js/ts.tsdk.path");
  expect(readFileSync(settings, "utf8")).toBe(original);
  expect(existsSync(join(root, ".vscode/tsrs-tsdk"))).toBe(false);
});

test("undo refuses duplicate managed keys without losing the backup and can be retried", () => {
  expect(vscode().exitCode).toBe(0);
  const settings = join(root, ".vscode/settings.json");
  const backup = join(root, ".vscode/tsrs-tsdk/backup.json");
  const before = readFileSync(backup, "utf8");
  const clean = readFileSync(settings, "utf8");
  const edited = clean.replace("{", '{"js/ts.experimental.useTsgo":false,');
  writeFileSync(settings, edited);
  const result = vscode("--undo");
  expect(result.exitCode).toBe(2);
  expect(result.stderr.toString()).toContain("js/ts.experimental.useTsgo");
  expect(readFileSync(settings, "utf8")).toBe(edited);
  expect(readFileSync(backup, "utf8")).toBe(before);
  writeFileSync(settings, clean);
  expect(vscode("--undo").exitCode).toBe(0);
});

test("a nested setting and a top-level setting with the same name are unambiguous", () => {
  mkdirSync(join(root, ".vscode"));
  const settings = join(root, ".vscode/settings.json");
  const original = { "[typescript]": { "js/ts.tsdk.path": "nested" }, "js/ts.tsdk.path": "top" };
  writeFileSync(settings, JSON.stringify(original));
  expect(vscode().exitCode).toBe(0);
  expect(vscode("--undo").exitCode).toBe(0);
  expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual(original);
});

test("undo keeps unrelated SDK entries from before and after setup", () => {
  const state = join(root, ".vscode/tsrs-tsdk");
  const settings = join(root, ".vscode/settings.json");
  mkdirSync(join(state, "notes"), { recursive: true });
  writeFileSync(join(state, "notes", "before.txt"), "work in progress\n");
  writeFileSync(settings, '{"editor.tabSize":4}\n');
  expect(vscode().exitCode).toBe(0);
  writeFileSync(join(state, ".workspace-note"), "keep this too\n");
  expect(vscode("--undo").exitCode).toBe(0);
  expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ "editor.tabSize": 4 });
  expect(existsSync(join(state, "notes", "before.txt"))).toBe(true);
  expect(readFileSync(join(state, "notes", "before.txt"), "utf8")).toBe("work in progress\n");
  expect(readFileSync(join(state, ".workspace-note"), "utf8")).toBe("keep this too\n");
  for (const name of ["tsgo", ".gitignore", "settings.json.bak", "backup.json"]) {
    expect(existsSync(join(state, name))).toBe(false);
  }
});

test("undo leaves a directory substituted for the generated shim", () => {
  expect(vscode().exitCode).toBe(0);
  const state = join(root, ".vscode/tsrs-tsdk");
  const shim = join(state, "tsgo");
  rmSync(shim);
  mkdirSync(shim);
  writeFileSync(join(shim, "local.txt"), "workspace data");
  // Setup did not create a settings copy for a project without settings.
  writeFileSync(join(state, "settings.json.bak"), "user backup");
  expect(vscode("--undo").exitCode).toBe(0);
  expect(existsSync(join(root, ".vscode/settings.json"))).toBe(false);
  expect(existsSync(join(shim, "local.txt"))).toBe(true);
  expect(readFileSync(join(shim, "local.txt"), "utf8")).toBe("workspace data");
  expect(readFileSync(join(state, "settings.json.bak"), "utf8")).toBe("user backup");
  expect(existsSync(join(state, "backup.json"))).toBe(false);
});

test("undo still removes the SDK directory when only generated files remain", () => {
  expect(vscode().exitCode).toBe(0);
  expect(vscode("--undo").exitCode).toBe(0);
  expect(existsSync(join(root, ".vscode/tsrs-tsdk"))).toBe(false);
});

test("first setup does not replace a custom SDK ignore file or create partial backups", () => {
  const folder = join(root, ".vscode/tsrs-tsdk");
  const ignore = join(folder, ".gitignore");
  const settings = join(root, ".vscode/settings.json");
  mkdirSync(folder, { recursive: true });
  const rules = "*.local\n";
  const before = '{"editor.tabSize":2}\n';
  writeFileSync(ignore, rules);
  writeFileSync(settings, before);
  const result = vscode();
  expect(result.exitCode).toBe(2);
  expect(result.stderr.toString()).toContain(".gitignore");
  expect(readFileSync(ignore, "utf8")).toBe(rules);
  expect(readFileSync(settings, "utf8")).toBe(before);
  for (const name of ["tsgo", "backup.json", "settings.json.bak"]) expect(existsSync(join(folder, name))).toBe(false);
});

test("undo preserves a previously present matching SDK ignore file", () => {
  const folder = join(root, ".vscode/tsrs-tsdk");
  const ignore = join(folder, ".gitignore");
  const rules = "backup.json\nsettings.json.bak\n";
  mkdirSync(folder, { recursive: true });
  writeFileSync(ignore, rules);
  expect(vscode().exitCode).toBe(0);
  expect(vscode().exitCode).toBe(0);
  expect(vscode("--undo").exitCode).toBe(0);
  expect(readFileSync(ignore, "utf8")).toBe(rules);
  expect(existsSync(join(folder, "backup.json"))).toBe(false);
});

test("undo leaves later edits to the generated SDK ignore file intact", () => {
  expect(vscode().exitCode).toBe(0);
  const folder = join(root, ".vscode/tsrs-tsdk");
  const ignore = join(folder, ".gitignore");
  const edited = readFileSync(ignore, "utf8") + "*.local\n";
  writeFileSync(ignore, edited);
  expect(vscode("--undo").exitCode).toBe(0);
  expect(readFileSync(ignore, "utf8")).toBe(edited);
  expect(existsSync(join(folder, "tsgo"))).toBe(false);
});

test("first setup preserves a previous settings snapshot when it needs the same name", () => {
  const folder = join(root, ".vscode/tsrs-tsdk");
  const settings = join(root, ".vscode/settings.json");
  const snapshot = join(folder, "settings.json.bak");
  mkdirSync(folder, { recursive: true });
  const before = '{"editor.tabSize":2}\n';
  const earlier = '{"editor.tabSize":8}\n';
  writeFileSync(settings, before);
  writeFileSync(snapshot, earlier);
  const result = vscode();
  expect(result.exitCode).toBe(2);
  expect(result.stderr.toString()).toContain("settings.json.bak already exists");
  expect(readFileSync(settings, "utf8")).toBe(before);
  expect(readFileSync(snapshot, "utf8")).toBe(earlier);
  for (const name of ["tsgo", "backup.json", ".gitignore"]) expect(existsSync(join(folder, name))).toBe(false);
});

test("a project without settings can set up and undo beside an existing snapshot", () => {
  const folder = join(root, ".vscode/tsrs-tsdk");
  const snapshot = join(folder, "settings.json.bak");
  mkdirSync(folder, { recursive: true });
  writeFileSync(snapshot, "earlier snapshot\n");
  expect(vscode().exitCode).toBe(0);
  expect(vscode("--undo").exitCode).toBe(0);
  expect(readFileSync(snapshot, "utf8")).toBe("earlier snapshot\n");
  expect(existsSync(join(root, ".vscode/settings.json"))).toBe(false);
});
