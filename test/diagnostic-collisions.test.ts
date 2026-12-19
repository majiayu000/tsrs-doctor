import { expect, test } from "bun:test";
import { alignDiagnostics, goneInGoMode, parseDiagnostics, type Changed, type Diagnostic } from "../src/diagnostics.ts";

function diagnostic(message: string): Diagnostic {
  return parseDiagnostics("file.ts(2,3): error TS2322: " + message)[0]!;
}

test("reversed same-location diagnostics require only linear message reads", () => {
  let reads = 0;
  const baseline = Array.from({ length: 100 }, (_, i) => ({
    ...diagnostic("message"), get text() { reads++; return String(i); },
  }));
  const tsrs = [...baseline].reverse();
  expect(alignDiagnostics(baseline, tsrs).same).toBe(100);
  expect(reads).toBeLessThanOrEqual(4 * baseline.length);
});

test("consume the first exact duplicates and keep remaining encounter order", () => {
  const a = ["same", "missing", "also same", "other"].map(diagnostic);
  const b = ["same", "changed", "also same", "same", "extra"].map(diagnostic);
  const result = alignDiagnostics(a, b);
  expect(result.same).toBe(2);
  expect(result.changed[0]!.baseline).toBe(a[1]!);
  expect(result.changed[0]!.tsrs).toBe(b[1]!);
  expect(result.changed[1]!.baseline).toBe(a[3]!);
  expect(result.changed[1]!.tsrs).toBe(b[3]!);
  expect(result.extra[0]).toBe(b[4]!);
  expect(result.missing).toEqual([]);
});

test("Go mode indexes changes directly without projection arrays", () => {
  let projected = 0;
  class Changes extends Array<Changed> {
    override map<U>(callback: (value: Changed, index: number, array: Changed[]) => U): U[] {
      projected += this.length;
      return super.map(callback);
    }
  }
  const missing = diagnostic("missing");
  const extra = { ...diagnostic("extra"), line: 3 };
  const changed = new Changes();
  for (let i = 0; i < 1024; i++) {
    const baseline = { ...diagnostic("before"), line: i + 4 };
    const tsrs = { ...baseline, text: "after" };
    changed.push({ baseline, tsrs });
  }
  const gone = goneInGoMode({ same: 0, missing: [missing], extra: [extra], changed });
  expect(projected).toBe(0);
  expect(gone(changed[0]!.baseline, "missing")).toBe(false);
  expect(gone(changed[0]!.tsrs, "extra")).toBe(false);
  expect(gone({ ...changed[0]!.baseline, text: "elsewhere" }, "changed")).toBe(false);
  expect(gone(missing, "missing")).toBe(false);
  expect(gone(extra, "extra")).toBe(false);
  expect(gone({ ...missing, line: 1 }, "changed")).toBe(true);
});
