import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Report } from "../src/report.ts";

test("an unsupported Go-mode flag leaves recovery unverified without losing timed evidence", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-go-options-"));
  const cli = resolve(import.meta.dir, "../bin/tsrs-doctor.js");
  const compiler = (name: string, script: string) => {
    const path = join(root, name);
    writeFileSync(path, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Version 7.1.0"; exit 0; fi\n' + script, { mode: 0o755 });
    return path;
  };
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const base = compiler("baseline", "exit 0\n");
    const report = join(root, "report.json");
    for (const [name, output, expected] of [
      ["unknown", "error TS5023: Unknown compiler option '--checkerAssignment'.", null],
      ["suggestion", "error TS5025: Unknown compiler option '--checkers'. Did you mean 'checker'?", null],
      ["clean", "", true],
      ["persistent", "sample.ts(3,1): error TS2322: timed difference", false],
      ["located", "tsconfig.json(2,5): error TS5023: Unknown compiler option 'sample'.", true],
    ] as const) {
      const candidate = compiler(name, `for flag in "$@"; do
  if [ "$flag" = "--checkerAssignment" ]; then
    printf '%s\\n' "${output}"; exit ${output ? 1 : 0}
  fi
done
echo 'sample.ts(3,1): error TS2322: timed difference'
exit 1
`);
      const result = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--baseline", base, "--tsrs", candidate, "--json", report], { cwd: root });
      expect(result.exitCode).toBe(1);
      const data: Report = JSON.parse(readFileSync(report, "utf8"));
      expect(data.diagnostics.extra.map((e) => e.goneInGoMode)).toEqual([expected]);
      expect(data.perf !== null).toBe(true);
      if (expected === null) {
        expect(data.crashes).toHaveLength(1);
        expect(data.crashes[0]?.compiler).toBe("tsrs (Go mode)");
        expect(data.crashes[0]?.reason).toBe("rejected compiler arguments: " + output);
        expect(data.crashes[0]?.stderrTail).toBe(output);
        expect(result.stdout.toString().includes("[Go mode unverified]")).toBe(true);
      } else {
        expect(data.crashes).toEqual([]);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
