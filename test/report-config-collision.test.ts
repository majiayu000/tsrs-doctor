import { expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("report destinations cannot overwrite the selected project config", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-report-config-"));
  try {
    const config = join(root, "project", "tsconfig.json");
    const source = '{"files":["index.ts"],"compilerOptions":{"types":[]}}\n';
    const other = join(root, "report.json");
    mkdirSync(join(root, "project"));
    mkdirSync(join(root, "output"));
    writeFileSync(config, source);
    writeFileSync(join(root, "project", "index.ts"), "export {};\n");
    writeFileSync(other, "previous report\n");
    symlinkSync("project/tsconfig.json", join(root, "alias.json"));
    linkSync(config, join(root, "hardlink.md"));

    const cli = resolve(import.meta.dir, "../bin/tsrs-doctor.js");
    const run = (...args: string[]) => Bun.spawnSync([
      process.execPath, cli, ".", "-p", "project", "--runs", "1", ...args,
    ], { cwd: root });

    const collisions: [string, string[]][] = [
      ["json", ["--json", "project/tsconfig.json"]],
      ["md", ["--md", "project/tsconfig.json"]],
      ["json", ["--json", "alias.json", "--md", other]],
      ["md", ["--json", other, "--md", "hardlink.md"]],
    ];
    for (const [option, args] of collisions) {
      const result = run(...args);
      expect(result.exitCode).toBe(2);
      expect(result.stderr.toString()).toContain(`--${option} report would overwrite the selected tsconfig`);
      expect(result.stdout.toString()).toBe("");
      expect(readFileSync(config, "utf8")).toBe(source);
      expect(readFileSync(other, "utf8")).toBe("previous report\n");
    }

    // The same basename in a different directory is a valid destination.
    expect(run("--json", "output/tsconfig.json").exitCode).toBe(0);
    expect(JSON.parse(readFileSync(join(root, "output", "tsconfig.json"), "utf8")).schemaVersion).toBe(1);
    expect(readFileSync(config, "utf8")).toBe(source);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
