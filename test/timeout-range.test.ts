import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test.each(["2147483", "2147484", "9007199254740991"])(
  "validates that --timeout %s fits the subprocess timer before compiler discovery",
  (timeout) => {
    const dir = mkdtempSync(join(tmpdir(), "tsrs-timeout-range-"));
    try {
      writeFileSync(join(dir, "tsconfig.json"), "{}");
      const marker = join(dir, "compiler-ran");
      const compiler = join(dir, "compiler");
      writeFileSync(compiler, [
        "#!/bin/sh",
        'echo ran > compiler-ran',
        'if [ "$1" = "--version" ]; then echo "Version 7.1.0"; fi',
        "exit 0",
        "",
      ].join("\n"), { mode: 0o755 });
      const result = Bun.spawnSync([
        process.execPath, cli, ".", "--runs", "1", "--timeout", timeout,
        "--baseline", compiler, "--tsrs", compiler,
      ], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      if (timeout === "2147483") {
        expect(result.exitCode).toBe(0);
        expect(existsSync(marker)).toBe(true);
      } else {
        expect(result.exitCode).toBe(2);
        expect(result.stderr.toString()).toContain("--timeout must be at most 2147483 seconds");
        expect(existsSync(marker)).toBe(false);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
