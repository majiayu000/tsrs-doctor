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

test("shared parsed samples retain multiplicity semantics with mixed identities", () => {
  const stable = diagnostics("abbc");
  expect([...unstableKeys([stable, stable, stable])]).toEqual([]);
  expect([...unstableKeys([stable, stable, diagnostics("abcc")])]).toEqual(
    [...unstableKeys([diagnostics("abbc"), diagnostics("abbc"), diagnostics("abcc")])],
  );
  expect([...unstableKeys([stable, diagnostics("abbcd"), stable])]).toEqual(
    [...unstableKeys([diagnostics("abbc"), diagnostics("abbcd"), diagnostics("abbc")])],
  );
  expect([...unstableKeys([[], [], stable])]).toHaveLength(3);
});

test("sparse samples still reject missing diagnostics instead of claiming stability", () => {
  const stable = diagnostics("abbc");
  const sparse = [stable, stable, stable];
  delete sparse[1];
  expect(() => unstableKeys(sparse)).toThrow(TypeError);
  expect(() => unstableKeys(new Array(3))).toThrow(TypeError);
  const sparseFirst = [stable, stable];
  delete sparseFirst[0];
  expect(() => unstableKeys(sparseFirst)).toThrow(TypeError);
});

test("shared inner samples retain the former error for absent diagnostic entries", () => {
  const sparse = diagnostics("abbc");
  delete sparse[1];
  expect(() => unstableKeys([sparse, sparse, sparse])).toThrow(TypeError);
  const allHoles = new Array<ReturnType<typeof diagnostics>[number]>(3);
  expect(() => unstableKeys([allHoles, allHoles])).toThrow(TypeError);
  const withNull = [diagnostics("a")[0]!, null] as unknown as ReturnType<typeof diagnostics>;
  expect(() => unstableKeys([withNull, withNull])).toThrow(TypeError);
  const withUndefined = [diagnostics("a")[0]!, undefined] as unknown as ReturnType<typeof diagnostics>;
  expect(() => unstableKeys([withUndefined, withUndefined])).toThrow(TypeError);
});
