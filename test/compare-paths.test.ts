import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, lstatSync, readlinkSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

test("new report names obey the actual volume's case behavior", () => {
  writeFileSync(join(root, "volume-probe"), "probe");
  const folded = existsSync(join(root, "VOLUME-PROBE"));
  const lower = join(root, "report");
  const upper = join(root, "REPORT");
  const result = compare("--json", lower, "--md", upper);
  if (folded) {
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("--json and --md must use different output paths");
    expect(existsSync(lower)).toBe(false);
    expect(existsSync(upper)).toBe(false);
  } else {
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(readFileSync(lower, "utf8")).tsconfig).toBe("tsconfig.json");
    expect(readFileSync(upper, "utf8")).toContain("tsrs-doctor");
  }
});

test("unavailable Markdown parent preserves an existing JSON report and cleans a new placeholder", () => {
  const old = join(root, "old.json");
  writeFileSync(old, "prior report");
  for (const path of [old, join(root, "new.json")]) {
    const result = compare("--json", path, "--md", join(root, "missing", "out.md"));
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("cannot write --md report");
  }
  expect(readFileSync(old, "utf8")).toBe("prior report");
  expect(existsSync(join(root, "new.json"))).toBe(false);
});

test("two dangling links to one destination preserve both links and leave no target", () => {
  symlinkSync("new-report", join(root, "json-link"));
  symlinkSync("new-report", join(root, "md-link"));
  const result = compare("--json", "json-link", "--md", "md-link");
  expect(result.exitCode).toBe(2);
  expect(result.stderr.toString()).toContain("different output paths");
  expect(readlinkSync(join(root, "json-link"))).toBe("new-report");
  expect(readlinkSync(join(root, "md-link"))).toBe("new-report");
  expect(existsSync(join(root, "new-report"))).toBe(false);
});

test("rollback tracks the new pointee while preserving the user's dangling link", () => {
  symlinkSync("new-report", join(root, "json-link"));
  const result = compare("--json", "json-link", "--md", join(root, "missing", "out.md"));
  expect(result.exitCode).toBe(2);
  expect(lstatSync(join(root, "json-link")).isSymbolicLink()).toBe(true);
  expect(existsSync(join(root, "new-report"))).toBe(false);
});

test("two distinct new report targets still work through a relative symlink chain", () => {
  mkdirSync(join(root, "out"));
  symlinkSync("out/second-link", join(root, "first-link"));
  symlinkSync("new-report", join(root, "out", "second-link"));
  expect(compare("--json", "first-link", "--md", "report.md").exitCode).toBe(0);
  expect(JSON.parse(readFileSync(join(root, "out", "new-report"), "utf8")).tsconfig).toBe("tsconfig.json");
  expect(readFileSync(join(root, "report.md"), "utf8")).toContain("tsrs-doctor");
  expect(readlinkSync(join(root, "out", "second-link"))).toBe("new-report");
});

test("a preexisting JSON report is intact if the Markdown target is a directory", () => {
  const prior = join(root, "prior.json");
  writeFileSync(prior, "preserve");
  mkdirSync(join(root, "out"));
  expect(compare("--json", "prior.json", "--md", "out").exitCode).toBe(2);
  expect(readFileSync(prior, "utf8")).toBe("preserve");
});

test("a non-directory Markdown parent cannot replace an existing JSON report", () => {
  const prior = join(root, "prior.json");
  writeFileSync(prior, "preserve");
  writeFileSync(join(root, "not-a-directory"), "occupied");
  const result = compare("--json", "prior.json", "--md", join("not-a-directory", "out.md"));
  expect(result.exitCode).toBe(2);
  expect(result.stderr.toString()).toContain("cannot write --md report");
  expect(readFileSync(prior, "utf8")).toBe("preserve");
});
