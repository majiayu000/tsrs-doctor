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

test("drive-relative and root-relative Windows paths use the comparison cwd", () => {
  for (const [cwd, spelling, absolute] of [
    ["C:\\work\\app", "c:src\\a.ts", "C:\\work\\app\\src\\a.ts"],
    ["C:\\work\\app", "C:..\\shared\\a.ts", "C:\\work\\shared\\a.ts"],
    ["C:\\work\\app", "\\src\\a.ts", "C:\\src\\a.ts"],
    ["C:\\work\\app", "/work/app/src/a.ts", "C:\\work\\app\\src\\a.ts"],
    ["\\\\host\\share\\app", "\\src\\a.ts", "\\\\host\\share\\src\\a.ts"],
  ] as const) {
    const parse = (name: string) => parseDiagnostics(name + "(1,2): error TS2322: example", cwd);
    expect(alignDiagnostics(parse(spelling), parse(absolute)).same).toBe(1);
  }
});

test("an unknown drive's relative paths never acquire the project directory", () => {
  for (const cwd of ["C:\\work\\app", "\\\\host\\share\\app"]) {
    const parse = (name: string) => parseDiagnostics(name + "(1,2): error TS2322: example", cwd);
    // Collapsing generated/.. must not discard D: and falsely certify parity.
    const other = parse("d:generated\\..\\a.ts");
    expect(other[0]!.file).toBe("D:a.ts");
    expect(alignDiagnostics(other, parse("a.ts")).same).toBe(0);
    expect(alignDiagnostics(other, parse("D:\\work\\app\\a.ts")).same).toBe(0);
    expect(alignDiagnostics(other, parse("D:a.ts")).same).toBe(1);
  }
});

test("a sibling sharing the project name prefix is not inside the project", () => {
  for (const [cwd, sibling] of [
    ["/mono/app", "/mono/app-shared/src/a.ts"],
    ["C:\\mono\\app", "C:\\mono\\app-shared\\src\\a.ts"],
    ["\\\\host\\share\\app", "\\\\host\\share\\app-shared\\src\\a.ts"],
  ] as const) {
    const parse = (file: string) => parseDiagnostics(file + "(5,3): error TS2322: value", cwd);
    const outside = parse(sibling);
    expect(alignDiagnostics(outside, parse("../app-shared/src/a.ts")).same).toBe(1);
    const inside = parse("shared/src/a.ts");
    expect(alignDiagnostics(outside, inside)).toEqual({
      same: 0, missing: outside, extra: inside, changed: [],
    });
  }
});
