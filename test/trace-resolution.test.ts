import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const cli = resolve(import.meta.dir, "../src/cli.ts");
test("module resolution traces are not type diagnostics", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-trace-"));
  try {
    writeFileSync(join(root, "index.ts"), 'import { n } from "./dep";\nconst s: string = n;\n');
    writeFileSync(join(root, "dep.ts"), 'export const n = 1;\n');
    writeFileSync(join(root, "base.json"), '{"compilerOptions":{"traceResolution":true}}');
    writeFileSync(join(root, "response.rsp"), "--traceResolution\n");
    const output = join(root, "report.json");
    const cases = [
      { config: {}, args: [] },
      { config: {}, args: ["--traceResolution"] },
      { config: {}, args: ["--TRACERESOLUTION", "true"] },
      { config: {}, args: ["@response.rsp"] },
      { config: { extends: "./base.json" }, args: [] },
      { config: { compilerOptions: { traceResolution: true } }, args: [] },
      { config: { extends: "./base.json" }, args: ["--traceResolution", "false"] },
    ];
    const observations = cases.map(({config, args}) => {
      writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
        ...config, compilerOptions: { types: [], target: "es2022", module: "esnext", moduleResolution: "bundler", ...config.compilerOptions }, files: ["index.ts"],
      }));
      const r = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--json", output, "--", ...args], { cwd: root });
      const { diagnostics, crashes } = JSON.parse(readFileSync(output, "utf8"));
      return [r.exitCode, diagnostics.baselineCount, diagnostics.tsrsCount, diagnostics.same, crashes.length];
    });
    expect(observations).toEqual(cases.map(() => [0, 1, 1, 1, 0]));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
