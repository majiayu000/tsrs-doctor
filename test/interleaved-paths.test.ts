import { expect, spyOn, test } from "bun:test";
import { posix, win32 } from "node:path";
import { parseDiagnostics } from "../src/diagnostics.ts";

test("normalize interleaved diagnostic paths once per two-file working set", () => {
  for (const [path, a, b, cwd] of [
    [posix, "/repo/first/../a.ts", "/repo/second/../A.ts", "/repo"],
    [win32, "C:/repo/first/../a.ts", "C:/repo/second/../A.ts", "C:/repo"],
  ] as const) {
    const normalize = spyOn(path, "normalize");
    try {
      const raw = Array.from({ length: 512 }, (_, i) =>
        `${i % 2 ? b : a}(${i + 1},2): error TS2322: example`).join("\n");
      const rows = parseDiagnostics(raw, cwd);
      expect(rows.map(({file,line}) => [file,line])).toEqual(
        Array.from({length:512}, (_,i) => [i % 2 ? "A.ts" : "a.ts",i+1]));
      expect(normalize.mock.calls.filter(([name]) => name === a || name === b)).toHaveLength(2);
    } finally { normalize.mockRestore(); }
  }
});

test("two-file reuse preserves distinct path spellings, eviction and cwd isolation", () => {
  const raw = ["../a.ts","./a.ts","../a.ts","../b.ts","./a.ts","/repo/a.ts"]
    .map((f,i) => `${f}(${i+1},1): warning TS1234: x`).join("\r\n");
  expect(parseDiagnostics(raw,"/repo").map(d=>d.file)).toEqual(
    ["/a.ts","a.ts","/a.ts","/b.ts","a.ts","a.ts"]);
  expect(parseDiagnostics(raw,"/other").map(d=>d.file)).toEqual(
    ["/a.ts","a.ts","/a.ts","/b.ts","a.ts","/repo/a.ts"]);
});
