import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

function withCompilerHelper(run: (helper: string, fake: string, cli: () => { exitCode: number; stdout: string; stderr: string }) => void) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tsrs-doctor-helper-")));
  try {
    const pkg = join(root, "node_modules", "typescript");
    const helper = join(pkg, "lib", "getExePath.js");
    const fake = join(root, "fake-compiler");
    mkdirSync(join(pkg, "lib"), { recursive: true });
    writeFileSync(join(root, "tsconfig.json"), "{}");
    writeFileSync(join(pkg, "package.json"), '{"version":"7.0.0","type":"module"}');
    writeFileSync(fake, '#!/bin/sh\n[ "$1" != "--version" ] || echo "Version 7.0.0"\n', { mode: 0o755 });
    run(helper, fake, () => {
      const result = Bun.spawnSync([
        process.execPath, resolve(import.meta.dir, "../src/cli.ts"), ".", "--tsrs", fake, "--runs", "1",
      ], { cwd: root, stdout: "pipe", stderr: "pipe" });
      return { exitCode: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("an initialization failure in the installed compiler helper is reported without a runtime stack", () => {
  withCompilerHelper((helper, _fake, run) => {
    writeFileSync(helper, 'throw new Error("test helper initialization failed");');
    const result = run();
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toBe(
      `tsrs-doctor: ${helper}: test helper initialization failed\n`,
    );
  });
});

test("a compiler helper must return a non-empty binary path", () => {
  withCompilerHelper((helper, _fake, run) => {
    for (const value of ["undefined", '""', "{}"]) {
      writeFileSync(helper, `export default () => (${value});`);
      const result = run();
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toBe(
        `tsrs-doctor: ${helper}: expected a non-empty binary path\n`,
      );
    }
  });
});

test("a valid installed compiler helper supplies the timed baseline", () => {
  withCompilerHelper((helper, fake, run) => {
    const baseline = fake + "-baseline";
    const diagnostic = "project.ts(1,1): error TS2322: helper baseline";
    writeFileSync(baseline, [
      "#!/bin/sh",
      'if [ "$1" = --version ]; then echo "Version 7.0.0"; exit 0; fi',
      `echo "${diagnostic}"`,
      "exit 2",
      "",
    ].join("\n"), { mode: 0o755 });
    writeFileSync(helper, `export default () => ${JSON.stringify(baseline)};`);
    const result = run();
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(`(project: ${baseline})`);
    expect(result.stdout).toContain(`- ${diagnostic}`);
  });
});
