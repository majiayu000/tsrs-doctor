import { test } from "bun:test";
import assert from "node:assert/strict";
import { renderMarkdown, type Report } from "../src/report.ts";

test("Markdown keeps literal backslashes before a pipe in project and command cells", () => {
  for (let count = 0; count < 6; count++) {
    const prefix = "a" + "\\".repeat(count);
    const config = prefix + "|b";
    const encoded = prefix + "\\|b";
    const report: Report = {
      schemaVersion: 1, tool: "test", date: "2000-01-01", platform: "synthetic",
      projectDir: "/fixture", tsconfig: config, args: ["-p", config], runs: 1,
      baseline: { name: "tsgo", bin: "tsgo", version: "7", source: "test" },
      tsrs: { name: "tsrs", bin: "tsrs", version: "1", source: "test" },
      warnings: [], crashes: [], perf: null,
      diagnostics: { baselineCount: 0, tsrsCount: 0, same: 0, missing: [], extra: [], changed: [], goModeArgs: null },
    };
    const before = JSON.stringify(report);
    const rows = renderMarkdown(report).split("\n");
    assert.ok(rows.includes("| project | `" + encoded + "` |"));
    assert.ok(rows.includes("| command | `<compiler> -p '" + encoded + "'` |"));
    assert.equal(JSON.stringify(report), before);
  }
});
