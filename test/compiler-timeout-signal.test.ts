import { expect, test } from "bun:test";
import { crashReason, runOnce } from "../src/run.ts";

test("a compiler that exits cleanly on SIGTERM cannot turn its deadline into success", async () => {
  const script = 'process.on("SIGTERM", () => process.exit(0)); console.log("ready"); setTimeout(() => process.exit(0), 3000);';
  const result = await runOnce(process.execPath, ["-e", script], process.cwd(), 1);
  expect(result.stdout.trim()).toBe("ready");
  expect(crashReason(result)).toBe("timed out");
}, 8000);
