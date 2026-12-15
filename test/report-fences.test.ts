import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { renderMarkdown, type Report } from "../src/report.ts";

test("multiline diagnostic text is literal inside a long enough fence", () => {
  const r: Report = JSON.parse(readFileSync(new URL("../examples/hono.json", import.meta.url), "utf8"));
  const text = "a\n\x60\x60\x60\n\n\nb";
  r.diagnostics.missing[0]!.text = text;
  const marker = "\x60".repeat(4);
  expect(renderMarkdown(r)).toContain(marker + "\n" + text + "\n" + marker);
});
