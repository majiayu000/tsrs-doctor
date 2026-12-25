import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("compiler watch options cannot turn a bounded comparison into watch mode", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-watch-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { types: [] }, files: ["index.ts"] }));
    writeFileSync(join(root, "index.ts"), "export function f(value) { return value; }\n");
    writeFileSync(join(root, "watch.rsp"), "--watch\n--strict\n");
    const output = join(root, "report.json");
    const cases = [
      ["--strict"], ["--strict", "--watch"], ["--strict", "-w"],
      ["--strict", "--WATCH", "true"], ["@watch.rsp"], ["--strict", "--watch", "false"],
    ];
    const actual = [];
    for (const args of cases) {
      rmSync(output, { force: true });
      const r = Bun.spawnSync([
        process.execPath, cli, root, "--runs", "1", "--timeout", "2",
        "--json", output, "--", ...args,
      ], { cwd: root, timeout: 20_000 });
      const report = JSON.parse(readFileSync(output, "utf8"));
      actual.push({
        args, exit: r.exitCode, crashes: report.crashes.map((c: { reason: string }) => c.reason),
        counts: [report.diagnostics.baselineCount, report.diagnostics.tsrsCount, report.diagnostics.same],
      });
    }
    expect(actual).toEqual(cases.map((args) => ({ args, exit: 0, crashes: [], counts: [1, 1, 1] })));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);

test("watch remains an invalid tsconfig option, not a hidden command mode", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-config-watch-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { types: [], watch: true }, files: ["index.ts"] }));
    writeFileSync(join(root, "index.ts"), 'const value: number = "wrong";\n');
    const output = join(root, "report.json");
    for (const args of [[], ["--", "--watch", "false"]]) {
      const r = Bun.spawnSync([
        process.execPath, cli, root, "--runs", "1", "--timeout", "2", "--json", output, ...args,
      ], { cwd: root, timeout: 20_000 });
      expect(r.exitCode).toBe(0);
      const { diagnostics, crashes } = JSON.parse(readFileSync(output, "utf8"));
      expect(crashes).toEqual([]);
      expect([diagnostics.baselineCount, diagnostics.tsrsCount, diagnostics.same]).toEqual([2, 2, 2]);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
