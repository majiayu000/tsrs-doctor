import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderMarkdown, type Report } from "../src/report.ts";

test("Markdown keeps physical line breaks inside report table cells", () => {
  const report: Report = JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
  report.tsconfig = "/work/line\nwrapped\r\nproject|name/tsconfig.json";
  report.args = ["--project", "line\rwrapped"];
  const before = JSON.stringify(report);
  const output = renderMarkdown(report);
  expect(output).toContain("| project | `/work/line wrapped project\\|name/tsconfig.json` |");
  expect(output).toContain("| command | `<compiler> --project 'line wrapped'` |");
  expect(JSON.stringify(report)).toBe(before);
});
