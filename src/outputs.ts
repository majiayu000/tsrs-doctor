import { existsSync, lstatSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, resolve, sep } from "node:path";
import { DoctorError } from "./resolve.ts";

// realpath on a new file fails, even if a link already points to its future name.
function destination(file: string): string {
  for (let hops = 0; ; hops++) {
    const parent = dirname(file);
    const dir = existsSync(parent) ? realpathSync.native(parent) : parent;
    if (!lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) return resolve(dir, basename(file));
    if (hops >= 40) throw new DoctorError("Too many symbolic links in report output");
    // Resolve relative targets from the physical parent, preserving any nested symlink/.. segments.
    const link = readlinkSync(file);
    file = isAbsolute(link) ? link : dir + sep + link;
  }
}

/** Refuse to overwrite the JSON report with Markdown when both name the same file. */
export function sameOutput(a: string, b: string): boolean {
  if (existsSync(a) && existsSync(b)) {
    const x = statSync(a, { bigint: true });
    const y = statSync(b, { bigint: true });
    return x.dev === y.dev && x.ino === y.ino;
  }
  return destination(a) === destination(b);
}
