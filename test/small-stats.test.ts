import { expect, test } from "bun:test";
import { stats } from "../src/run.ts";

function reference(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return {
    min: sorted[0],
    max: sorted.at(-1),
    median: sorted.length % 2 ? sorted[mid] : (sorted[mid - 1]! + sorted[mid]!) / 2,
  };
}

test("one to three finite samples need no copied iterator or sort", () => {
  const samples = [0, 1, 2, 1, 0.125, -0, -2];
  let iterators = 0;
  let scenarios = 0;
  for (const a of samples) for (const b of samples) for (const c of samples) {
    for (const values of [[a], [a, b], [a, b, c]]) {
      const counted = new Proxy(values, {
        get(target, key, receiver) {
          if (key === Symbol.iterator) iterators++;
          return Reflect.get(target, key, receiver);
        },
      });
      const before = values.slice();
      const actual = stats(counted);
      const expected = reference(values);
      expect(Object.is(actual.min, expected.min)).toBe(true);
      expect(Object.is(actual.max, expected.max)).toBe(true);
      expect(Object.is(actual.median, expected.median)).toBe(true);
      expect(values.every((value, i) => Object.is(value, before[i]))).toBe(true);
      scenarios++;
    }
  }
  expect(scenarios).toBe(1029);
  expect(iterators).toBe(0);
});

test("larger and non-finite input preserves the existing sorting semantics", () => {
  for (const values of [[], [NaN], [NaN, 4], [4, NaN, 3], [Infinity, -Infinity, 0], [2, 0, -0, 7], [9, 3, 2, 1, 11], [Number.MAX_VALUE, -Number.MAX_VALUE, -0],
    [-Number.MAX_VALUE, -Number.MAX_VALUE], [Number.MIN_VALUE, -Number.MIN_VALUE, 0]]) {
    const expected = reference(values);
    const actual = stats(values);
    expect(Object.is(actual.min, expected.min)).toBe(true);
    expect(Object.is(actual.max, expected.max)).toBe(true);
    expect(Object.is(actual.median, expected.median)).toBe(true);
  }
});
