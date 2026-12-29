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

test("Markdown omits compiler banner colors while retaining raw versions in JSON", () => {
  const r: Report = JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
  r.baseline.version = "\x1b[1;36mVersion 7.1.2\x1b[0m";
  r.tsrs.version = "Version \x1b[38:5:42m7.1.2\x1b[m\r\nBuild [32m";
  const before = JSON.stringify(r);
  const output = renderMarkdown(r);
  expect(output).toContain("| baseline | `Version 7.1.2` (" + r.baseline.source + ") |");
  expect(output).toContain("| tsrs | `Version 7.1.2 Build [32m` (" + r.tsrs.source + ") |");
  expect(output).not.toContain("\x1b");
  expect(JSON.stringify(r)).toBe(before);
});
