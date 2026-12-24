import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("noCheck cannot silently replace a diagnostic comparison with a skipped type check", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-no-check-"));
  try {
    writeFileSync(join(root, "index.ts"), 'const n: number = "wrong";\n');
    writeFileSync(join(root, "response.rsp"), "--noCheck\n");
    writeFileSync(join(root, "base.json"), JSON.stringify({ compilerOptions: { noCheck: true } }));
    const output = join(root, "report.json");
    const cases = [
      { config: {}, args: [] },
      { config: {}, args: ["--noCheck"] },
      { config: {}, args: ["--NOCHECK", "true"] },
      { config: {}, args: ["@response.rsp"] },
      { config: { extends: "./base.json" }, args: [] },
      { config: { compilerOptions: { noCheck: true } }, args: [] },
      { config: { extends: "./base.json" }, args: ["--noCheck", "false"] },
    ];
    const observations = cases.map(({ config, args }) => {
      writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
        ...config, compilerOptions: { types: [], target: "es2022", ...config.compilerOptions }, files: ["index.ts"],
      }));
      const result = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--json", output, "--", ...args], {
        cwd: root, stdout: "pipe", stderr: "pipe",
      });
      const { diagnostics, crashes } = JSON.parse(readFileSync(output, "utf8"));
      return [result.exitCode, diagnostics.baselineCount, diagnostics.tsrsCount, diagnostics.same, crashes.length];
    });
    expect(observations).toEqual(cases.map(() => [0, 1, 1, 1, 0]));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);

test("noCheck override respects explicit baseline version support", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-no-check-baseline-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const baseline = join(root, "baseline");
    const compiler = join(root, "tsrs");
    const output = join(root, "report.json");
    for (const [version, supported] of [
      ["5.5.4", false], ["5.6.0-beta", true], ["6.0.1", true], ["7.1.0", true], ["unknown", false],
    ] as const) {
      // Model older tsc's unknown-option behavior instead of making the
      // synthetic baseline accept every option like an unrestricted wrapper.
      writeFileSync(baseline, [
        "#!/bin/sh",
        `if [ "$1" = "--version" ]; then echo "Version ${version}"; exit 0; fi`,
        'for argument in "$@"; do',
        '  if [ "$argument" = "--noCheck" ]; then',
        supported ? "    exit 0" : '    echo "error TS5023: Unknown compiler option --noCheck."; exit 1',
        "  fi",
        "done",
        supported ? "exit 3" : "exit 0",
        "",
      ].join("\n"), { mode: 0o755 });
      writeFileSync(compiler, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Version 7.1.0"; fi\n', { mode: 0o755 });
      const result = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--baseline", baseline, "--tsrs", compiler, "--json", output], {
        cwd: root, stdout: "pipe", stderr: "pipe",
      });
      expect(result.exitCode).toBe(0);
      const report = JSON.parse(readFileSync(output, "utf8"));
      expect(report.args.includes("--noCheck")).toBe(supported);
      expect(report.diagnostics).toMatchObject({ baselineCount: 0, tsrsCount: 0, same: 0 });
      expect(report.crashes).toEqual([]);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
