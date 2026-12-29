import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const child = [process.execPath, "-e", "await Bun.sleep(500)"];

test("the advertised Bun floor excludes releases without spawn deadlines", () => {
  expect(Bun.semver.satisfies("1.2.5", manifest.engines.bun)).toBe(false);
  expect(Bun.semver.satisfies(Bun.version, manifest.engines.bun)).toBe(true);
});

test("the runtime terminates both version probes and timed compiles", async () => {
  const probe = Bun.spawnSync(child, { stdout: "pipe", stderr: "pipe", timeout: 50 });
  expect(probe.exitedDueToTimeout).toBe(true);
  const compile = Bun.spawn(child, { stdout: "pipe", stderr: "pipe", timeout: 50 });
  await compile.exited;
  expect(compile.signalCode).not.toBeNull();
});
