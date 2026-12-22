import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli.ts";

test("crash report materializes only retained lines of a long mixed-ending log", async () => {
  const dir = mkdtempSync(join(tmpdir(), "doctor-tail-work-"));
  const originalSplit = String.prototype.split;
  let splitSize = 0;
  try {
    writeFileSync(join(dir, "tsconfig.json"), "{}");
    const compiler = join(dir, "compiler");
    const output = join(dir, "report.json");
    const lines = Array.from({ length: 4096 }, (_, i) => i % 19 === 1 ? "" : `detail ${i}`);
    const raw = lines.map((line, i) => line + ["\\r\\n", "\\n", "\\r"][i % 3]).join("");
    writeFileSync(compiler, [
      "#!/bin/sh",
      'if [ "$1" = --version ]; then echo "Version 7.1.0"; exit 0; fi',
      `printf '${raw}   ' >&2`,
      "exit 3",
      "",
    ].join("\n"), { mode: 0o755 });
    String.prototype.split = function (this: string, separator: string | RegExp, limit?: number) {
      const result = Reflect.apply(originalSplit, this, [separator, limit]) as string[];
      if (this.startsWith("detail 0\r\n")) splitSize = Math.max(splitSize, result.length);
      return result;
    } as typeof originalSplit;
    expect(await main([dir, "--runs", "1", "--baseline", compiler, "--tsrs", compiler, "--json", output])).toBe(1);
    const report = JSON.parse(readFileSync(output, "utf8"));
    const expected = lines.join("\n").trimEnd().split("\n").slice(-20).join("\n");
    expect(report.crashes.map((c: { stderrTail: string }) => c.stderrTail)).toEqual([expected, expected]);
    expect(splitSize).toBeLessThanOrEqual(20);
  } finally {
    String.prototype.split = originalSplit;
    rmSync(dir, { recursive: true, force: true });
  }
});
