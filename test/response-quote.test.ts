import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");
const invalid = "error TS6045: Unterminated quoted string in response file 'broken.rsp'.";

test("an unterminated response-file quote cannot masquerade as diagnostic parity", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-response-quote-"));
  try {
    const baseline = join(root, "baseline");
    const candidate = join(root, "tsrs");
    const report = join(root, "report.json");
    writeFileSync(join(root, "tsconfig.json"), "{}");
    writeFileSync(join(root, "broken.rsp"), '"unterminated\n');
    writeFileSync(report, "previous report\n");

    const compiler = (path: string, diagnostics: string, exit: number) => writeFileSync(path,
      `#!/bin/sh
if [ "$1" = "--version" ]; then echo 'Version 7.1.0'; exit 0; fi
cat <<'DIAGNOSTICS'
${diagnostics}
DIAGNOSTICS
exit ${exit}
`, { mode: 0o755 });
    for (const exit of [1, 2]) {
      compiler(baseline, invalid, exit);
      compiler(candidate, invalid, exit);
      const run = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--baseline", baseline,
        "--tsrs", candidate, "--json", report, "--", "@broken.rsp"], { cwd: root });
      expect(run.exitCode).toBe(2);
      expect(run.stderr.toString()).toContain("rejected compiler arguments: " + invalid);
      expect(run.stdout.toString()).toBe("");
      expect(readFileSync(report, "utf8")).toBe("previous report\n");
    }

    // A file-located diagnostic is still project evidence, not a global
    // command-line parse error, even when its numeric code is identical.
    compiler(baseline, "src/example.ts(2,3): " + invalid, 2);
    compiler(candidate, "src/example.ts(2,3): " + invalid, 2);
    const control = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--baseline", baseline,
      "--tsrs", candidate, "--json", report, "--", "--strict"], { cwd: root });
    expect(control.exitCode).toBe(0);
    const data = JSON.parse(readFileSync(report, "utf8"));
    expect(data.diagnostics.baselineCount).toBe(1);
    expect(data.diagnostics.same).toBe(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 15_000);

test("a response-file parser failure cannot establish Go-mode recovery", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-go-response-quote-"));
  try {
    const baseline = join(root, "baseline");
    const candidate = join(root, "tsrs");
    const report = join(root, "report.json");
    writeFileSync(join(root, "tsconfig.json"), "{}");
    // Model a compiler invocation that accepts the normal arguments but
    // rejects an invocation during the supplemental Go-mode check.
    writeFileSync(baseline, '#!/bin/sh\nif [ "$1" = --version ]; then echo "Version 7.1.0"; fi\n', { mode: 0o755 });
    writeFileSync(candidate, `#!/bin/sh
if [ "$1" = "--version" ]; then echo 'Version 7.1.0'; exit 0; fi
for arg in "$@"; do
  if [ "$arg" = '--checkerAssignment' ]; then
    cat <<'DIAGNOSTICS'
${invalid}
DIAGNOSTICS
    exit 2
  fi
done
echo 'src/example.ts(2,3): error TS2322: mismatch'
exit 2
`, { mode: 0o755 });
    const run = Bun.spawnSync([process.execPath, cli, root, "--runs", "1", "--baseline", baseline,
      "--tsrs", candidate, "--json", report], { cwd: root });
    expect(run.exitCode).toBe(1);
    const data = JSON.parse(readFileSync(report, "utf8"));
    expect(data.diagnostics.extra[0].goneInGoMode).toBe(null);
    expect(data.crashes[0]?.reason).toBe("rejected compiler arguments: " + invalid);
    expect(data.perf !== null).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 15_000);
