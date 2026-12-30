import { closeSync, constants, fstatSync, ftruncateSync, lstatSync, openSync, readlinkSync, realpathSync, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { dirname, isAbsolute, sep } from "node:path";
import { DoctorError } from "./resolve.ts";

type Option = "json" | "md";

function outputError(error: unknown, option: Option, path: string): never {
  const code = (error as NodeJS.ErrnoException).code;
  if (!code) throw error;
  throw new DoctorError(`cannot write --${option} report: ${path} (${code})`);
}

/** Keep the historic sequential-open/write path for pipes, devices and other streams. */
export function regularReportPair(a: string, b: string): boolean {
  let regular = true;
  for (const [option, path] of [["json", a], ["md", b]] as const) {
    try {
      const st = statSync(path, { throwIfNoEntry: false });
      if (st && !st.isFile() && !st.isDirectory()) regular = false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") outputError(error, option, path);
    }
  }
  return regular;
}

function prepare(option: Option, path: string) {
  let target = path;
  try {
    for (let hops = 0; ; hops++) {
      let fd: number;
      let created = false;
      try {
        fd = openSync(target, "wx");
        created = true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        // Opening an existing entry must never silently create its missing pointee.
        try {
          fd = openSync(target, constants.O_WRONLY);
        } catch (openError) {
          if ((openError as NodeJS.ErrnoException).code !== "ENOENT" ||
              !lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) throw openError;
          if (hops >= 40) throw new DoctorError(`cannot write --${option} report: ${path} (ELOOP)`);
          const link = readlinkSync(target);
          // Do not lexical-normalize nested link/.. segments in a relative target.
          if (isAbsolute(link)) target = link;
          else {
            const dir = realpathSync.native(dirname(target));
            target = (dir.endsWith(sep) ? dir : dir + sep) + link;
          }
          continue;
        }
      }
      try {
        return { option, path, target, fd, created, id: fstatSync(fd, { bigint: true }) };
      } catch (error) {
        closeSync(fd);
        throw error;
      }
    }
  } catch (error) {
    return outputError(error, option, path);
  }
}

type Output = ReturnType<typeof prepare>;

function fill(output: Output, contents: string): void {
  try {
    if (!output.id.isFile() || output.created) {
      writeFileSync(output.fd, contents);
      return;
    }
    // Preserve the previous file if the first write is rejected. If the
    // write is short, trim the old suffix before attempting the remainder.
    const bytes = Buffer.from(contents);
    const written = bytes.length ? writeSync(output.fd, bytes) : 0;
    ftruncateSync(output.fd, written);
    if (written < bytes.length) writeFileSync(output.fd, bytes.subarray(written));
  } catch (error) {
    outputError(error, output.option, output.path);
  }
}

function finish(output: Output, rollback: boolean): void {
  closeSync(output.fd);
  if (!rollback || !output.created) return;
  const entry = lstatSync(output.target, { bigint: true, throwIfNoEntry: false });
  if (entry?.isFile() && entry.size === 0n && entry.dev === output.id.dev && entry.ino === output.id.ino) {
    unlinkSync(output.target);
  }
}

/** Validate both destinations before truncation; no assumption about a volume's case behavior. */
export function writeReportPair(jsonPath: string, json: string, mdPath: string, md: string): void {
  const first = prepare("json", jsonPath);
  let second: Output | undefined;
  let jsonWritten = false;
  let mdWritten = false;
  try {
    second = prepare("md", mdPath);
    if (first.id.dev === second.id.dev && first.id.ino === second.id.ino) {
      throw new DoctorError("--json and --md must use different output paths");
    }
    fill(first, json);
    jsonWritten = true;
    fill(second, md);
    mdWritten = true;
  } finally {
    try {
      if (second) finish(second, !mdWritten);
    } finally {
      finish(first, !jsonWritten);
    }
  }
}
