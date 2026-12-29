import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("version probes use the same project directory as timed compiler runs", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-version-cwd-"));
  try {
    const caller = join(root, "caller");
    const project = join(root, "project");
    mkdirSync(caller);
    mkdirSync(project);
    for (const [dir, baselineVersion, tsrsVersion] of [
      [caller, "Version 5.5.0", "Version 8.0.0 (tsrs)"],
      [project, "Version 7.1.2", "Version 7.1.2 (tsrs)"],
    ]) {
      writeFileSync(join(dir!, "baseline.version"), baselineVersion! + "\n");
      writeFileSync(join(dir!, "tsrs.version"), tsrsVersion! + "\n");
    }
    writeFileSync(join(project, "tsconfig.json"), '{"compilerOptions":{"noCheck":true}}');
    // These wrappers select a version by cwd, as project-local launchers can.
    for (const name of ["baseline", "tsrs"]) {
      writeFileSync(join(caller, name), `#!/bin/sh
if [ "$1" = --version ]; then cat ${name}.version; exit $?; fi
# Only the project fixture contains a tsconfig; version probes alone do not prove the timed cwd.
[ -f tsconfig.json ] || { echo "timed compiler ran outside the project" >&2; exit 3; }
# Model the project's inherited noCheck setting. Only a false override
# enables the actual type diagnostic in this synthetic compiler.
for arg in "$@"; do
  if [ "$arg" = --noCheck ]; then
    check_override=true
  elif [ "$check_override" = true ] && [ "$arg" = false ]; then
    printf '%s\\n' 'index.ts(1,1): error TS2322: synthetic mismatch'
    exit 2
  fi
done
exit 0
`, { mode: 0o755 });
    }
    for (const [pkg, name] of [["typescript", "baseline"], ["tsrs", "tsrs"]]) {
      const dir = join(project, "node_modules", pkg!);
      mkdirSync(join(dir, "lib"), { recursive: true });
      writeFileSync(join(dir, "package.json"), '{"version":"7.1.2","type":"module"}');
      writeFileSync(join(dir, "lib/getExePath.js"), `export default () => ${JSON.stringify(join(caller, name!))};`);
    }

    const output = join(root, "report.json");
    const observed = [];
    for (const [cwd, source, flags] of [
      [caller, "--explicit", ["--baseline", "./baseline", "--tsrs", "./tsrs"]],
      [caller, "project", []],
      [project, "--explicit", ["--baseline", join(caller, "baseline"), "--tsrs", join(caller, "tsrs")]],
    ] as const) {
      const run = Bun.spawnSync([process.execPath, cli, project, "--runs", "1", "--json", output, ...flags], { cwd });
      expect(run.exitCode).toBe(0);
      const report = JSON.parse(readFileSync(output, "utf8"));
      expect(report.baseline.source).toBe(source === "--explicit" ? "--baseline" : source);
      expect(report.tsrs.source).toBe(source === "--explicit" ? "--tsrs" : source);
      observed.push({
        baseline: report.baseline.name,
        baselineVersion: report.baseline.version,
        tsrsVersion: report.tsrs.version,
        warnings: report.warnings,
        args: report.args.slice(-2),
        diagnostics: report.diagnostics,
      });
    }
    const expected = {
      baseline: "tsgo",
      baselineVersion: "Version 7.1.2",
      tsrsVersion: "Version 7.1.2 (tsrs)",
      warnings: [],
      args: ["--noCheck", "false"],
      diagnostics: { baselineCount: 1, tsrsCount: 1, same: 1, missing: [], extra: [], changed: [], goModeArgs: null },
    };
    expect(observed).toEqual([expected, expected, expected]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
