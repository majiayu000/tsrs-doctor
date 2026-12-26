import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("an empty references list does not hide the compilers' empty-files diagnostic", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-empty-references-"));
  try {
    mkdirSync(join(root, "lib"));
    writeFileSync(join(root, "lib", "tsconfig.json"), JSON.stringify({ compilerOptions: { composite: true, types: [] }, files: ["a.ts"] }));
    writeFileSync(join(root, "lib", "a.ts"), "export {};");
    writeFileSync(join(root, "a.ts"), 'const n: number = "wrong";\n');
    writeFileSync(join(root, "base.json"), JSON.stringify({ files: [] }));
    const cases: { config: Record<string, unknown>; expectation: number | "solution" }[] = [
      { config: { files: [] }, expectation: 1 },
      { config: { files: [], references: [] }, expectation: 1 },
      { config: { files: [], include: [], references: [] }, expectation: 1 },
      { config: { files: [], extends: "./base", references: [] }, expectation: "solution" },
      { config: { files: [], include: ["a.ts"], references: [] }, expectation: 2 },
      { config: { files: ["a.ts"], references: [] }, expectation: 1 },
      { config: { files: [], references: [{ path: "./lib" }] }, expectation: "solution" },
      { config: { files: [], include: [], references: [{ path: "./lib" }] }, expectation: "solution" },
    ];
    const observed = [];
    const output = join(root, "report.json");
    for (const { config } of cases) {
      writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { types: [] }, ...config }));
      rmSync(output, { force: true });
      const r = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--json", output], { cwd: root });
      const rejected = r.stderr.toString().includes("only lists project references");
      if (!existsSync(output)) {
        observed.push([r.exitCode, rejected, null]);
      } else {
        const { diagnostics } = JSON.parse(readFileSync(output, "utf8"));
        observed.push([r.exitCode, rejected, [diagnostics.baselineCount, diagnostics.tsrsCount, diagnostics.same]]);
      }
    }
    expect(observed).toEqual(cases.map(({ expectation }) => expectation === "solution"
      ? [2, true, null]
      : [0, false, [expectation, expectation, expectation]]));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
