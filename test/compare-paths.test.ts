import { afterEach, beforeEach, expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tsrs-compare-paths-"));
  writeFileSync(join(root, "tsconfig.json"), '{"files":["a.ts"]}');
  writeFileSync(join(root, "a.ts"), "export {};\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function compare(...args: string[]) {
  return Bun.spawnSync([process.execPath, cli, "--runs", "1", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
}

for (const flag of ["--json", "--md", "--baseline", "--tsrs", "--project"]) {
  test("compare rejects an empty path for " + flag + " before timing either compiler", () => {
    const result = compare(flag, "");
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain(flag);
    expect(result.stderr.toString()).not.toContain("run 1/1");
  });
}

test("omitted paths still use defaults and report filenames are not trimmed", () => {
  const name = " report file.json";
  expect(compare("--json", name).exitCode).toBe(0);
  expect(JSON.parse(readFileSync(join(root, name), "utf8")).tsconfig).toBe("tsconfig.json");
});

test("compare rejects a shared JSON and Markdown destination before timing", () => {
  const name = "existing-report";
  const sentinel = "keep the previous contents\n";
  writeFileSync(join(root, name), sentinel);
  const result = compare("--json", name, "--md", join(root, name));
  expect(result.exitCode).toBe(2);
  expect(result.stderr.toString()).toContain("--json and --md must use different output paths");
  expect(result.stderr.toString()).not.toContain("run 1/1");
  expect(readFileSync(join(root, name), "utf8")).toBe(sentinel);
});

test("compare writes both reports when their destinations are distinct", () => {
  const result = compare("--json", "report.json", "--md", "report.md");
  expect(result.exitCode).toBe(0);
  expect(JSON.parse(readFileSync(join(root, "report.json"), "utf8")).tsconfig).toBe("tsconfig.json");
  expect(readFileSync(join(root, "report.md"), "utf8")).toContain("tsrs-doctor");
});

test("compare distinguishes raw parent traversal across a directory alias", () => {
  mkdirSync(join(root, "nested", "child"), { recursive: true });
  symlinkSync("nested/child", join(root, "alias"), "dir");
  const same = compare("--json", "alias/../shared", "--md", "nested/shared");
  expect(same.exitCode).toBe(2);
  expect(same.stderr.toString()).toContain("--json and --md must use different output paths");

  const distinct = compare("--json", "alias/../report", "--md", "report");
  expect(distinct.exitCode).toBe(0);
  expect(JSON.parse(readFileSync(join(root, "nested/report"), "utf8")).tsconfig).toBe("tsconfig.json");
  expect(readFileSync(join(root, "report"), "utf8")).toContain("tsrs-doctor");
});

test("compare rejects hard-linked report files without overwriting them", () => {
  const json = join(root, "report.json");
  writeFileSync(json, "preserve me");
  linkSync(json, join(root, "report.md"));
  expect(compare("--json", "report.json", "--md", "report.md").exitCode).toBe(2);
  expect(readFileSync(json, "utf8")).toBe("preserve me");
});
