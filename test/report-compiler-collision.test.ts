import { expect, test } from "bun:test";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test.skipIf(process.platform === "win32")("reports cannot overwrite explicitly selected compilers", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-compiler-output-"));
  try {
    mkdirSync(join(root, "bin/subdir"), { recursive: true });
    mkdirSync(join(root, "output", "nested"), { recursive: true });
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const stub = '#!/bin/sh\necho probe >> calls\nif [ "$1" = --version ]; then echo "Version 7.1.0"; fi\nexit 0\n';
    writeFileSync(join(root, "bin/base"), stub, { mode: 0o755 });
    writeFileSync(join(root, "bin/tsrs"), stub, { mode: 0o755 });
    writeFileSync(join(root, "companion"), "old report");
    symlinkSync("../bin/tsrs", join(root, "output/symlink"));
    linkSync(join(root, "bin/base"), join(root, "output/hardlink"));
    symlinkSync("../output/nested", join(root, "bin/link"));
    symlinkSync("../bin/subdir", join(root, "output/reverse"));
    const run = (base: string, ...options: string[]) => Bun.spawnSync([
      process.execPath, cli, ".", "--runs", "1", "--baseline", base, "--tsrs", "bin/tsrs", ...options,
    ], { cwd: root });
    const cases = [
      ["bin/base", "json", "baseline", "--json", "bin/base"],
      ["bin/base", "md", "tsrs", "--md", "bin/tsrs"],
      ["bin/base", "json", "baseline", "--json", "output/hardlink", "--md", "companion"],
      ["bin/base", "md", "tsrs", "--json", "companion", "--md", "output/symlink"],
      ["bin/base", "json", "baseline", "--json", "output/reverse/../base"],
      ["bin/link/../base", "md", "baseline", "--md", "bin/base"],
    ] as const;
    for (const [base, report, compiler, ...args] of cases) {
      const r = run(base, ...args);
      expect(r.exitCode).toBe(2);
      expect(r.stderr.toString()).toContain(`--${report} report would overwrite the --${compiler} compiler`);
      expect(r.stdout.toString()).toBe("");
      expect(existsSync(join(root, "calls"))).toBe(false);
      expect(readFileSync(join(root, "bin/base"), "utf8")).toBe(stub);
      expect(readFileSync(join(root, "bin/tsrs"), "utf8")).toBe(stub);
      expect(readFileSync(join(root, "companion"), "utf8")).toBe("old report");
    }
    // A report path follows the OS through the symlink; it names output/base, not bin/base.
    for (const output of ["output/base", "bin/link/../base"]) {
      expect(run("bin/base", "--json", output).exitCode).toBe(0);
      expect(JSON.parse(readFileSync(join(root, "output/base"), "utf8")).schemaVersion).toBe(1);
      expect(readFileSync(join(root, "bin/base"), "utf8")).toBe(stub);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
