import { expect, test } from "bun:test";
import { isUnstable, parseDiagnostics, unstableKeys } from "../src/diagnostics.ts";

function diagnostics(names: string) {
  return parseDiagnostics([...names].map((id) => "a.ts(2,4): error TS2322: " + id).join("\n"));
}

test("unstable identities retain first appearance order across count changes and gaps", () => {
  // a: absent last; b: temporary change; c: stable duplicate; d: gap; e/f: late arrivals.
  const runs = ["abbccd", "ebacdc", "cfcabbe", "dbbcc"].map(diagnostics);
  const varied = unstableKeys(runs);
  expect([...varied].map((key) => key.split("\0").at(-1))).toEqual(["a", "b", "d", "e", "f"]);
  expect(diagnostics("abcdef").map((d) => isUnstable(d, varied))).toEqual([true, true, false, true, true, true]);
});

test("empty runs and stable repetitions do not depend on ordering", () => {
  expect(unstableKeys([[], []]).size).toBe(0);
  expect(unstableKeys([[], diagnostics("bb"), []]).size).toBe(1);
  expect(unstableKeys([diagnostics("abc"), [], diagnostics("abc")]).size).toBe(3);
  expect(unstableKeys(["abbc", "cbab", "bcba"].map(diagnostics)).size).toBe(0);
});
