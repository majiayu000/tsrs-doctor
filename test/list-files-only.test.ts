import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");
test("listFilesOnly cannot replace type checking with file-list comparison", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-list-files-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { types: [], target: "es2022" }, files: ["index.ts"] }));
    writeFileSync(join(root, "index.ts"), 'const n: number = "wrong";\n');
    writeFileSync(join(root, "response.rsp"), "--listFilesOnly\n");
    const output = join(root, "report.json");
    const cases = [[], ["--listFilesOnly"], ["--LISTFILESONLY", "true"], ["@response.rsp"], ["--listFilesOnly", "false"]];
    const observations = cases.map((args) => {
      const r = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--json", output, "--", ...args], {
        cwd: root, stdout: "pipe", stderr: "pipe",
      });
      const { diagnostics } = JSON.parse(readFileSync(output, "utf8"));
      return [r.exitCode, diagnostics.baselineCount, diagnostics.tsrsCount, diagnostics.same];
    });
    expect(observations).toEqual(cases.map(() => [0, 1, 1, 1]));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
