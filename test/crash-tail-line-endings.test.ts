import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("bounds crash report tails for CR-only compiler output", () => {
  const dir = mkdtempSync(join(tmpdir(), "doctor-crash-tail-"));
  try {
    writeFileSync(join(dir, "tsconfig.json"), "{}");
    const compiler = join(dir, "compiler");
    const output = join(dir, "report.json");
    const lines = Array.from({ length: 21 }, (_, i) => `detail ${i + 1}`);
    for (const ending of ["\\r", "\\n", "\\r\\n"]) {
      writeFileSync(compiler, [
        "#!/bin/sh",
        'if [ "$1" = --version ]; then echo "Version 7.1.0"; exit 0; fi',
        `printf '${lines.join(ending)}${ending}' >&2`,
        "exit 3",
        "",
      ].join("\n"), { mode: 0o755 });
      const run = Bun.spawnSync([
        process.execPath, resolve(import.meta.dir, "../src/cli.ts"), dir, "--runs", "1",
        "--baseline", compiler, "--tsrs", compiler, "--json", output,
      ]);
      expect(run.exitCode).toBe(1);
      const report = JSON.parse(readFileSync(output, "utf8"));
      expect(report.crashes.map((crash: { stderrTail: string }) => crash.stderrTail))
        .toEqual([lines.slice(1).join("\n"), lines.slice(1).join("\n")]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
