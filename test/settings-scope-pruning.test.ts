import { expect, test } from "bun:test";
import { duplicateSetting } from "../src/settings.ts";
const keys = ["js/ts.tsdk.path", "js/ts.experimental.useTsgo"];

test("nested settings remain outside scope and sibling duplicates are still found", () => {
  const inner = '{"js/ts.tsdk.path":"one","js/ts.tsdk.path":"two","arr":[{"js/ts.experimental.useTsgo":true,"js/ts.experimental.useTsgo":false}]}';
  for (const parent of [undefined, "previous"]) {
    const scope = (value: string) => parent === undefined ? value : `{"outside":${inner},"previous":${value}}`;
    expect(duplicateSetting(scope(`{"outside":${inner},"other":[${inner}],"js/ts.tsdk.path":"root",}`), keys, parent)).toBeUndefined();
    expect(duplicateSetting(scope(`{"outside":${inner},"js/ts.tsdk.path":"root","other":[${inner}],"js/ts.tsdk.\\u0070ath":"second",}`), keys, parent)).toBe(keys[0]);
    expect(duplicateSetting(scope(`{"js/ts.experimental.useTsgo":true,"nested":${inner},"js/ts.experimental.useTsgo":false,"js/ts.tsdk.path":"one","js/ts.tsdk.path":"two"}`), keys, parent)).toBe(keys[1]);
  }
});
