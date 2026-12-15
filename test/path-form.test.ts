import { test, expect } from "bun:test";
import { alignDiagnostics, parseDiagnostics } from "../src/diagnostics.ts";

test("relative, absolute and dotted path spellings have one identity", () => {
  for (const [dir, path] of [["/repo", "/repo/src/lib/../a.ts"], ["C:\\repo", "c:\\repo\\src\\.\\a.ts"]] as const) {
    const parse = (name: string) => parseDiagnostics(name + "(5,3): error TS2322: value", dir);
    expect(alignDiagnostics(parse(path), parse("./src/a.ts")).same).toBe(1);
    expect(alignDiagnostics(parse(path), parse("./src/A.ts")).same).toBe(0);
  }
});
