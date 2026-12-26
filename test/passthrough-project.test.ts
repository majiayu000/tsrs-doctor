import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("compiler passthrough cannot override the validated and reported project", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-passthrough-project-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ files: ["clean.ts"] }));
    writeFileSync(join(root, "other.json"), JSON.stringify({ files: ["error.ts"] }));
    writeFileSync(join(root, "clean.ts"), "export {};\n");
    writeFileSync(join(root, "error.ts"), 'const n: number = "wrong";\n');
    const report = join(root, "report.json");
    const run = (...args: string[]) => Bun.spawnSync([
      process.execPath, cli, root, "--runs", "1", "--json", report, ...args,
    ], { cwd: root, stdout: "pipe", stderr: "pipe" });

    // Separate native configs make the mismatch observable in the real compiler report.
    expect(run().exitCode).toBe(0);
    const original = readFileSync(report, "utf8");
    expect(JSON.parse(original)).toMatchObject({ tsconfig: "tsconfig.json", diagnostics: { baselineCount: 0, tsrsCount: 0 } });
    const failures: string[] = [];
    for (const args of [
      ["--project", "other.json"], ["-p", "other.json"], ["--PROJECT", "other.json"],
      ["-P", "other.json"], ["--p", "other.json"], ["-project", "other.json"],
    ]) {
      const result = run("--", ...args);
      if (result.exitCode !== 2 || !result.stderr.toString().includes("before --") ||
          result.stdout.toString() !== "" || /run 1\//.test(result.stderr.toString()) ||
          readFileSync(report, "utf8") !== original) {
        const actual = JSON.parse(readFileSync(report, "utf8"));
        failures.push(`${args[0]}: exit=${result.exitCode}, reported=${actual.tsconfig}, diagnostics=${actual.diagnostics.baselineCount}`);
      }
      writeFileSync(report, original);
    }
    expect(failures).toEqual([]);

    // The documented doctor -p is still the way to select an alternate config.
    const control = run("-p", "other.json", "--", "--pretty", "false");
    expect(control.exitCode).toBe(0);
    expect(JSON.parse(readFileSync(report, "utf8"))).toMatchObject({
      tsconfig: "other.json", diagnostics: { baselineCount: 1, tsrsCount: 1, same: 1 },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a response file cannot replace Doctor's selected project but retains other options", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-response-project-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ files: ["selected.ts"] }));
    writeFileSync(join(root, "alternate.json"), JSON.stringify({ files: ["alternate.ts"] }));
    writeFileSync(join(root, "selected.ts"), "export function selected(value) { return value; }\n");
    writeFileSync(join(root, "alternate.ts"), 'export const a: number = "wrong", b: number = "wrong";\n');
    writeFileSync(join(root, "response.rsp"), "--project alternate.json\n--strict\n--noEmit false\n");
    const output = join(root, "report.json");
    const result = Bun.spawnSync([
      process.execPath, cli, root, "--runs", "1", "--json", output, "--", "@response.rsp",
    ], { cwd: root, stdout: "pipe", stderr: "pipe" });
    const report = JSON.parse(readFileSync(output, "utf8"));
    expect(result.exitCode).toBe(0);
    // Only selected.ts with --strict has one diagnostic; alternate.ts has two.
    expect(report).toMatchObject({
      tsconfig: "tsconfig.json", diagnostics: { baselineCount: 1, tsrsCount: 1, same: 1 },
    });
    expect(report.args).toEqual(["@response.rsp", "-p", "tsconfig.json", "--noEmit", "--pretty", "false", "--diagnostics", "false", "--extendedDiagnostics", "false", "--listFiles", "false", "--explainFiles", "false", "--traceResolution", "false", "--listFilesOnly", "false", "--watch", "false", "--help", "false", "--all", "false", "--version", "false", "--showConfig", "false", "--init", "false", "--noCheck", "false"]);
    expect(existsSync(join(root, "selected.js"))).toBe(false);
    expect(existsSync(join(root, "alternate.js"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
