import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("shared parsed output avoids regrouping identical diagnostic arrays", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-shared-alignment-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const compiler = join(root, "compiler");
    writeFileSync(compiler, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Version 7.1.0"; exit 0; fi\ncat diagnostics.txt\nexit 1\n', { mode: 0o755 });
    const count = 256;
    writeFileSync(join(root, "diagnostics.txt"), Array.from({length: count}, (_, i) => `file-${i}.ts(1,2): error TS2322: sample\n`).join(""));
    const preload = join(root, "observe.ts");
    // Count the exact location-group keys (not the parser cache's raw output).
    writeFileSync(preload, `let groups = 0;
const set = Map.prototype.set;
Map.prototype.set = function(key, value) {
  if (typeof key === "string" && key.startsWith("file\\0") && value?.b && value?.t) groups++;
  return set.call(this, key, value);
};
process.on("exit", () => console.error("alignment groups=" + groups));\n`);
    const output = join(root, "report.json");
    const result = Bun.spawnSync([process.execPath, "--preload", preload, resolve(import.meta.dir, "../src/cli.ts"), ".", "--runs", "3", "--baseline", compiler, "--tsrs", compiler, "--json", output], { cwd: root, stdout: "pipe", stderr: "pipe" });
    expect(result.exitCode).toBe(0);
    const report = JSON.parse(readFileSync(output, "utf8"));
    expect(report.crashes).toEqual([]);
    expect(report.diagnostics).toEqual({baselineCount: count, tsrsCount: count, same: count, missing: [], extra: [], changed: [], goModeArgs: null});
    expect(result.stderr.toString()).toContain("alignment groups=0\n");
  } finally {
    rmSync(root, {recursive:true, force:true});
  }
});
