import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("compiler command modes cannot replace a diagnostics comparison with help, version or config output", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-compiler-command-"));
  try {
    writeFileSync(join(root, "selected.json"), JSON.stringify({ compilerOptions: { types: [], target: "es2022" }, files: ["index.ts"] }));
    writeFileSync(join(root, "index.ts"), 'const n: number = "wrong";\nconst s: string = 42;\n');
    writeFileSync(join(root, "version.rsp"), "-V\n");
    writeFileSync(join(root, "help.rsp"), "--all\n");
    writeFileSync(join(root, "config.rsp"), "--showConfig\n");
    writeFileSync(join(root, "init.rsp"), "--init\n");
    const output = join(root, "report.json");
    const cases = [
      [], ["--version"], ["-V"], ["--help"], ["-?"], ["--all"], ["--showConfig"], ["--init"],
      ["@version.rsp"], ["@help.rsp"], ["@config.rsp"], ["@init.rsp"], ["--version", "false"], ["--strict"],
    ];
    const failures: string[] = [];
    for (const args of cases) {
      rmSync(output, { force: true }); // Each case must produce its own report.
      const r = Bun.spawnSync([process.execPath, cli, root, "-p", "selected.json", "--runs", "1", "--json", output, "--", ...args], {
        cwd: root, stdout: "pipe", stderr: "pipe",
      });
      const report = JSON.parse(readFileSync(output, "utf8"));
      const { diagnostics } = report;
      const observed = [r.exitCode, diagnostics.baselineCount, diagnostics.tsrsCount, diagnostics.same, report.crashes.length, existsSync(join(root, "tsconfig.json"))];
      if (JSON.stringify(observed) !== JSON.stringify([0, 2, 2, 2, 0, false])) {
        failures.push(`${args.join(" ") || "(default)"}: ${JSON.stringify(observed)}`);
      }
      // Isolate any baseline --init side effect from the following cases.
      rmSync(join(root, "tsconfig.json"), { force: true });
    }
    expect(failures).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
