import { expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const launcher = resolve(import.meta.dir, "../bin/tsrs-doctor.js");
const node = Bun.which("node");
const realNode = node && spawnSync(node, ["-p", "process.versions.bun ?? ''"], { encoding: "utf8" }).stdout?.trim() === "";

for (const [signal, expected] of [["SIGTERM", 143], ["SIGINT", 130], ["SIGHUP", 129]] as const) {
  test.skipIf(process.platform === "win32" || !realNode)(`npm launcher forwards ${signal} sent only to its PID`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "tsrs-launcher-cancel-"));
    try {
      const script = join(dir, "child.cjs");
      writeFileSync(script, `process.on("${signal}", () => { console.log("forwarded"); process.exit(${expected}); });
setTimeout(() => console.log("continued"), 2000);
console.log("ready");
`);
      writeFileSync(join(dir, "bun"), '#!/bin/sh\nexec "$TEST_NODE" "$TEST_SCRIPT"\n', { mode: 0o755 });
      const proc = spawn(node!, [launcher], {
        env: { ...process.env, PATH: dir, TEST_NODE: node!, TEST_SCRIPT: script },
        stdio: ["ignore", "pipe", "inherit"],
      });
      const closed = once(proc, "close");
      const lines: string[] = [];
      for await (const line of createInterface({ input: proc.stdout })) {
        lines.push(line);
        if (line === "ready") proc.kill(signal);
      }
      const [status] = await closed;
      expect(lines).toEqual(["ready", "forwarded"]);
      expect(status).toBe(expected);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 10000);
}
