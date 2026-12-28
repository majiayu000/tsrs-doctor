import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// These are ordinary synthetic compiler runs. Count only the ANSI-stripping
// scan of these run streams, not compiler work or report rendering.
test.each([[1, 2], [3, 0], [0, 0]])(
  "only scans for the first crash of each compiler (baseline=%d, tsrs=%d)",
  (baselineCrash, tsrsCrash) => {
    const dir = mkdtempSync(join(tmpdir(), "doctor-first-crash-"));
    try {
      writeFileSync(join(dir, "tsconfig.json"), "{}");
      const baseline = join(dir, "baseline");
      const tsrs = join(dir, "tsrs");
      const json = join(dir, "report.json");
      const counts = join(dir, "scans.json");
      const trace = "ordinary compiler context\n".repeat(16384);
      writeFileSync(join(dir, "context.txt"), trace);
      for (const [name, at] of [["baseline", baselineCrash], ["tsrs", tsrsCrash]] as const) {
        writeFileSync(join(dir, name), [
          "#!/bin/sh",
          'if [ "$1" = --version ]; then echo "Version 7.1.0"; exit 0; fi',
          `n=$(cat ${name}.count 2>/dev/null || echo 0)`,
          'n=$((n + 1))',
          `echo "$n" > ${name}.count`,
          `printf 'doctor-scan:${name}:%s\\n' "$n" >&2`,
          "cat context.txt >&2",
          // Every run at or after the first crash produces its own marker,
          // proving that the report retains the first failure, not the last.
          ...(at ? [`if [ "$n" -ge ${at} ]; then`, `  printf 'panic: fixture ${name}:%s\\n' "$n" >&2`, 'fi'] : []),
          "echo 'index.ts(1,1): error TS2322: sample'",
          "exit 2", "",
        ].join("\n"), { mode: 0o755 });
      }
      const probe = join(dir, "probe.ts");
      writeFileSync(probe, `
        import { main } from ${JSON.stringify(resolve(import.meta.dir, "../src/cli.ts"))};
        import { writeFileSync } from "node:fs";
        const replace = String.prototype.replace;
        const scans = [];
        String.prototype.replace = function (...args) {
          const stream = String(this);
          if (stream.startsWith("doctor-scan:") && args[0] instanceof RegExp) {
            scans.push([stream.slice(0, stream.indexOf("\\n")), stream.length]);
          }
          return Reflect.apply(replace, this, args);
        };
        process.exitCode = await main(${JSON.stringify([
          dir, "--runs", "3", "--baseline", baseline, "--tsrs", tsrs, "--json", json,
        ])});
        writeFileSync(${JSON.stringify(counts)}, JSON.stringify(scans));
      `);
      const run = Bun.spawnSync([process.execPath, probe], { cwd: dir });
      const crashes = [["baseline", baselineCrash, "tsgo"], ["tsrs", tsrsCrash, "tsrs"]] as const;
      const expectedCrashes = crashes.filter(([, at]) => at > 0);
      expect(run.exitCode).toBe(expectedCrashes.length ? 1 : 0);
      const report = JSON.parse(readFileSync(json, "utf8"));
      expect(report.crashes.map((c: { compiler: string; reason: string; stderrTail: string }) => [
        c.compiler, c.reason, c.stderrTail.split("\n").at(-1),
      ])).toEqual(expectedCrashes.map(([name, at, compiler]) => [compiler, "panic in stderr", `panic: fixture ${name}:${at}`]));
      expect(report.perf === null).toBe(expectedCrashes.length > 0);
      expect(report.diagnostics.same).toBe(1);
      expect(report.diagnostics.goModeArgs).toBe(null);
      expect(readFileSync(join(dir, "baseline.count"), "utf8").trim()).toBe("3");
      expect(readFileSync(join(dir, "tsrs.count"), "utf8").trim()).toBe("3");
      const actual: [string, number][] = JSON.parse(readFileSync(counts, "utf8"));
      const expected = crashes.flatMap(([name, at]) =>
        Array.from({ length: at || 3 }, (_, i) => `doctor-scan:${name}:${i + 1}`));
      expect(actual.map(([id]) => id)).toEqual(expected);
      expect(actual.every(([, size]) => size >= trace.length)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
