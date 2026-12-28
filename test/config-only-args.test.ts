import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

for (const [flag, value, code, message] of [
  ["--paths", "{}", 6064, "Option 'paths' can only be specified in 'tsconfig.json' file or set to 'null' on command line."],
  ["--composite", "true", 6230, "Option 'composite' can only be specified in 'tsconfig.json' file or set to 'false' or 'null' on command line."],
] as const) {
  test(`config-only option rejected with TS${code} cannot produce parity`, () => {
    const root = mkdtempSync(join(tmpdir(), "doctor-config-only-"));
    try {
      const bin = join(root, "compiler");
      const json = join(root, "report.json");
      const md = join(root, "report.md");
      const diagnostic = `error TS${code}: ${message}`;
      writeFileSync(join(root, "tsconfig.json"), "{}\n");
      writeFileSync(join(root, "args.rsp"), `${flag} ${value}\n`);
      writeFileSync(json, "previous json\n");
      writeFileSync(md, "previous markdown\n");
      const compiler = (stdout: string) => writeFileSync(bin,
        `#!/bin/sh
if [ "$1" = "--version" ]; then echo 'Version 7.1.0'; exit 0; fi
cat <<'OUT'
${stdout}
OUT
exit 1
`, { mode: 0o755 });
      const run = (...extra: string[]) => Bun.spawnSync([process.execPath, cli, root, "--runs", "1",
        "--baseline", bin, "--tsrs", bin, "--json", json, "--md", md, "--", ...extra], { cwd: root });
      compiler(diagnostic);
      for (const args of [["@args.rsp"], [flag, value]]) {
        const result = run(...args);
        expect(result.exitCode).toBe(2);
        expect(result.stderr.toString()).toContain(`rejected compiler arguments: ${diagnostic}`);
        expect(result.stdout.toString()).toBe("");
        expect(readFileSync(json, "utf8")).toBe("previous json\n");
        expect(readFileSync(md, "utf8")).toBe("previous markdown\n");
      }
      compiler(`tsconfig.json(1,1): ${diagnostic}`);
      expect(run("--strict").exitCode).toBe(0);
      expect(JSON.parse(readFileSync(json, "utf8")).diagnostics).toMatchObject({ same: 1 });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 15_000);
}
