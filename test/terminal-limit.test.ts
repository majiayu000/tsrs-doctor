import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderMarkdown, renderTerminal, type Report } from "../src/report.ts";

function fixture(missing: number, extra: number, changed: number) {
  const r: Report = JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
  let reads = 0;
  function entry(prefix: string, index: number) {
    return {
      get text() {
        reads++;
        return prefix + index + "\nsecond line";
      },
      unstableInBaseline: false,
      goneInGoMode: true,
    };
  }
  r.diagnostics = {
    baselineCount: missing + changed, tsrsCount: extra + changed, same: 0, goModeArgs: null,
    missing: Array.from({ length: missing }, (_, i) => entry("missing-", i)),
    extra: Array.from({ length: extra }, (_, i) => entry("extra-", i)),
    changed: Array.from({ length: changed }, (_, i) =>
      Object.assign(entry("after-", i), { baselineText: "before-" + i }),
    ),
  };
  return { r, reads: () => reads };
}

test("format only the visible prefix, even when it ends inside a different group", () => {
  for (const [missing, extra, changed] of [[21, 2, 3], [19, 6, 1], [1, 1, 24]] as const) {
    const { r, reads } = fixture(missing, extra, changed);
    const output = renderTerminal(r);
    expect(output).toContain("… 6 more; use --md or --json for the full list");
    const expected = [
      ...Array.from({ length: missing }, (_, i) => `- missing-${i}`),
      ...Array.from({ length: extra }, (_, i) => `+ extra-${i}`),
      ...Array.from({ length: changed }, (_, i) => `~ tsgo: before-${i} → tsrs: after-${i}`),
    ].slice(0, 20).map((line) => `  ${line} [gone in Go mode]`);
    expect(output.split("\n").filter((line) => /^  [-+~] /.test(line))).toEqual(expected);
    expect(output).not.toContain("second line");
    expect(reads()).toBe(20);
    expect(renderMarkdown(r)).toContain("after-" + (changed - 1) + "\nsecond line");
  }
});

test("do not truncate exactly twenty differences", () => {
  const { r, reads } = fixture(10, 9, 1);
  const output = renderTerminal(r);
  expect(output).toContain("~ tsgo: before-0 → tsrs: after-0");
  expect(output).not.toContain("more; use --md");
  expect(reads()).toBe(20);
});
