import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function suggestions(references: string[], folder = "project") {
  const root = mkdtempSync(join(tmpdir(), "tsrs-refs-"));
  try {
    const dir = join(root, folder);
    mkdirSync(join(dir, "configs"), { recursive: true });
    writeFileSync(join(dir, "configs", "tsconfig.json"), JSON.stringify({
      files: [], references: references.map((path) => ({ path })),
    }));
    const result = Bun.spawnSync([process.execPath, join(import.meta.dir, "../bin/tsrs-doctor.js"),
      folder, "-p", "configs"], { cwd: root });
    expect(result.exitCode).toBe(2);
    return result.stderr.toString().split("\n").filter((line) => line.startsWith("  tsrs-doctor "));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("absolute solution references are not prefixed with the config directory", () => {
  expect(suggestions(["/opt/projects/app", "../lib/tsconfig.json", "../-lib"])).toEqual([
    "  tsrs-doctor project -p /opt/projects/app",
    "  tsrs-doctor project -p lib/tsconfig.json",
    "  tsrs-doctor project --project=-lib",
  ]);
});

test("solution suggestions quote project and reference paths as single POSIX arguments", () => {
  expect(suggestions(["../client tools", "./owner's app"], "demo kit")).toEqual([
    "  tsrs-doctor 'demo kit' -p 'client tools'",
    "  tsrs-doctor 'demo kit' -p 'configs/owner'\\''s app'",
  ]);
});
