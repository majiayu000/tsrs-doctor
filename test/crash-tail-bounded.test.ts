import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("crash reporting splits only the retained physical lines of long output", () => {
  const dir = mkdtempSync(join(tmpdir(), "doctor-bounded-crash-"));
  try {
    writeFileSync(join(dir, "tsconfig.json"), "{}");
    const compiler = join(dir, "compiler");
    const output = join(dir, "report.json");
    const countFile = join(dir, "counts.json");
    const endings = ["\r", "\n", "\r\n"];
    const lines = Array.from({ length: 32768 }, (_, i) => `crash-detail ${i}`);
    const contents = lines.map((line, i) => line + endings[i % endings.length]).join("") + "  \t\r\n";
    writeFileSync(join(dir, "crash.txt"), contents);
    writeFileSync(compiler, [
      "#!/bin/sh",
      'if [ "$1" = --version ]; then echo "Version 7.1.0"; exit 0; fi',
      "cat crash.txt >&2",
      "exit 3",
      "",
    ].join("\n"), { mode: 0o755 });
    // Isolate the instrumentation in an actual Doctor invocation. Count the
    // materialized array lengths for splits of this compiler's crash stream.
    const probe = join(dir, "probe.ts");
    writeFileSync(probe, `
      import { main } from ${JSON.stringify(resolve(import.meta.dir, "../src/cli.ts"))};
      import { writeFileSync } from "node:fs";
      const split = String.prototype.split;
      const counts = [];
      String.prototype.split = function (...args) {
        const result = Reflect.apply(split, this, args);
        if (String(this).includes("crash-detail ")) counts.push(result.length);
        return result;
      };
      process.exitCode = await main(${JSON.stringify([
        dir, "--runs", "1", "--baseline", compiler, "--tsrs", compiler, "--json", output,
      ])});
      writeFileSync(${JSON.stringify(countFile)}, JSON.stringify(counts));
    `);
    const run = Bun.spawnSync([process.execPath, probe], { cwd: dir });
    expect(run.exitCode).toBe(1);
    const report = JSON.parse(readFileSync(output, "utf8"));
    expect(report.crashes.map((crash: { stderrTail: string }) => crash.stderrTail))
      .toEqual([lines.slice(-20).join("\n"), lines.slice(-20).join("\n")]);
    const counts: number[] = JSON.parse(readFileSync(countFile, "utf8"));
    expect(counts).toEqual([20, 20, 20, 20]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
