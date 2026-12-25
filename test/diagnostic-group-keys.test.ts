import { expect, test } from "bun:test";
import { alignDiagnostics, parseDiagnostics } from "../src/diagnostics.ts";

for (const sameLocation of [false, true]) {
  test(`exact alignment reuses location key (${sameLocation ? "one group" : "unique"})`, () => {
    const count = 2048;
    const source = Array.from({ length: count }, (_, i) =>
      `src/${sameLocation ? "shared" : i}.ts(2,${i + 1}): error TS2322: message ${i}`).join("\n");
    const baseline = parseDiagnostics(source);
    const tsrs = parseDiagnostics(source).reverse();
    let pathReads = 0;
    for (const diag of [...baseline, ...tsrs]) {
      const file = diag.file;
      Object.defineProperty(diag, "file", { get() { pathReads++; return file; } });
    }
    const alignment = alignDiagnostics(baseline, tsrs);
    expect(alignment).toEqual({ same: count, missing: [], extra: [], changed: [] });
    console.log(`location reads (${sameLocation ? "one group" : "unique"}): ${pathReads}`);
    expect(pathReads).toBe(2 * count);
  });
}
