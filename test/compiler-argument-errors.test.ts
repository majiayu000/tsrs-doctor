import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("source arguments and malformed option values cannot produce a parity report", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-compiler-arguments-"));
  try {
    const config = join(root, "tsconfig.json");
    const json = join(root, "report.json");
    const md = join(root, "report.md");
    writeFileSync(config, JSON.stringify({ compilerOptions: { types: [] }, files: ["index.ts"] }));
    writeFileSync(join(root, "index.ts"), 'const n: number = "wrong";\n');
    writeFileSync(join(root, "files.rsp"), "index.ts\n");
    writeFileSync(join(root, "nested.rsp"), "@files.rsp\n");
    writeFileSync(join(root, "value.rsp"), "--target\n");

    const run = (...extra: string[]) => Bun.spawnSync([
      process.execPath, cli, root, "--runs", "1", "--json", json, "--md", md, "--", ...extra,
    ], { cwd: root, stdout: "pipe", stderr: "pipe" });

    expect(run("--target", "es2022").exitCode).toBe(0);
    const goodJson = readFileSync(json, "utf8");
    const goodMd = readFileSync(md, "utf8");
    expect(JSON.parse(goodJson).diagnostics).toMatchObject({ baselineCount: 1, tsrsCount: 1, same: 1 });

    const cases: [string[], number][] = [
      [["index.ts"], 5042], [["@nested.rsp"], 5042],
      [["--target", "not-a-target"], 6046], [["@value.rsp"], 6044],
    ];
    for (const [args, code] of cases) {
      const result = run(...args);
      expect(result.exitCode).toBe(2);
      expect(result.stderr.toString()).toContain(`rejected compiler arguments: error TS${code}:`);
      expect(result.stdout.toString()).toBe("");
      expect(readFileSync(json, "utf8")).toBe(goodJson);
      expect(readFileSync(md, "utf8")).toBe(goodMd);
    }

    // The same code in a project file is an ordinary, comparable diagnostic.
    writeFileSync(config, JSON.stringify({ compilerOptions: { types: [], target: "not-a-target" }, files: ["index.ts"] }));
    expect(run("--strict").exitCode).toBe(0);
    expect(JSON.parse(readFileSync(json, "utf8")).diagnostics).toMatchObject({ baselineCount: 2, tsrsCount: 2, same: 2 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
