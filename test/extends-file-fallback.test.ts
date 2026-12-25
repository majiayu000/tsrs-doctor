import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("solution preflight follows compiler local extends file fallback", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-extends-fallback-"));
  try {
    const cases = [
      { base: "base", entry: "directory", solution: true },
      { base: "base.txt", entry: "directory", solution: true },
      { base: "base", entry: "missing", solution: true },
      { base: "base.JSON", entry: "directory", solution: true },
      { base: "base", entry: "file", solution: false },
      { base: "explicit.json", entry: "missing", solution: false },
      { base: "explicit.json", entry: "directory", solution: false },
      { base: "explicit.json", entry: "file", solution: false },
    ] as const;
    const observed = [];
    for (const [i, { base, entry }] of cases.entries()) {
      const dir = join(root, String(i));
      mkdirSync(join(dir, "lib"), { recursive: true });
      const write = (path: string, data: unknown) => writeFileSync(join(dir, path), JSON.stringify(data));
      write("lib/tsconfig.json", { compilerOptions: { composite: true, types: [] }, files: ["index.ts"] });
      writeFileSync(join(dir, "lib/index.ts"), "export const lib = 1;\n");
      writeFileSync(join(dir, "index.ts"), 'export const n: number = "wrong";\n');
      write(base + ".json", { files: [] });
      if (entry === "directory") mkdirSync(join(dir, base));
      if (entry === "file") write(base, { files: ["index.ts"] });
      write("tsconfig.json", { extends: "./" + base, compilerOptions: { types: [] }, references: [{ path: "./lib" }] });
      const output = join(dir, "report.json");
      const result = Bun.spawnSync([process.execPath, cli, dir, "--runs", "1", "--json", output], { cwd: dir });
      const rejected = result.stderr.toString().includes("only lists project references");
      if (!existsSync(output)) {
        observed.push([result.exitCode, rejected, null]);
      } else {
        const { diagnostics } = JSON.parse(readFileSync(output, "utf8"));
        observed.push([result.exitCode, rejected, [diagnostics.baselineCount, diagnostics.tsrsCount]]);
      }
    }
    expect(observed).toEqual(cases.map(({ base, entry, solution }) => solution
      ? [2, true, null]
      : [0, false, base.endsWith(".json") && entry !== "file" ? [2, 2] : [1, 1]]));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
