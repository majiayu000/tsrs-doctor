import { expect, test } from "bun:test";
import { parseDiagnostics } from "../src/diagnostics.ts";

test("skip file-header regex for long ordinary continuation lines without its required delimiter", () => {
  const count = 4096;
  const detail = "Long inference detail. ".repeat(100).trimEnd();
  const output = Array.from({ length: count }, (_, i) =>
    `src/shared.ts(${i + 1},2): error TS2322: message ${i}\r\n  ${detail}\n  additional detail`).join("\r");
  const original = RegExp.prototype.exec;
  let headerScans = 0;
  let result: ReturnType<typeof parseDiagnostics>;
  RegExp.prototype.exec = function (this: RegExp, input: string) {
    if (this.source.includes("error|warning|message|suggestion") && this.source.includes("\\(")) headerScans++;
    return original.call(this, input);
  };
  try {
    result = parseDiagnostics(output);
  } finally {
    RegExp.prototype.exec = original;
  }
  expect(result!.length).toBe(count);
  for (let i = 0; i < count; i++) {
    expect(result![i]).toEqual({ kind: "file", file: "src/shared.ts", line: i + 1, col: 2,
      category: "error", code: 2322, text: `message ${i}\n${detail}\nadditional detail` });
  }
  console.log("file-header regex attempts:", headerScans);
  expect(headerScans).toBe(count * 2);
});

test("preserve actual leading-space headers and continuation text with delimiter-like content", () => {
  const input = [
    "a.ts(1,2): error TS1: first",
    "  note (x): is not a complete header",
    " b.ts(3,4): warning TS2:",
    "  next (1,2): not a category",
    "error TS3: global",
    "unrecognized output",
  ].join("\n");
  expect(parseDiagnostics(input)).toEqual([
    { kind: "file", file: "a.ts", line: 1, col: 2, category: "error", code: 1, text: "first\nnote (x): is not a complete header" },
    { kind: "file", file: " b.ts", line: 3, col: 4, category: "warning", code: 2, text: "\nnext (1,2): not a category" },
    { kind: "global", file: "", line: 0, col: 0, category: "error", code: 3, text: "global" },
    { kind: "other", file: "", line: 0, col: 0, category: "", code: 0, text: "unrecognized output" },
  ]);
});
