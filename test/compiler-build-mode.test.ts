import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("build-mode passthrough does not benchmark argument errors as identical diagnostics", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-build-mode-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { types: [] }, files: ["a.ts"] }));
    writeFileSync(join(root, "a.ts"), 'export const n: number = "wrong";\nexport const s: string = 42;\n');
    writeFileSync(join(root, "build.rsp"), "--build\n");
    writeFileSync(join(root, "short.rsp"), "-b\n");
    writeFileSync(join(root, "nested.rsp"), "@build.rsp\n");
    writeFileSync(join(root, "normal.rsp"), "--strict\n");
    const report = join(root, "report.json");
    const run = (...args: string[]) => Bun.spawnSync([
      process.execPath, cli, root, "--runs", "1", "--json", report, "--", ...args,
    ], { cwd: root });

    expect(run("@normal.rsp").exitCode).toBe(0);
    const previous = readFileSync(report, "utf8");
    expect(JSON.parse(previous).diagnostics).toMatchObject({ baselineCount: 2, tsrsCount: 2, same: 2 });
    const invalid = [
      ["--build"], ["-b"], ["--strict", "--BUILD"], ["@build.rsp"], ["@nested.rsp"], ["@short.rsp"],
      ["--unknown-doctor-option"], ["--strictNulChecks"],
    ];
    for (const args of invalid) {
      const result = run(...args);
      expect(result.exitCode).toBe(2);
      expect(result.stderr.toString()).toMatch(/compiler build mode|rejected compiler arguments: error TS(?:502[35]|6369):/);
      expect(result.stdout.toString()).toBe("");
      expect(readFileSync(report, "utf8")).toBe(previous);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
