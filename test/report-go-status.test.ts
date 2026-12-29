import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { renderMarkdown, renderTerminal, type Report } from "../src/report.ts";

function report(goneInGoMode: boolean | null): Report {
  const r: Report = JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
  const entry = { text: "error TS1000: example", unstableInBaseline: false, goneInGoMode };
  r.diagnostics = {
    baselineCount: 2, tsrsCount: 2, same: 0, goModeArgs: ["--checkerAssignment", "go"],
    missing: [entry], extra: [{ ...entry, text: "error TS1001: extra" }],
    changed: [{ ...entry, text: "error TS1002: after", baselineText: "error TS1002: before" }],
  };
  return r;
}

test("skipped and unsuccessful Go comparisons do not establish persistence", () => {
  const r = report(null);
  r.diagnostics.changed[0]!.unstableInBaseline = true;
  for (const args of [r.diagnostics.goModeArgs, null]) {
    r.diagnostics.goModeArgs = args;
    const md = renderMarkdown(r);
    expect(md).not.toContain("persistent");
    for (const output of [md, renderTerminal(r)]) {
      expect(output.match(/Go mode unverified/g)).toHaveLength(3);
      expect(output).toContain("[baseline unstable, Go mode unverified]");
    }
  }
});

test("successful Go comparisons still distinguish resolved and persistent differences", () => {
  for (const gone of [true, false]) {
    const r = report(gone);
    const md = renderMarkdown(r);
    expect(md).not.toContain("Go mode unverified");
    expect(renderTerminal(r)).not.toContain("Go mode unverified");
    expect(md.match(gone ? /\[gone in Go mode\]/g : /^persistent$/gm)).toHaveLength(3);
  }
});

test("Go recovery stays attached to the extra diagnostic that disappeared", () => {
  const r = report(false);
  const [remaining, resolved] = ["error TS1010: still present", "error TS1011: recovered"] as const;
  r.diagnostics.tsrsCount = 3;
  r.diagnostics.extra = [
    { text: remaining, goneInGoMode: false, unstableInBaseline: false },
    { text: resolved, goneInGoMode: true, unstableInBaseline: false },
  ];
  const terminal = renderTerminal(r).split("\n").filter((line) => line.startsWith("  + "));
  expect(terminal).toEqual(["  + " + remaining, "  + " + resolved + " [gone in Go mode]"]);
  const md = renderMarkdown(r);
  const body = md.split("### Extra in tsrs\n")[1]?.split("\n### ")[0];
  expect(body?.trim()).toBe([
    "persistent", "", "```", remaining, "```", "",
    "[gone in Go mode]", "", "```", resolved, "```",
  ].join("\n"));
});
