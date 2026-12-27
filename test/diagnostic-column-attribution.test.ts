import { expect, test } from "bun:test";
import { alignDiagnostics, parseDiagnostics } from "../src/diagnostics.ts";

function at(col: number, message: string) {
  return parseDiagnostics(`two.ts(1,${col}): error TS2322: ${message}`)[0]!;
}

test("a surviving column is not attributed to a diagnostic at a missing or extra column", () => {
  const left = at(3, "left");
  const before = at(19, "right before");
  const after = at(19, "right after");
  for (const base of [[left, before], [before, left]]) {
    expect(alignDiagnostics(base, [after])).toEqual({
      same: 0, missing: [left], extra: [], changed: [{ baseline: before, tsrs: after }],
    });
    expect(alignDiagnostics([after], base)).toEqual({
      same: 0, missing: [], extra: [left], changed: [{ baseline: after, tsrs: before }],
    });
  }
});

test("exact duplicates, same-column changes and remaining moves are paired in that order", () => {
  const unchanged = at(10, "same");
  const a = at(10, "first");
  const b = at(10, "second");
  const c = at(42, "moved");
  const x = at(10, "first change");
  const y = at(10, "second change");
  const z = at(50, "moved");
  expect(alignDiagnostics([unchanged, a, b, c, unchanged], [z, x, unchanged, y, unchanged])).toEqual({
    same: 2, missing: [], extra: [],
    changed: [{ baseline: a, tsrs: x }, { baseline: b, tsrs: y }, { baseline: c, tsrs: z }],
  });
});
