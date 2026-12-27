import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("unreadable explicit response file paths cannot produce compiler parity or timing reports", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-response-read-"));
  try {
    const config = join(root, "tsconfig.json");
    const report = join(root, "report.json");
    writeFileSync(config, JSON.stringify({ compilerOptions: { types: [] }, files: ["index.ts"] }));
    writeFileSync(join(root, "index.ts"), 'const n: number = "wrong";\n');
    mkdirSync(join(root, "directory.rsp"));
    symlinkSync("missing.rsp", join(root, "broken.rsp"));
    writeFileSync(join(root, "space file.rsp"), "--strict\n");
    const run = (...args: string[]) => Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--json", report, "--", ...args], { cwd: root });
    const good = run("@space file.rsp");
    expect(good.exitCode).toBe(0);
    const before = readFileSync(report, "utf8");
    expect(JSON.parse(before).diagnostics).toMatchObject({ baselineCount: 1, tsrsCount: 1, same: 1 });
    for (const arg of ["@missing.rsp", "@directory.rsp", "@broken.rsp", "@"+join(root, "absent.rsp")]) {
      const bad = run(arg);
      expect(bad.exitCode).toBe(2);
      expect(bad.stderr.toString()).toContain("cannot read compiler response file:");
      expect(bad.stdout.toString()).toBe("");
      expect(readFileSync(report, "utf8")).toBe(before);
    }
    const second = run("@space file.rsp", "@missing.rsp");
    expect(second.exitCode).toBe(2);
    expect(second.stderr.toString()).toContain("cannot read compiler response file:");
    expect(readFileSync(report, "utf8")).toBe(before);
    // An @token consumed as an option value is not a response file.
    const optionValue = run("--baseUrl", "@scope");
    expect([0, 1]).toContain(optionValue.exitCode);
    expect(JSON.parse(readFileSync(report, "utf8")).perf).not.toBeNull();
    // A genuine missing extends file is not an unreadable CLI response file.
    writeFileSync(config, JSON.stringify({ extends: "./missing.json", compilerOptions: { types: [] }, files: ["index.ts"] }));
    const projectError = run("@space file.rsp");
    const data = JSON.parse(readFileSync(report, "utf8"));
    expect([0, 1]).toContain(projectError.exitCode);
    expect(data.perf).not.toBeNull();
    expect(data.diagnostics.baselineCount).toBe(2);
    expect(data.diagnostics.tsrsCount).toBe(2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
