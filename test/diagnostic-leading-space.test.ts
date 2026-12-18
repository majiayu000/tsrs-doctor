import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { alignDiagnostics, parseDiagnostics } from "../src/diagnostics.ts";

test("a complete diagnostic header takes precedence over continuation indentation", () => {
  const first = "a.ts(1,2): error TS2322: first";
  const second = " b.ts(3,4): error TS2322: second\n  More detail.";
  const diagnostics = parseDiagnostics(first + "\n" + second);
  expect(diagnostics[1]).toMatchObject({ file: " b.ts", line: 3, col: 4, text: "second\nMore detail." });
  expect(alignDiagnostics(diagnostics, parseDiagnostics(second + "\n" + first))).toEqual({
    same: 2, missing: [], extra: [], changed: [],
  });
});

test("CLI counts both errors in source files whose names start with a space", () => {
  const dir = mkdtempSync(join(tmpdir(), "tsrs-doctor-space-"));
  try {
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { types: [], target: "esnext" } }));
    for (const name of [" one.ts", " two.ts"]) {
      writeFileSync(join(dir, name), 'export const value: number = "text";\n');
    }
    const report = join(dir, "report.json");
    const cli = resolve(import.meta.dir, "../src/cli.ts");
    const result = Bun.spawnSync([process.execPath, cli, dir, "--runs", "1", "--json", report]);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(readFileSync(report, "utf8")).diagnostics).toMatchObject({
      baselineCount: 2, tsrsCount: 2, same: 2,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
