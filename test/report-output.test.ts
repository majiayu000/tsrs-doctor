import { expect, test } from "bun:test";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const mode of ["relative", "hardlink", "linked directory"]) {
  test(`reject a shared JSON/Markdown output before measuring (${mode})`, () => {
    const root = mkdtempSync(join(tmpdir(), "tsrs-report-"));
    try {
      writeFileSync(join(root, "tsconfig.json"), "{}");
      const report = join(root, "existing.out");
      const alias = mode === "relative" ? "./existing.out" : mode === "hardlink" ? "other.out" : "alias/existing.out";
      if (mode === "linked directory") {
        symlinkSync(root, join(root, "alias"), "dir");
      } else {
        writeFileSync(report, "previous report");
        if (mode === "hardlink") linkSync(report, join(root, alias));
      }
      const result = Bun.spawnSync([process.execPath, join(import.meta.dir, "../bin/tsrs-doctor.js"),
        "--runs", "1", "--json", report, "--md", alias],
        { cwd: root });
      expect(result.exitCode).toBe(2);
      expect(result.stderr.toString()).toContain("--json and --md must write to different files");
      expect(result.stderr.toString()).not.toContain("run 1/");
      if (mode === "linked directory") expect(existsSync(report)).toBe(false);
      else expect(readFileSync(report, "utf8")).toBe("previous report");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

test("a dangling symlink can target the JSON file that would be created first", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-report-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    symlinkSync("future.json", join(root, "alias.md"));
    const result = Bun.spawnSync([process.execPath, join(import.meta.dir, "../bin/tsrs-doctor.js"),
      "--runs", "1", "--json", "future.json", "--md", "alias.md"], { cwd: root });
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("--json and --md must write to different files");
    expect(existsSync(join(root, "future.json"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("relative symlink targets use their physical directory, even through another link", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-report-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    mkdirSync(join(root, "real/nested"), { recursive: true });
    symlinkSync("real/nested", join(root, "alias"), "dir");
    symlinkSync("../future.json", join(root, "real/nested/linked.md"));
    symlinkSync("alias/linked.md", join(root, "two.md"));
    const result = Bun.spawnSync([process.execPath, join(import.meta.dir, "../bin/tsrs-doctor.js"),
      "--runs", "1", "--json", "real/future.json", "--md", "two.md"], { cwd: root });
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("--json and --md must write to different files");
    expect(existsSync(join(root, "real/future.json"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
