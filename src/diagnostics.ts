// Parse `--pretty false` compiler output and align two diagnostic sets by (file, line, code).

import { posix, win32 } from "node:path";

export interface Diagnostic {
  kind: "file" | "global" | "other";
  file: string;
  line: number;
  col: number;
  category: string;
  code: number;
  /** Header message plus indented continuation lines (message chain, related info). */
  text: string;
}

const FILE_RE = /^([^\r\n]+?)\((\d+),(\d+)\): (error|warning|message|suggestion) TS(\d+):(?: ([^\r\n]*))?$/;
const GLOBAL_RE = /^(error|warning|message|suggestion) TS(\d+):(?: ([^\r\n]*))?$/;

export function parseDiagnostics(output: string, cwd?: string): Diagnostic[] {
  const normalizePath = pathNormalizer(cwd);
  const out: Diagnostic[] = [];
  // Consume one physical line at a time. Keeping the next CR and LF
  // positions separately avoids repeatedly searching the same long suffix.
  let start = 0;
  let cr = output.indexOf("\r");
  let lf = output.indexOf("\n");
  while (start < output.length) {
    const end = Math.min(cr < 0 ? output.length : cr, lf < 0 ? output.length : lf);
    const line = output.slice(start, end).trimEnd();
    start = end + (end === cr && lf === cr + 1 ? 2 : 1);
    if (cr >= 0 && cr < start) cr = output.indexOf("\r", start);
    if (lf >= 0 && lf < start) lf = output.indexOf("\n", start);
    if (line === "") continue;
    // A relative file name can start with whitespace. Match full headers before continuations.
    // All file headers contain this literal delimiter. Avoid scanning long
    // message chains with the full header regex when it cannot match.
    let m = line.length < 256 || line.includes("): ") ? FILE_RE.exec(line) : null;
    if (m) {
      const file = normalizePath(m[1]!);
      out.push({ kind: "file", file, line: +m[2]!, col: +m[3]!, category: m[4]!, code: +m[5]!, text: m[6] ?? "" });
      continue;
    }
    const last = out[out.length - 1];
    if (/^\s/.test(line) && last && last.kind !== "other") {
      last.text += "\n" + line.trim();
      continue;
    }
    m = GLOBAL_RE.exec(line);
    if (m) {
      out.push({ kind: "global", file: "", line: 0, col: 0, category: m[1]!, code: +m[2]!, text: m[3] ?? "" });
      continue;
    }
    // Unrecognized output is kept and compared verbatim so nothing is dropped silently.
    out.push({ kind: "other", file: "", line: 0, col: 0, category: "", code: 0, text: line.trim() });
  }
  return out;
}

/** Parsed diagnostics are read-only throughout a comparison. Reuse exact
 * output across timed samples, scoped to one working directory. */
export function createDiagnosticParser(cwd: string): (output: string) => Diagnostic[] {
  const cache = new Map<string, Diagnostic[]>();
  return (output) => {
    let diagnostics = cache.get(output);
    if (!diagnostics) {
      diagnostics = parseDiagnostics(output, cwd);
      // Bound retention when every timed run produces distinct output.
      if (cache.size === 2) cache.delete(cache.keys().next().value!);
      cache.set(output, diagnostics);
    }
    return diagnostics;
  };
}

