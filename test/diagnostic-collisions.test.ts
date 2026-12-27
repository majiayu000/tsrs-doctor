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

test("large same-location groups keep all unpaired diagnostics", () => {
  const common = diagnostic("common");
  const other = diagnostic("other");
  const count = 1_000_000;
  const repeated = Array<Diagnostic>(count).fill(other);
  // Identical source locations are common in generated one-line files.
  // Preserve the original references and multiplicities, even for a group
  // larger than the runtime's maximum function argument count.
  const missing = alignDiagnostics(repeated, []);
  expect(missing.missing.length).toBe(count);
  expect(missing.missing[0]).toBe(other);
  expect(missing.missing.at(-1)).toBe(other);
  expect(missing.extra.length).toBe(0);

  const extra = alignDiagnostics([], repeated);
  expect(extra.extra.length).toBe(count);
  expect(extra.extra[0]).toBe(other);
  expect(extra.extra.at(-1)).toBe(other);
  expect(extra.missing.length).toBe(0);

  // Exercise the remaining unmatched tail of a mixed group as well.
  const mixed = alignDiagnostics([common, ...repeated], [common]);
  expect(mixed.same).toBe(1);
  expect(mixed.missing.length).toBe(count);
  expect(mixed.missing[0]).toBe(other);
  expect(mixed.missing.at(-1)).toBe(other);
  const reverse = alignDiagnostics([common], [common, ...repeated]);
  expect(reverse.same).toBe(1);
  expect(reverse.extra.length).toBe(count);
  expect(reverse.extra[0]).toBe(other);
  expect(reverse.extra.at(-1)).toBe(other);
});

test("dense same-location matches use bounded indexed tracking without losing duplicate order", () => {
  const common = diagnostic("common");
  const changes = Array.from({ length: 8192 }, (_, i) => ({ ...common, text: "message " + (i % 15) }));
  const baseline = changes.slice().reverse();
  let insertions = 0;
  const native = Set.prototype.add;
  Set.prototype.add = function (value) {
    if (typeof value === "number") insertions++;
    return native.call(this, value);
  };
  let result: ReturnType<typeof alignDiagnostics>;
  try {
    result = alignDiagnostics(baseline, changes);
  } finally {
    Set.prototype.add = native;
  }
  expect(result).toEqual({ same: changes.length, missing: [], extra: [], changed: [] });
  expect(insertions).toBe(0);
  // A sparse match must still leave the right encounter order intact.
  const sparse = alignDiagnostics([changes[0]!], changes);
  expect(sparse.same).toBe(1);
  expect(sparse.extra).toEqual(changes.slice(1));
});
