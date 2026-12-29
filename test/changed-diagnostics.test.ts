import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { renderMarkdown, renderTerminal, type Report } from "../src/report.ts";

function changed(baselineText: string, text: string): Report {
  const r: Report = JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
  r.diagnostics = {
    ...r.diagnostics, baselineCount: 1, tsrsCount: 1, same: 0, missing: [], extra: [],
    changed: [{ baselineText, text, unstableInBaseline: false, goneInGoMode: true }],
  };
  return r;
}

test("column and category changes show both headers without claiming a message change", () => {
  const before = "x.ts(1,2): error TS1000: example";
  for (const after of ["x.ts(1,3): error TS1000: example", "x.ts(1,2): warning TS1000: example"]) {
    const r = changed(before, after);
    const terminal = renderTerminal(r);
    expect(terminal).toContain("changed 1");
    expect(terminal).toContain("~ tsgo: " + before + " → tsrs: " + after + " [gone in Go mode]");
    const md = renderMarkdown(r);
    expect(md).toContain("different column, category or text");
    expect(md).toContain("### Changed diagnostics");
    expect(md).toContain(before);
    expect(md).toContain(after);
  }
});

test("a continuation-only change is visible even when the terminal abbreviates both sides", () => {
  const header = "error TS1000: example";
  const r = changed(header + "\nbefore", header + "\nafter");
  r.baseline = { ...r.baseline, name: "tsc", version: "Version 5.5.4", legacy: true, source: "--baseline" };
  expect(renderTerminal(r)).toContain("~ " + header + " (continuation differs) [gone in Go mode]");
  expect(renderMarkdown(r)).toContain([
    "tsc:", "```", header + "\nbefore", "```",
    "tsrs:", "```", header + "\nafter", "```",
  ].join("\n"));
});