// Keep the two most recently used raw spellings, scoped to this invocation.
// Alternating diagnostics from two files need not repeat lexical normalization.
function pathNormalizer(cwd?: string) {
  const prefix = cwd ? normalizeLexicalPath(cwd).replace(/\/?$/, "/") : undefined;
  const absoluteCwd = prefix !== undefined && (posix.isAbsolute(prefix) || /^[A-Za-z]:\//.test(prefix));
  const windowsCwd = prefix && (/^[A-Z]:\//.test(prefix) || /^\/\/(?![?.]\/)[^/]+\/[^/]+\//.test(prefix)) ? prefix : undefined;
  let previous: string | undefined;
  let normalized = "";
  let older: string | undefined;
  let olderNormalized = "";
  return (path: string) => {
    if (path !== previous) {
      if (path === older) {
        older = previous;
        previous = path;
        const result = olderNormalized;
        olderNormalized = normalized;
        normalized = result;
        return normalized;
      }
      older = previous;
      olderNormalized = normalized;
      normalized = normalizeLexicalPath(path, windowsCwd);
      // Files in a sibling package can be printed as ../shared/a.ts or by
      // absolute path. Resolve only escaping relative names, lexically, so
      // outside paths keep their existing absolute display and identity.
      if (prefix) {
        if (absoluteCwd && normalized.startsWith("../")) normalized = normalizeLexicalPath(prefix + normalized);
        if (normalized.startsWith(prefix)) normalized = normalized.slice(prefix.length);
      }
      previous = path;
    }
    return normalized;
  };
}

/** Normalize lexical paths only; source files need not exist on the reporting host. */
function normalizeLexicalPath(p: string, windowsCwd?: string): string {
  const slash = p.replace(/\\/g, "/");
  // A single leading separator names the root of the current drive or share.
  // C:src is relative to C:'s current directory, not C:/. Never consult the
  // reporting host's per-drive cwd when the project is on a different volume.
  const drive = windowsCwd && /^([A-Za-z]:)(?!\/)/.exec(slash)?.[1]?.toUpperCase();
  let windowsPath: string | undefined;
  if (windowsCwd && (/^\/(?!\/)/.test(slash) || (drive && drive === windowsCwd.slice(0, 2)))) {
    windowsPath = win32.resolve(windowsCwd, slash);
  } else if (drive || /^(?:[A-Za-z]:\/|\/\/[^/])/.test(slash)) {
    windowsPath = win32.normalize(slash);
  }
  if (windowsPath !== undefined) {
    return windowsPath.replace(/\\/g, "/").replace(/^[a-z]:/, (drive) => drive.toUpperCase());
  }
  return posix.normalize(slash);
}

export function formatDiagnostic(d: Diagnostic): string {
  if (d.kind === "other") return d.text;
  const head = `${d.category} TS${d.code}: ${d.text}`;
  return d.kind === "file" ? `${d.file}(${d.line},${d.col}): ${head}` : head;
}

export function diagKey(d: Diagnostic): string {
  return `${d.kind}\0${d.file}\0${d.line}\0${d.code}`;
}

function exactKey(d: Diagnostic): string {
  return `${diagKey(d)}\0${withinGroupKey(d)}`;
}

// The group already agrees on kind, file, line and code. Do not rebuild
// that common location prefix for each exact occurrence inside it.
function withinGroupKey(d: Diagnostic): string {
  return `${d.col}\0${d.category}\0${d.text}`;
}

export interface Changed {
  baseline: Diagnostic;
  tsrs: Diagnostic;
}

export interface Alignment {
  same: number;
  /** In the baseline only: tsrs misses it. */
  missing: Diagnostic[];
  /** In tsrs only. */
  extra: Diagnostic[];
  /** Same file, line and code, different column, category or text. */
  changed: Changed[];
}

// Exact identities have already been removed. If the default pairing would
// cross columns, reserve all available same-column pairs before calling a
// diagnostic moved, missing or extra. Only the two temporary tails are compacted.
function pairSameColumns(b: Diagnostic[], t: Diagnostic[], changed: Changed[]): void {
  const n = Math.min(b.length, t.length);
  let i = 0;
  while (i < n && b[i]!.col === t[i]!.col) i++;
  if (i === n) return; // The encounter-order fallback already pairs all possible columns.

  // Index the smaller tail backwards so pop() consumes its first occurrence.
  const small = b.length <= t.length ? b : t;
  const large = small === b ? t : b;
  const byColumn = new Map<number, number[]>();
  for (let j = small.length - 1; j >= 0; j--) {
    const col = small[j]!.col;
    const indices = byColumn.get(col);
    if (indices) indices.push(j);
    else byColumn.set(col, [j]);
  }
  const used = new Uint8Array(small.length);
  let kept = 0;
  for (const d of large) {
    const j = byColumn.get(d.col)?.pop();
    if (j === undefined) large[kept++] = d;
    else {
      used[j] = 1;
      const match = small[j]!;
      changed.push(small === b ? { baseline: match, tsrs: d } : { baseline: d, tsrs: match });
    }
  }
  large.length = kept;
  kept = 0;
  for (let j = 0; j < small.length; j++) if (!used[j]) small[kept++] = small[j]!;
  small.length = kept;
}

export function alignDiagnostics(baseline: Diagnostic[], tsrs: Diagnostic[]): Alignment {
  const groups = new Map<string, { b: Diagnostic[]; t: Diagnostic[] }>();
  const group = (d: Diagnostic) => {
    const k = diagKey(d);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { b: [], t: [] }));
    return g;
  };
  for (const d of baseline) group(d).b.push(d);
  for (const d of tsrs) group(d).t.push(d);

  const result: Alignment = { same: 0, missing: [], extra: [], changed: [] };
  for (const { b, t } of groups.values()) {
    if (!b.length) {
      for (const d of t) result.extra.push(d);
      continue;
    }
    if (!t.length) {
      for (const d of b) result.missing.push(d);
      continue;
    }
    if (b.length === 1 && t.length === 1) {
      if (withinGroupKey(b[0]!) === withinGroupKey(t[0]!)) result.same++;
      else result.changed.push({ baseline: b[0]!, tsrs: t[0]! });
      continue;
    }

    // When all occurrences already agree in encounter order, no index or
    // match flags are needed. Differing or reordered groups keep the exact
    // occurrence matching below.
    if (b.length === t.length && b.every((d, i) =>
      d.col === t[i]!.col && d.category === t[i]!.category && d.text === t[i]!.text)) {
      result.same += b.length;
      continue;
    }

    // Index in reverse so pop() consumes the first exact occurrence. Keep
    // unpaired entries in encounter order for the existing change pairing.
    const positions = new Map<string, number[]>();
    for (let i = t.length - 1; i >= 0; i--) {
      const key = withinGroupKey(t[i]!);
      const indices = positions.get(key);
      if (indices) indices.push(i);
      else positions.set(key, [i]);
    }
    // Dense matches need only a byte per tsrs occurrence rather than a
    // hash-set entry. Keep sparse/small groups on the existing set path
    // so a huge right-hand group with very few matches stays cheap.
    const flags = t.length >= 64 && b.length >= t.length / 32 ? new Uint8Array(t.length) : undefined;
    const matched = flags ? undefined : new Set<number>();
    let same = 0;
    const unmatched: Diagnostic[] = [];
    for (const d of b) {
      const index = positions.get(withinGroupKey(d))?.pop();
      if (index === undefined) unmatched.push(d);
      else {
        same++;
        if (flags) flags[index] = 1;
        else matched!.add(index);
      }
    }
    result.same += same;
    const rest = t.filter((_, i) => flags ? flags[i] === 0 : !matched!.has(i));
    pairSameColumns(unmatched, rest, result.changed);
    const n = Math.min(unmatched.length, rest.length);
    for (let i = 0; i < n; i++) result.changed.push({ baseline: unmatched[i]!, tsrs: rest[i]! });
    // Avoid spreading arbitrarily large groups into function arguments.
    // Append the unmatched tails without allocating intermediate slices.
    for (let i = n; i < unmatched.length; i++) result.missing.push(unmatched[i]!);
    for (let i = n; i < rest.length; i++) result.extra.push(rest[i]!);
  }
  const byPos = (a: Diagnostic, b: Diagnostic) =>
    a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col || a.code - b.code;
  result.missing.sort(byPos);
  result.extra.sort(byPos);
  result.changed.sort((a, b) => byPos(a.baseline, b.baseline));
  return result;
}

