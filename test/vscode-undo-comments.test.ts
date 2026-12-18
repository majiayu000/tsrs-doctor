import { test, expect } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "jsonc-parser";
import { SETTINGS_TO_WRITE, TSDK_DIR, undoVscode } from "../src/vscode.ts";

function afterSetup(settingsText: string, check: (settingsPath: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "doctor-vscode-note-"));
  try {
    const state = join(root, TSDK_DIR);
    const settingsPath = join(root, ".vscode", "settings.json");
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, "backup.json"), JSON.stringify({ settingsExisted: false, previous: {} }));
    writeFileSync(settingsPath, settingsText);
    undoVscode(root, () => {});
    expect(existsSync(state)).toBe(false);
    check(settingsPath);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const generated = JSON.stringify(SETTINGS_TO_WRITE, null, 2);

test("undo preserves a user-added JSONC line comment in an otherwise empty settings file", () => {
  afterSetup("// Keep this workspace note\n" + generated + "\n", (path) => {
    const contents = readFileSync(path, "utf8");
    expect(parse(contents)).toEqual({});
    expect(contents).toContain("// Keep this workspace note");
  });
});

test("undo preserves a user-added JSONC block comment inside the settings object", () => {
  const withComment = generated.replace("{", "{\n  /* Keep this block note */");
  afterSetup(withComment, (path) => {
    const contents = readFileSync(path, "utf8");
    expect(parse(contents)).toEqual({});
    expect(contents).toContain("/* Keep this block note */");
  });
});

test("undo still removes a tool-created settings file with no remaining keys or notes", () => {
  afterSetup(generated, (path) => {
    expect(existsSync(path)).toBe(false);
  });
});

test("undo retains comment order and duplicates even when edits consume some trivia", () => {
  const text = "// Workspace note\n" + generated.replace("{", "{\n  /* Inline note */") + "\n// Workspace note\n";
  afterSetup(text, (path) => {
    const contents = readFileSync(path, "utf8");
    expect(parse(contents)).toEqual({});
    expect(contents.match(/\/\/ Workspace note|\/\* Inline note \*\//g)).toEqual([
      "// Workspace note", "/* Inline note */", "// Workspace note",
    ]);
  });
});
