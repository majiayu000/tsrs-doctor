import { expect, spyOn, test } from "bun:test";
import { posix, win32 } from "node:path";
import { parseDiagnostics } from "../src/diagnostics.ts";

const line = (file: string, n: number) => `${file}(${n},1): error TS2322: example`;

test("normalize contiguous runs of diagnostics from the same source once", () => {
  for (const [path, file, cwd] of [
    [posix, "/repo/src/../a.ts", "/repo"],
    [win32, "c:\\repo\\src\\..\\a.ts", "C:\\repo"],
  ] as const) {
    const normalize = spyOn(path, "normalize");
    try {
      const output = Array.from({ length: 100 }, (_, i) => line(file, i + 1)).join("\n");
      const rows = parseDiagnostics(output, cwd);
      const calls = normalize.mock.calls.filter(([name]) => name === file.replaceAll("\\", "/"));
      expect(calls).toHaveLength(1);
      expect(rows).toHaveLength(100);
      expect(rows.every((row, i) => row.file === "a.ts" && row.line === i + 1)).toBe(true);
    } finally {
      normalize.mockRestore();
    }
  }
});

test("switching files or working directories cannot reuse another source's identity", () => {
  const output = ["/repo/a.ts", "/repo/A.ts", "/repo/a.ts"].map((f, i) => line(f, i + 1)).join("\n");
  expect(parseDiagnostics(output, "/repo").map((d) => d.file)).toEqual(["a.ts", "A.ts", "a.ts"]);
  expect(parseDiagnostics(output, "/other").map((d) => d.file)).toEqual(["/repo/a.ts", "/repo/A.ts", "/repo/a.ts"]);
});
