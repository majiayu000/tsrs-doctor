import { test, expect } from "bun:test";
import { alignDiagnostics, parseDiagnostics } from "../src/diagnostics.ts";

test("relative, absolute and dotted path spellings have one identity", () => {
  for (const [dir, path] of [["/repo", "/repo/src/lib/../a.ts"], ["C:\\repo", "c:\\repo\\src\\.\\a.ts"]] as const) {
    const parse = (name: string) => parseDiagnostics(name + "(5,3): error TS2322: value", dir);
    expect(alignDiagnostics(parse(path), parse("./src/a.ts")).same).toBe(1);
    expect(alignDiagnostics(parse(path), parse("./src/A.ts")).same).toBe(0);
  }
});

test("escaping relative paths match the absolute sibling file without merging other files", () => {
  for (const [dir, absolute] of [
    ["/mono/app", "/mono/shared/a.ts"],
    ["C:\\mono\\app", "c:\\mono\\shared\\a.ts"],
    ["\\\\host\\share\\app", "\\\\host\\share\\shared\\a.ts"],
  ] as const) {
    const parse = (name: string) => parseDiagnostics(name + "(5,3): error TS2322: value", dir);
    const reference = parse(absolute);
    expect(alignDiagnostics(reference, parse("../shared/a.ts")).same).toBe(1);
    expect(alignDiagnostics(reference, parse("../other/a.ts")).same).toBe(0);
    expect(alignDiagnostics(reference, parse("shared/a.ts")).same).toBe(0);
    expect(alignDiagnostics(parse("a.ts"), parse("../app/a.ts")).same).toBe(1);
  }
});
