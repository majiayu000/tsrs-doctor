import { expect, test } from "bun:test";
import * as diagnostics from "../src/diagnostics.ts";

test("identical compiler output is parsed once per comparison without collapsing samples", () => {
  const parse = diagnostics.createDiagnosticParser("/project");
  const text = "/project/a.ts(1,2): error TS2322: example\r\n  continuation";
  const first = parse(text);
  expect(first).toEqual(diagnostics.parseDiagnostics(text, "/project"));
  expect(parse(text)).toBe(first);
  const changed = parse(text + "\nerror TS1001: another error");
  expect(changed).not.toBe(first);
  expect(changed).toHaveLength(2);
  expect(parse(text)).toBe(first);
  expect(diagnostics.unstableKeys([first, changed, first]).size).toBe(1);
  expect(diagnostics.alignDiagnostics(first, first).same).toBe(1);
  parse("third distinct output");
  expect(parse(text)).not.toBe(first);
  expect(diagnostics.createDiagnosticParser("/elsewhere")(text)[0]!.file).toBe("/project/a.ts");
});
