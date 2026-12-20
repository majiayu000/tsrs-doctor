import { expect, test } from "bun:test";
import { crashReason, type RunResult } from "../src/run.ts";

test("panic markers require a physical stderr line boundary", () => {
  const result: RunResult = {
    wallMs: 1, cpuMs: 1, maxRssBytes: 1, exitCode: 2, signal: null, timedOut: false,
    stdout: "index.ts(1,1): error TS2322: ordinary diagnostic", stderr: "",
  };
  for (const separator of ["\u2028", "\u2029"]) {
    expect(crashReason({ ...result, stderr: "note: explanatory text" + separator + "panic: example" })).toBeUndefined();
  }
  for (const separator of ["\r", "\n", "\r\n"]) {
    expect(crashReason({ ...result, stderr: "native context" + separator + "panic: failed invariant" })).toBe("panic in stderr");
  }
});
