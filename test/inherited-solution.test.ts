import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("inherited empty source selectors must not produce a successful zero-file comparison", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-inherited-solution-"));
  try {
    const write = (name: string, value: unknown) => writeFileSync(join(root, name), JSON.stringify(value));
    mkdirSync(join(root, "lib"));
    write("lib/tsconfig.json", { compilerOptions: { composite: true, types: [] }, files: ["index.ts"] });
    writeFileSync(join(root, "lib/index.ts"), 'export const n: number = "wrong";\n');
    writeFileSync(join(root, "index.ts"), 'export const n: number = "wrong";\n');
    write("files.json", { files: [] });
    write("include.json", { include: [] });
    write("source.json", { files: ["index.ts"] });
    write("glob.json", { include: ["index.ts"] });
    write("options.json", { compilerOptions: { types: [] } });
    write("chain.json", { extends: "./files" });
    const cases: { config: Record<string, unknown>; solution: boolean }[] = [
      { config: { extends: "./files" }, solution: true },
      { config: { extends: "./chain" }, solution: true },
      { config: { extends: ["./files", "./options"] }, solution: true },
      { config: { extends: "./include" }, solution: true },
      { config: { extends: ["./source", "./files"], include: [] }, solution: true },
      { config: { extends: ["./files", "./source"], include: [] }, solution: false },
      { config: { extends: ["./files", "./glob"] }, solution: false },
      { config: { extends: "./include", files: ["index.ts"] }, solution: false },
    ];
    const observed = [];
    for (const { config, solution } of cases) {
      write("tsconfig.json", { ...config, compilerOptions: { types: [] }, references: [{ path: "./lib" }] });
      const output = join(root, "report.json");
      rmSync(output, { force: true });
      const r = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--json", output], { cwd: root });
      if (solution) observed.push([r.exitCode, r.stderr.toString().includes("only lists project references"), r.stdout.toString().length === 0]);
      else {
        const { diagnostics } = JSON.parse(readFileSync(output, "utf8"));
        observed.push([r.exitCode, diagnostics.baselineCount, diagnostics.tsrsCount, diagnostics.same]);
      }
    }
    expect(observed).toEqual(cases.map(({ solution }) => solution ? [2, true, true] : [0, 1, 1, 1]));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
