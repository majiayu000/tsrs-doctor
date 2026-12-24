import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("compiler file listings cannot masquerade as type diagnostics", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-list-output-"));
  try {
    writeFileSync(join(root, "index.ts"), 'const n: number = "wrong";\n');
    writeFileSync(join(root, "response.rsp"), "--explainFiles\n");
    writeFileSync(join(root, "base.json"), JSON.stringify({compilerOptions: { listFiles: true, explainFiles: true }}));
    const output = join(root, "report.json");
    const cases = [
      {config: {}, args: []},
      {config: {}, args: ["--listFiles"]},
      {config: {}, args: ["--EXPLAINFILES"]},
      {config: {}, args: ["@response.rsp"]},
      {config: {extends: "./base.json"}, args: []},
      {config: {extends: "./base.json"}, args: ["--listFiles", "false", "--explainFiles", "false"]},
    ];
    const observations = cases.map(({config,args}) => {
      writeFileSync(join(root, "tsconfig.json"), JSON.stringify({...config, compilerOptions: { types: [], target: "es2022" }, files: ["index.ts"]}));
      const r = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--json", output, "--", ...args], {cwd:root, stdout:"pipe", stderr:"pipe"});
      const {diagnostics} = JSON.parse(readFileSync(output, "utf8"));
      return [r.exitCode, diagnostics.baselineCount, diagnostics.tsrsCount, diagnostics.same];
    });
    expect(observations).toEqual(cases.map(() => [0,1,1,1]));
  } finally {
    rmSync(root, {recursive:true, force:true});
  }
}, 20_000);
