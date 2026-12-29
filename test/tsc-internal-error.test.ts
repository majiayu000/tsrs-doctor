import { test } from "bun:test";
import assert from "node:assert/strict";
import { crashReason, type RunResult } from "../src/run.ts";

const partial: RunResult = {
  wallMs: 1, cpuMs: 1, maxRssBytes: 1, exitCode: 1, signal: null, timedOut: false,
  stdout: "src/index.ts(1,1): error TS2322: partial diagnostic", stderr: "",
};

test("partial stdout does not hide a JavaScript tsc assertion", () => {
  for (const eol of ["\n", "\r\n", "\r"]) {
    for (const [header, frame] of [
      ["Error: Debug Failure.", "    at checkSourceFile (/fixture/lib/_tsc.js:42:1)"],
      ["Error: Debug Failure. False expression: sentinel", "    at check (C:\\fixture\\lib\\tsc.js:9:2)"],
    ]) {
      const stderr = ["throw e;", "^", "", header, frame, ""].join(eol);
      assert.equal(crashReason({ ...partial, stderr }), "TypeScript internal error in stderr");
    }
  }
});

test("a quoted assertion or an unrelated stack is not a tsc crash", () => {
  const header = "Error: Debug Failure.";
  const frame = "    at check (/fixture/lib/_tsc.js:42:1)";
  for (const stderr of [
    header, frame, header + "\n    at check (/fixture/wrapper.js:42:1)",
    "compiler: " + header + "\n" + frame, header + "\n" + frame + " is an example",
  ]) {
    assert.equal(crashReason({ ...partial, stderr }), undefined);
  }
  assert.equal(crashReason({ ...partial, exitCode: 0, stderr: header + "\n" + frame }), undefined);
});
