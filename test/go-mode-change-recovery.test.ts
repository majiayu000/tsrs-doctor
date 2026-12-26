import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Report } from "../src/report.ts";

test("Go-mode recovery is per changed occurrence, not per source line and diagnostic code", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-go-recovery-"));
  const cli = resolve(import.meta.dir, "../bin/tsrs-doctor.js");
  const cases = [
    { file: "distinct", baseline: "AB", normal: "XY", go: "AY", gone: [true, false] },
    { file: "duplicate", baseline: "CC", normal: "ZZ", go: "CZ", gone: [false, true] },
    { file: "one-side", baseline: "D", normal: "W", go: "DW", gone: [false] },
    { file: "shared-left", baseline: "AA", normal: "XY", go: "AY", gone: [true, false] },
    { file: "shared-right", baseline: "AB", normal: "XX", go: "AX", gone: [true, false] },
    { file: "tail-left", baseline: "AA", normal: "X", go: "AX", gone: [false] },
    { file: "tail-right", baseline: "A", normal: "XX", go: "X", gone: [false] },
  ];
  type Mode = "baseline" | "normal" | "go";
  const fixture = (mode: Mode) => cases.flatMap((c) =>
    [...c[mode]].map((message) => `${c.file}.ts(1,1): error TS2322: ${message}`)
  ).join("\n");
  const compiler = (name: string, regular: Mode, alternate: Mode) => {
    const path = join(root, name);
    writeFileSync(path, `#!/bin/sh
if [ "$1" = "--version" ]; then echo 'Version 7.1.0'; exit 0; fi
case " $* " in
  *" --checkerAssignment go "*) cat <<'DIAGNOSTICS'
${fixture(alternate)}
DIAGNOSTICS
  ;;
  *) cat <<'DIAGNOSTICS'
${fixture(regular)}
DIAGNOSTICS
  ;;
esac
exit 2
`, { mode: 0o755 });
    return path;
  };
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const output = join(root, "report.json");
    const result = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--json", output,
      "--baseline", compiler("baseline", "baseline", "baseline"), "--tsrs", compiler("tsrs", "normal", "go")], { cwd: root });
    if (!existsSync(output)) throw new Error(result.stderr.toString() || result.stdout.toString());
    expect(result.exitCode).toBe(1);
    const report: Report = JSON.parse(readFileSync(output, "utf8"));
    expect(report.crashes).toEqual([]);
    for (const { file, gone } of cases) {
      const changes = report.diagnostics.changed.filter((d) => d.baselineText.startsWith(file + ".ts("));
      expect(changes.map((d) => d.goneInGoMode), file).toEqual(gone);
    }
    expect(report.diagnostics.missing).toMatchObject([{ goneInGoMode: true }]);
    expect(report.diagnostics.extra).toMatchObject([{ goneInGoMode: true }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
