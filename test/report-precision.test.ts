import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderMarkdown, renderTerminal, type Report } from "../src/report.ts";

function fixture(): Report {
  return JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
}

test("positive wall and CPU measurements don't disappear at two decimal seconds", () => {
  const report = fixture();
  const sample = report.perf!.tsrs;
  sample.wallMs = { min: 1, median: 2, max: 3 };
  sample.cpuMs = { min: 0, median: 0.4, max: 12 };
  const before = JSON.stringify(report);
  for (const text of [renderTerminal(report), renderMarkdown(report)]) {
    expect(text).toContain("0.002s (0.001s–0.003s)");
    expect(text).toContain("0.0004s (0.0000s–0.0120s)");
  }
  expect(JSON.stringify(report)).toBe(before);
});

test("narrow nonzero ranges retain distinct endpoints without expanding ordinary values", () => {
  const report = fixture();
  const sample = report.perf!.tsrs;
  sample.wallMs = { min: 1001, median: 1002, max: 1003 };
  sample.cpuMs = { min: 0, median: 0, max: 0 };
  sample.maxRssBytes = { min: 40 * 1024 * 1024, median: 40.25 * 1024 * 1024, max: 40.375 * 1024 * 1024 };
  for (const text of [renderTerminal(report), renderMarkdown(report)]) {
    expect(text).toContain("1.002s (1.001s–1.003s)");
    expect(text).toContain("40.3 MiB (40.0 MiB–40.4 MiB)");
    expect(text).toContain("0.00s");
    expect(text).toContain("0.79s (0.73s–0.88s)");
  }
});

test("comparison labels point in the measured direction without changing raw ratios", () => {
  const report = fixture();
  report.perf!.speedup = 0.5;
  report.perf!.memoryRatio = 0.25;
  const before = JSON.stringify(report);
  for (const text of [renderTerminal(report), renderMarkdown(report)]) {
    expect(text).toContain("2.0× slower");
    expect(text).toContain("4.0× more memory");
    expect(text).not.toContain("faster");
    expect(text).not.toContain("less memory");
  }
  expect(renderMarkdown(report)).toContain("2.0%C3%97%20slower%2C%204.0%C3%97%20more%20memory");
  expect(JSON.stringify(report)).toBe(before);

  report.perf!.speedup = report.perf!.memoryRatio = 1;
  for (const text of [renderTerminal(report), renderMarkdown(report)]) {
    expect(text).toContain("same speed");
    expect(text).toContain("same memory");
  }
});

test("near ties keep a visible difference in comparison multipliers", () => {
  const report = fixture();
  report.perf!.speedup = 1.004;
  report.perf!.memoryRatio = 1 / 1.02;
  const before = JSON.stringify(report);
  for (const text of [renderTerminal(report), renderMarkdown(report)]) {
    expect(text).toContain("1.004× faster");
    expect(text).toContain("1.02× more memory");
  }
  expect(JSON.stringify(report)).toBe(before);
});

test("benchmark tables keep wall, CPU and peak RSS under the correct compiler and column", () => {
  const r = fixture();
  const fixed = (n: number) => ({ min: n, median: n, max: n });
  const measure = (wall: number, cpu: number, mib: number) => ({
    wallMs: fixed(wall), cpuMs: fixed(cpu), maxRssBytes: fixed(mib * 1024 * 1024),
  });
  r.perf!.baseline = measure(1000, 3000, 5);
  r.perf!.tsrs = measure(2000, 4000, 6);
  const headings = ["wall", "cpu (user+sys)", "peak RSS"];
  const rows = [["tsgo", "1.00s", "3.00s", "5 MiB"], ["tsrs", "2.00s", "4.00s", "6 MiB"]];
  const terminal = renderTerminal(r).split("\n").map((line) => line.trim().split(/ {2,}/));
  const markdown = renderMarkdown(r).split("\n").filter((line) => line.startsWith("|"))
    .map((line) => line.slice(1, -1).split("|").map((cell) => cell.trim()));
  expect(terminal).toContainEqual(headings);
  expect(markdown).toContainEqual(["", ...headings]);
  for (const row of rows) {
    expect(terminal).toContainEqual(row);
    expect(markdown).toContainEqual(row);
  }
});
