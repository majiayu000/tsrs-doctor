// Run a compiler once and measure wall time, CPU time and peak RSS.

export interface RunResult {
  wallMs: number;
  cpuMs: number;
  maxRssBytes: number;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

export async function runOnce(bin: string, args: string[], cwd: string, timeoutSec: number): Promise<RunResult> {
  const start = performance.now();
  const proc = Bun.spawn([bin, ...args], { cwd, stdout: "pipe", stderr: "pipe", timeout: timeoutSec * 1000, killSignal: "SIGKILL" });
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  await proc.exited;
  const wallMs = performance.now() - start;
  const usage = proc.resourceUsage();
  if (!usage) throw new Error(`no resource usage reported for ${bin}`);
  return {
    wallMs,
    cpuMs: Number(usage.cpuTime.total) / 1000,
    maxRssBytes: usage.maxRSS,
    exitCode: proc.exitCode,
    signal: proc.signalCode === null ? null : String(proc.signalCode),
    timedOut: proc.signalCode !== null && wallMs >= timeoutSec * 1000,
    stdout,
    stderr,
  };
}

/** tsc-style compilers exit 0 (clean), 1 or 2 (diagnostics reported). Anything else is a crash. */
export function crashReason(r: RunResult): string | undefined {
  if (r.timedOut) return "timed out";
  if (r.signal) return `killed by ${r.signal}`;
  if (r.exitCode !== 0 && r.exitCode !== 1 && r.exitCode !== 2) return `exit code ${r.exitCode}`;
  // Recognize native crash headers, not the word panic in a diagnostic path.
  const plainStderr = r.stderr.replace(/\x1b\[[0-9;:]*m/g, "");
  if (/(?:^|[\r\n])(?:panic:|thread [^\r\n]+ panicked at\b)/.test(plainStderr)) return "panic in stderr";
  // A Go runtime fatal also exits 2, as does a normal compiler diagnostic.
  // A wrapper can write unrelated stderr: require the runtime's trace header,
  // rather than treating any line containing "fatal error" as a crash.
  if (r.exitCode === 2 &&
      /(?:^|[\r\n])fatal error: [^\r\n]+[\r\n]+(?:runtime stack:|goroutine \d+ [^[\r\n]*\[[^\]\r\n]+\]:)(?=[\r\n]|$)/.test(plainStderr)) {
    return "fatal runtime error in stderr";
  }
  // The JavaScript tsc baseline can abort after emitting some diagnostics.
  // Require its assertion header and a compiler stack frame, not ordinary stderr.
  if (r.exitCode === 1 &&
      /(?:^|[\r\n])Error: Debug Failure\.(?:[ \t][^\r\n]*)?(?:\r\n?|\n)[ \t]+at [^\r\n]*[\\/]lib[\\/](?:_?tsc|typescript)\.js:\d+:\d+\)?(?=[\r\n]|$)/.test(plainStderr)) {
    return "TypeScript internal error in stderr";
  }
  if ((r.exitCode === 1 || r.exitCode === 2) && !r.stdout.trim()) {
    return `exit code ${r.exitCode} without diagnostic output on stdout`;
  }
  return undefined;
}

export interface Stats {
  median: number;
  min: number;
  max: number;
}

export function stats(values: number[]): Stats {
  // The CLI defaults to three runs. Compare small samples directly without
  // allocating a sorted copy; strict comparisons preserve equal-value order.
  const n = values.length;
  if (n >= 1 && n <= 3) {
    let a = values[0]!;
    let b = values[1]!;
    let c = values[2]!;
    if (Number.isFinite(a) && (n === 1 || Number.isFinite(b)) && (n < 3 || Number.isFinite(c))) {
      if (n === 1) return { median: a, min: a, max: a };
      if (a > b) {
        const first = a;
        a = b;
        b = first;
      }
      if (n === 2) return { median: (a + b) / 2, min: a, max: b };
      if (b > c) {
        const middle = b;
        b = c;
        c = middle;
      }
      if (a > b) {
        const first = a;
        a = b;
        b = first;
      }
      return { median: b, min: a, max: c };
    }
  }
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const median = s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  return { median, min: s[0]!, max: s[s.length - 1]! };
}
