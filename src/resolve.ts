// Locate the native tsrs binary and a baseline compiler (tsgo / TS 7 tsc, or a TS 5/6 tsc).

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export interface Compiler {
  name: string;
  bin: string;
  version: string;
  /** Where it was found: "--tsrs", "project", "tsrs-doctor". */
  source: string;
  /** Baseline is a TS 5/6 JavaScript tsc, which tsrs does not target. */
  legacy?: boolean;
}

export class DoctorError extends Error {}

const SELF_DIR = resolve(import.meta.dir, "..");

function findPackageDir(from: string, name: string): string | undefined {
  let dir = resolve(from);
  while (true) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

function packageMajor(version: string): number | undefined {
  const match = /^(0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(version);
  // Numeric prerelease identifiers cannot be zero-padded; build identifiers can.
  if (!match || match[2]?.split(".").some((id) => /^0\d+$/.test(id))) return undefined;
  return Number(match[1]);
}

function readPackageMajor(pkgDir: string): number {
  const manifest = join(pkgDir, "package.json");
  let metadata: { version?: unknown } | null;
  try {
    metadata = JSON.parse(readFileSync(manifest, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new DoctorError(`${manifest}: could not read package metadata: ${reason}`);
  }
  const version = metadata?.version;
  if (typeof version !== "string" || !version.trim()) {
    throw new DoctorError(`${manifest}: expected a non-empty package version string`);
  }
  const major = packageMajor(version.trim());
  if (major === undefined) throw new DoctorError(`${manifest}: expected a valid package version`);
  return major;
}

/** Recognize the conventional npm alias without loading another package's helper. */
function findNativeAlias(projectDir: string): string | undefined {
  const pkg = findPackageDir(projectDir, "typescript7");
  if (!pkg) return undefined;
  try {
    const manifest: { name?: unknown; version?: unknown } | null = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8").replace(/^\uFEFF/, ""));
    if (manifest?.name !== "typescript" || typeof manifest.version !== "string") return undefined;
    const major = packageMajor(manifest.version);
    return major !== undefined && major >= 7 && existsSync(join(pkg, "lib", "getExePath.js")) ? pkg : undefined;
  } catch {
    return undefined;
  }
}

async function exeFromPackage(pkgDir: string): Promise<string> {
  const helper = join(pkgDir, "lib", "getExePath.js");
  if (!existsSync(helper)) throw new DoctorError(`${pkgDir} has no lib/getExePath.js; is this a native TypeScript 7 / tsrs package?`);
  let bin: unknown;
  try {
    const mod = await import(pathToFileURL(helper).href);
    bin = mod.default();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new DoctorError(`${helper}: ${reason}`);
  }
  if (typeof bin !== "string" || !bin.trim()) {
    throw new DoctorError(`${helper}: expected a non-empty binary path`);
  }
  return bin;
}

// Use the compilation directory for cwd-sensitive compiler launchers.
export function binaryVersion(bin: string, flag?: string, timeoutSec?: number, cwd?: string): string {
  const target = flag ? `${flag} ${bin}` : bin;
  const r = (() => {
    try {
      return Bun.spawnSync([bin, "--version"], { cwd, stdout: "pipe", stderr: "pipe", timeout: timeoutSec === undefined ? undefined : timeoutSec * 1000 });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new DoctorError(`${target}: could not run --version: ${reason}`);
    }
  })();
  if (r.exitedDueToTimeout) throw new DoctorError(`${target}: --version timed out after ${timeoutSec} second(s)`);
  if (r.exitCode !== 0) {
    const diagnostic = r.stderr.toString().trim() || r.stdout.toString().trim();
    throw new DoctorError(`${bin} --version failed (exit ${r.exitCode})${diagnostic ? `: ${diagnostic}` : ""}`);
  }
  const version = r.stdout.toString().trim();
  if (!version) throw new DoctorError(`${target}: --version printed no version on stdout`);
  return version;
}

function checkExplicit(bin: string, flag: string): string {
  const abs = resolve(bin);
  if (!existsSync(abs)) throw new DoctorError(`${flag} ${bin}: file not found`);
  let directory: boolean;
  try {
    directory = statSync(abs).isDirectory();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new DoctorError(`${flag} ${bin}: could not inspect compiler path: ${reason}`);
  }
  if (directory) {
    throw new DoctorError(`${flag} ${bin}: expected a compiler executable file, got a directory`);
  }
  return abs;
}

export async function resolveTsrs(projectDir: string, explicit?: string, timeoutSec?: number): Promise<Compiler> {
  if (explicit) {
    const bin = checkExplicit(explicit, "--tsrs");
    return { name: "tsrs", bin, version: binaryVersion(bin, "--tsrs", timeoutSec, projectDir), source: "--tsrs" };
  }
  for (const [from, source] of [[projectDir, "project"], [SELF_DIR, "tsrs-doctor"]] as const) {
    const pkg = findPackageDir(from, "tsrs");
    if (!pkg) continue;
    const bin = await exeFromPackage(pkg);
    return { name: "tsrs", bin, version: binaryVersion(bin, undefined, timeoutSec, projectDir), source };
  }
  throw new DoctorError("tsrs not found. Install it with `bun add -d tsrs` or pass --tsrs <path to native binary>.");
}

export async function resolveBaseline(projectDir: string, explicit?: string, timeoutSec?: number): Promise<Compiler> {
  if (explicit) {
    const bin = checkExplicit(explicit, "--baseline");
    const version = binaryVersion(bin, "--baseline", timeoutSec, projectDir);
    // A TS 5/6 tsc works as a baseline, but tsrs ports TypeScript 7, so the caller warns about it.
    const legacy = Number(tsVersionOf(version)?.split(".")[0]) < 7;
    return { name: legacy ? "tsc" : "tsgo", bin, version, source: "--baseline", legacy };
  }
  for (const [from, source] of [[projectDir, "project"], [SELF_DIR, "tsrs-doctor"]] as const) {
    const ts = findPackageDir(from, "typescript");
    const pkg = ts && readPackageMajor(ts) >= 7
      ? ts
      : findPackageDir(from, "@typescript/native-preview") ?? (source === "project" ? findNativeAlias(from) : undefined);
    if (!pkg) continue;
    const bin = await exeFromPackage(pkg);
    return { name: "tsgo", bin, version: binaryVersion(bin, undefined, timeoutSec, projectDir), source };
  }
  throw new DoctorError(
    "No TypeScript 7 compiler found. Install `typescript@7` or `@typescript/native-preview`, or pass --baseline <path>.",
  );
}

/** "Version 7.1.0-dev.20260930.4 (tsrs ...)" -> "7.1.0-dev.20260930.4" */
export function tsVersionOf(versionLine: string): string | undefined {
  const plain = versionLine.replace(/\x1b\[[0-9;:]*m/g, "");
  return /^[ \t]*Version[ \t]+(\S+)/m.exec(plain)?.[1];
}
