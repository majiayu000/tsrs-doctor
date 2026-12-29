import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const launcher = resolve(import.meta.dir, "../bin/tsrs-doctor.js");
const node = Bun.which("node");
function isRealNode(bin: string): boolean {
  const probe = spawnSync(bin, ["-p", "process.release.name === 'node' && !process.versions.bun"], { encoding: "utf8" });
  return probe.status === 0 && probe.stdout?.trim() === "true";
}
const realNode = node && isRealNode(node);

test.skipIf(process.platform === "win32")("unusable node shims do not enable the launcher signal test", () => {
  const dir = mkdtempSync(join(tmpdir(), "tsrs-node-probe-"));
  try {
    const shim = join(dir, "node");
    for (const script of ["exit 0", "exit 1", "echo false", "echo true; exit 1"]) {
      writeFileSync(shim, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
      expect(isRealNode(shim)).toBe(false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test.skipIf(process.platform === "win32" || !realNode)("npm launcher preserves a signalled Bun exit", () => {
  const dir = mkdtempSync(join(tmpdir(), "tsrs-launcher-signal-"));
  try {
    const bun = join(dir, "bun");
    const run = () => spawnSync(node!, [launcher], {
      env: { ...process.env, PATH: dir }, encoding: "utf8",
    });
    for (const [script, expected] of [["kill -TERM $$", 143], ["kill -INT $$", 130], ["exit 1", 1], ["exit 0", 0]] as const) {
      writeFileSync(bun, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
      const result = run();
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(expected);
      expect(result.stderr).toBe("");
    }
    rmSync(bun);
    const missing = run();
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain("needs Bun");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