export function hasDifferences(a: Alignment): boolean {
  return a.missing.length + a.extra.length + a.changed.length > 0;
}

/** Diagnostics (by exact identity) that do not appear in every run. */
export function unstableKeys(runs: Diagnostic[][]): Set<string> {
  const unstable = new Set<string>();
  if (runs.length < 2) return unstable;
  // The comparison parser reuses the same read-only array for identical
  // output. If every sample is that array, all multiplicities agree without
  // constructing exact keys or counting occurrences.
  const first = runs[0];
  if (Array.isArray(first)) {
    let i = 1;
    // Indexing sees missing entries rather than skipping sparse slots.
    while (i < runs.length && runs[i] === first) i++;
    if (i === runs.length) {
      // Keep the old traversal's error for missing/null diagnostic elements.
      let valid = true;
      for (const d of first) {
        if (d == null) {
          valid = false;
          break;
        }
      }
      if (valid) return unstable;
    }
  }
  // Each identity needs only the initial multiplicity and its most recent run.
  // A null entry records a known change without disturbing first-seen order.
  const counts = new Map<string, { first: number; run: number; count: number } | null>();
  for (const [run, diagnostics] of runs.entries()) {
    for (const d of diagnostics) {
      const key = exactKey(d);
      const seen = counts.get(key);
      if (seen === null) continue;
      if (!seen) {
        counts.set(key, run === 0 ? { first: 1, run, count: 1 } : null);
      } else if (seen.run === run) {
        seen.count++;
        if (run === 0) seen.first++;
      } else if (seen.run + 1 !== run || seen.count !== seen.first) {
        counts.set(key, null);
      } else {
        seen.run = run;
        seen.count = 1;
      }
    }
  }
  for (const [key, seen] of counts) {
    if (!seen || seen.run !== runs.length - 1 || seen.count !== seen.first) unstable.add(key);
  }
  return unstable;
}

