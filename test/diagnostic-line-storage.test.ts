import { expect, test } from "bun:test";
import { parseDiagnostics } from "../src/diagnostics.ts";

test("large diagnostic streams do not materialize a physical-line array", () => {
  const count = 4096;
  const output = Array.from({ length: count }, (_, i) =>
    `src/shared.ts(${i + 1},2): error TS2322: message ${i}\r\n  detail ${i}\rwarning TS1000: global ${i}\n`).join("");
  let materializedLines = 0;
  const original = String.prototype.split;
  let result: ReturnType<typeof parseDiagnostics>;
  String.prototype.split = function (this: string, separator: string | RegExp, limit?: number) {
    const parts = original.call(this, separator as RegExp, limit);
    if (String(this) === output) materializedLines += parts.length;
    return parts;
  } as typeof original;
  try {
    result = parseDiagnostics(output);
  } finally {
    String.prototype.split = original;
  }
  expect(result!.length).toBe(count * 2);
  for (let i = 0; i < count; i++) {
    expect(result![i * 2]).toEqual({kind:"file",file:"src/shared.ts",line:i+1,col:2,category:"error",code:2322,text:`message ${i}\ndetail ${i}`});
    expect(result![i * 2 + 1]).toEqual({kind:"global",file:"",line:0,col:0,category:"warning",code:1000,text:`global ${i}`});
  }
  console.log(`temporary physical-line array entries: ${materializedLines}`);
  expect(materializedLines).toBe(0);
});

test("physical separators preserve empty lines, Unicode separators, and continuations", () => {
  const head = "src/a.ts(1,1): error TS1: first";
  const detail = "  second\u2028part";
  const global = "warning TS2: end";
  const expected = parseDiagnostics([head, detail, global].join("\n"));
  for (const a of ["\n", "\r", "\r\n", "\r\r\n", "\n\n"]) {
    for (const b of ["\n", "\r", "\r\n", "\r\n\n", "\n\r"]) {
      expect(parseDiagnostics(a + head + a + detail + b + global + b)).toEqual(expected);
    }
  }
  expect(parseDiagnostics("")).toEqual([]);
  expect(parseDiagnostics("\r\n\r\n")).toEqual([]);
  expect(parseDiagnostics(global)).toEqual(expected.slice(-1));
});
