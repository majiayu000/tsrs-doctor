import { test } from "bun:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli.ts";

for (const existed of [true, false]) {
  test(`repeat setup with missing settings: original settings existed = ${existed}`, async () => {
    const root = mkdtempSync(join(tmpdir(), "doctor-repeat-setup-"));
    const sdk = join(root, ".vscode", "tsrs-tsdk");
    const settings = join(root, ".vscode", "settings.json");
    const snapshot = join(sdk, "settings.json.bak");
    const ledger = join(sdk, "backup.json");
    const setup = () => main(["vscode", root]);
    const undo = () => main(["vscode", root, "--undo"]);
    const original = '{\n  // keep workspace preferences\n  "editor.tabSize": 4\n}\n';
    try {
      mkdirSync(join(root, "node_modules", "tsrs"), { recursive: true });
      mkdirSync(join(root, "node_modules", ".bin"));
      writeFileSync(join(root, "node_modules", "tsrs", "package.json"), "{}");
      writeFileSync(join(root, "node_modules", ".bin", "tsrs"),
        '#!/bin/sh\necho "Version 7.1 (tsrs fixture)"\n', { mode: 0o755 });
      mkdirSync(join(root, ".vscode"));
      if (existed) writeFileSync(settings, original);
      assert.equal(await setup(), 0);
      const metadata = readFileSync(ledger, "utf8");
      rmSync(settings);
      if (existed) {
        await assert.rejects(setup, /settings\.json is missing; restore it/);
        assert.equal(existsSync(settings), false);
        assert.equal(readFileSync(snapshot, "utf8"), original);
        assert.equal(readFileSync(ledger, "utf8"), metadata);
        writeFileSync(settings, original);
        assert.equal(await undo(), 0);
        assert.match(readFileSync(settings, "utf8"), /"editor\.tabSize": 4/);
      } else {
        assert.equal(await setup(), 0);
        assert.equal(await undo(), 0);
        assert.equal(existsSync(settings), false);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
