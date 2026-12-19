import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderMarkdown, type Report } from "../src/report.ts";

test("GFM metadata table keeps pipes in project, arguments and compiler version inside their cells", () => {
  const report: Report = JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
  report.tsconfig = "src/a|b/tsconfig.json";
  report.args = ["-p", report.tsconfig, "--types", "one|two"];
  report.baseline.version = "Version 7 | nightly\r\nbuild";
  const original = JSON.stringify(report);
  const text = renderMarkdown(report);
  expect(text).toContain("| project | `src/a\\|b/tsconfig.json` |");
  expect(text).toContain("| command | `<compiler> -p src/a\\|b/tsconfig.json --types one\\|two` |");
  expect(text).toContain("| baseline | `Version 7 \\| nightly build`");
  expect(JSON.stringify(report)).toBe(original);
});
