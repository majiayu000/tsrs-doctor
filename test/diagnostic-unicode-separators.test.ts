import { expect, test } from "bun:test";
import { parseDiagnostics } from "../src/diagnostics.ts";

test("preserves Unicode separators within compiler diagnostic messages", () => {
  const message = "first\u2028second\u2029third";
  const diagnostics = parseDiagnostics([
    `source.ts(3,5): error TS2322: ${message}`,
    `warning TS1234: ${message}`,
    "source.ts(4,1): error TS2322: ordinary message",
  ].join("\r\n"));
  expect(diagnostics.map(({ kind, code, text }) => [kind, code, text])).toEqual([
    ["file", 2322, message], ["global", 1234, message], ["file", 2322, "ordinary message"],
  ]);
});
