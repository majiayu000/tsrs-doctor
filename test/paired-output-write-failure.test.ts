import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const writer = new URL("../src/report-files.ts", import.meta.url).href;

function limitedWrite(root: string, json: string, md: string, blocks = 0) {
  // Apply the file size limit only to the child; its stdout/stderr are pipes.
  const code = `import { writeReportPair } from ${JSON.stringify(writer)};
try { writeReportPair("out.json", ${JSON.stringify(json)}, "out.md", ${JSON.stringify(md)}); }
catch (error) { console.error(error.message); process.exitCode = 2; }`;
  return Bun.spawnSync(["/bin/sh", "-c", 'ulimit -f "$1" || exit 3; shift; trap "" XFSZ; exec "$@"', "limit", String(blocks), process.execPath, "-e", code], {
    cwd: root, stdout: "pipe", stderr: "pipe",
  });
}

test("failed JSON writes remove new empty reports but preserve an existing Markdown file", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-write-failure-"));
  try {
    for (const existing of [false, true]) {
      if (existing) writeFileSync(join(root, "out.md"), "previous");
      const result = limitedWrite(root, "json", "markdown");
      expect(result.exitCode).toBe(2);
      expect(result.stderr.toString()).toContain("cannot write --json report: out.json (EFBIG)");
      expect(existsSync(join(root, "out.json"))).toBe(false);
      if (existing) expect(readFileSync(join(root, "out.md"), "utf8")).toBe("previous");
      else expect(existsSync(join(root, "out.md"))).toBe(false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("failed Markdown writes keep a completed empty JSON file", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-write-failure-"));
  try {
    const result = limitedWrite(root, "", "markdown");
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("cannot write --md report: out.md (EFBIG)");
    expect(readFileSync(join(root, "out.json"), "utf8")).toBe("");
    expect(existsSync(join(root, "out.md"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a rejected first byte leaves each existing report intact", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-write-failure-"));
  try {
    for (const failJson of [true, false]) {
      writeFileSync(join(root, "out.json"), "previous JSON");
      writeFileSync(join(root, "out.md"), "previous Markdown");
      const result = limitedWrite(root, failJson ? "json" : "", "md");
      expect(result.exitCode).toBe(2);
      expect(result.stderr.toString()).toContain(failJson ? "--json report" : "--md report");
      expect(readFileSync(join(root, "out.json"), "utf8")).toBe(failJson ? "previous JSON" : "");
      expect(readFileSync(join(root, "out.md"), "utf8")).toBe("previous Markdown");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a short accepted prefix never retains an unrelated old suffix", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-write-failure-"));
  try {
    const body = "n".repeat(8192);
    writeFileSync(join(root, "out.json"), "o".repeat(body.length));
    const result = limitedWrite(root, body, "md", 1);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("--json report");
    const partial = readFileSync(join(root, "out.json"), "utf8");
    expect(partial.length).toBeGreaterThan(0);
    expect(partial.length).toBeLessThan(body.length);
    expect(partial).toBe(body.slice(0, partial.length));
    expect(existsSync(join(root, "out.md"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
