import { expect, test } from "bun:test";
import { alignDiagnostics, parseDiagnostics } from "../src/diagnostics.ts";

test("classifies empty diagnostic messages and attaches their continuations", () => {
  const output = [
    "src/a.ts(2,3): error TS1005: ",
    "  Expected ';'.",
    "warning TS1100:",
    "src/b.ts(9,2): error TS1005: normal text  ",
    "warning TS1100:not a diagnostic header",
  ].join("\r\n");
  const diagnostics = parseDiagnostics(output);
  expect(diagnostics.map(({ kind, text }) => [kind, text])).toEqual([
    ["file", "\nExpected ';'."],
    ["global", ""],
    ["file", "normal text"],
    ["other", "warning TS1100:not a diagnostic header"],
  ]);
  const other = parseDiagnostics(output.replace("Expected ';'.", "Expected ','."));
  expect(alignDiagnostics(diagnostics, other).changed).toHaveLength(1);
});
