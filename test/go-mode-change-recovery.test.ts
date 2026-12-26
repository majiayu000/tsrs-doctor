import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("Go-mode recovery is per changed occurrence, not per source line and diagnostic code", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-go-recovery-"));
  const cli = resolve(import.meta.dir, "../bin/tsrs-doctor.js");
  const fixture = (entries: string[]) => entries.map((value) => {
    const [file, message] = value.split(":");
    return `${file}.ts(1,1): error TS2322: ${message}`;
  }).join("\n");
  const baseline = ["distinct:A", "distinct:B", "duplicate:C", "duplicate:C", "one-side:D"];
  const normal = ["distinct:X", "distinct:Y", "duplicate:Z", "duplicate:Z", "one-side:W"];
  const go = ["distinct:A", "distinct:Y", "duplicate:C", "duplicate:Z", "one-side:D", "one-side:W"];
  const compiler = (name: string, regular: string[], alternate: string[]) => {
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
      "--baseline", compiler("baseline", baseline, baseline), "--tsrs", compiler("tsrs", normal, go)], { cwd: root });
    if (!existsSync(output)) throw new Error(result.stderr.toString() || result.stdout.toString());
    expect(result.exitCode).toBe(1);
    const report = JSON.parse(readFileSync(output, "utf8"));
    expect(report.crashes).toEqual([]);
    expect(report.diagnostics.changed.map((d: { goneInGoMode: boolean }) => d.goneInGoMode))
      .toEqual([true, false, false, true, false]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
