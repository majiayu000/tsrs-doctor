#!/usr/bin/env node
// tsrs-doctor runs on Bun, which reports child-process peak memory. This launcher lets `npx` users
// get a clear message instead of "env: bun: No such file or directory".
import { spawn } from "node:child_process";
import { constants } from "node:os";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const bun = process.versions.bun ? process.execPath : "bun";
const child = spawn(bun, [cli, ...process.argv.slice(2)], { stdio: "inherit" });
// Process managers can signal just the npm launcher rather than the entire terminal group.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => child.kill(signal));
}
child.once("error", (error) => {
  if (error.code === "ENOENT") {
    console.error("tsrs-doctor needs Bun (https://bun.sh) to measure compiler memory.\nInstall it, then run: bunx tsrs-doctor");
  } else {
    console.error(`tsrs-doctor: could not start Bun: ${error.message}`);
  }
  process.exitCode = 2;
});
// A terminated Bun process has no numeric status. Preserve the shell convention
// so cancellation is distinguishable from a doctor setup error (exit 2).
child.once("exit", (status, signal) => {
  process.exitCode = status ?? (signal ? 128 + constants.signals[signal] : 2);
});