export function isUnstable(d: Diagnostic, unstable: Set<string>): boolean {
  return unstable.has(exactKey(d));
}

export type Side = "missing" | "extra" | "changed";

/** Classify each default-mode occurrence once, as the report walks the differences. */
export function goneInGoMode(
  goAlign: Alignment,
  defaultChanges: Changed[] = [],
): (d: Diagnostic, side: Side, changedTo?: Diagnostic) => boolean {
  const baselineLeft = new Map<string, number>();
  const tsrsLeft = new Map<string, number>();
  const increment = (counts: Map<string, number>, key: string) => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  const consume = (counts: Map<string, number>, key: string) => {
    const count = counts.get(key) ?? 0;
    if (count === 0) return false;
    counts.set(key, count - 1);
    return true;
  };
  // Reserve exact pairs before walking the report. Otherwise an earlier
  // A → X (or missing A) can take A from a surviving A → Y.
  const pairKey = (before: Diagnostic, after: Diagnostic) => JSON.stringify([exactKey(before), withinGroupKey(after)]);
  const wanted = new Map<string, number>();
  const retained = new Map<string, number>();
  for (const { baseline, tsrs } of defaultChanges) increment(wanted, pairKey(baseline, tsrs));

  const groupsLeft = new Set<string>();
  for (const d of goAlign.missing) {
    increment(baselineLeft, exactKey(d));
    groupsLeft.add(diagKey(d));
  }
  for (const d of goAlign.extra) {
    increment(tsrsLeft, exactKey(d));
    groupsLeft.add(diagKey(d));
  }
  for (const { baseline, tsrs } of goAlign.changed) {
    groupsLeft.add(diagKey(baseline));
    const key = pairKey(baseline, tsrs);
    if (consume(wanted, key)) {
      increment(retained, key);
    } else {
      increment(baselineLeft, exactKey(baseline));
      increment(tsrsLeft, exactKey(tsrs));
    }
  }
  return (d, side, changedTo) => {
    if (side === "missing") return !consume(baselineLeft, exactKey(d));
    if (side === "extra") return !consume(tsrsLeft, exactKey(d));
    if (changedTo) {
      if (consume(retained, pairKey(d, changedTo))) return false;
      // A location may contain several changed diagnostics. A default pair
      // is fully recovered only when neither exact side still differs. Consume
      // both sides (even when the first persists) to retain multiplicity.
      const baselineStillDiffers = consume(baselineLeft, exactKey(d));
      const tsrsStillDiffers = consume(tsrsLeft, exactKey(changedTo));
      return !baselineStillDiffers && !tsrsStillDiffers;
    }
    // Without the changed-to occurrence only the group-level answer is known.
    return !groupsLeft.has(diagKey(d));
  };
}
