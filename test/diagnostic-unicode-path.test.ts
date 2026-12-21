import { expect, test } from "bun:test";
import { alignDiagnostics, parseDiagnostics } from "../src/diagnostics.ts";

test("matches compiler file headers with Unicode separators in the filename", () => {
  const cwd = "/workspace";
  const file = "first\u2028second\u2029third.ts";
  const baseline = parseDiagnostics(
    cwd + "/" + file + "(3,5): error TS2322: original\r\n  More detail.\r\nordinary.ts(4,1): warning TS1234: control",
    cwd,
  );
  const tsrs = parseDiagnostics(
    file + "(3,5): error TS2322: revised\n  More detail.\nordinary.ts(4,1): warning TS1234: control",
    cwd,
  );
  expect(baseline[0]).toEqual({
    kind: "file", file, line: 3, col: 5, category: "error", code: 2322, text: "original\nMore detail.",
  });
  expect(alignDiagnostics(baseline, tsrs)).toEqual({
    same: 1, missing: [], extra: [], changed: [{ baseline: baseline[0]!, tsrs: tsrs[0]! }],
  });
});
