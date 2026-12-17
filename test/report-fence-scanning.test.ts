import { expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderMarkdown, type Report } from "../src/report.ts";

test("markdown protects literal output without allocating a match for every backtick run", () => {
  const r: Report = JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
  const tick = String.fromCharCode(96);
  const short = ("Found " + tick + "value" + tick + ". " + tick.repeat(2) + "name" + tick.repeat(2) + ". ").repeat(512);
  const longest = "indent\n" + tick.repeat(7) + " text\n" + tick.repeat(3) + "\nlast";
  const text = [short, longest, "", "start\n" + tick.repeat(10), tick.repeat(5) + " then another fence"];
  r.crashes = [];
  r.perf = null;
  r.diagnostics = {
    baselineCount: text.length, tsrsCount: 0, same: 0, extra: [], changed: [],
    missing: text.map((text) => ({ text, unstableInBaseline: false, goneInGoMode: false })),
    goModeArgs: null,
  };
  const probe = spyOn(String.prototype, "matchAll");
  let report = "";
  let calls = -1;
  try {
    report = renderMarkdown(r);
    calls = probe.mock.calls.length;
  } finally {
    probe.mockRestore();
  }
  for (const [i, value] of text.entries()) {
    const marker = tick.repeat([3, 8, 3, 11, 6][i]!);
    expect(report).toContain("\n" + marker + "\n" + value + "\n" + marker + "\n");
  }
  expect(calls).toBe(0);
});
