import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderMarkdown, type Report } from "../src/report.ts";

test("compiler version banners stay literal in one Markdown table row", () => {
  const r: Report = JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
  const tick = String.fromCharCode(96);
  r.baseline.version = "Version 7.1.0\r\nBuild " + tick + "preview" + tick;
  r.tsrs.version = "tsrs 0.18.0\nBuild local\rTarget native";
  const report = renderMarkdown(r);
  expect(report).toContain("| baseline | " + tick.repeat(2) + " Version 7.1.0 Build " + tick + "preview" + tick + " " + tick.repeat(2) + " (" + r.baseline.source + ") |");
  expect(report).toContain("| tsrs | " + tick + "tsrs 0.18.0 Build local Target native" + tick + " (" + r.tsrs.source + ") |");
  expect(r.baseline.version).toContain("\r\n");
});
