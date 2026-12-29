import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../src/cli.ts");

test("shared local extends DAG preflight does not expand every path", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-shared-bases-"));
  try {
    const write = (name: string, value: unknown) => writeFileSync(join(root, name), JSON.stringify(value));
    write("base0.json", { compilerOptions: { types: [] } });
    for (let i = 1; i <= 20; i++) write(`base${i}.json`, { extends: [`./base${i - 1}`, `./base${i - 1}`] });
    write("tsconfig.json", { extends: "./base20", include: [], references: [{ path: "./lib" }] });
    const r = Bun.spawnSync([process.execPath, cli, root, "--runs", "1"], { timeout: 4000, stdout: "pipe", stderr: "pipe" });
    expect(r.exitedDueToTimeout).toBe(false);
    expect(r.exitCode).toBe(2);
    expect(r.stderr.toString()).toContain("only lists project references");
    expect(r.stdout.toString()).toBe("");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 7000);

test("shared bases preserve source selectors, cycles and the depth cutoff", () => {
  const root = mkdtempSync(join(tmpdir(), "doctor-shared-bases-controls-"));
  try {
    const write = (name: string, value: unknown) => writeFileSync(join(root, name), JSON.stringify(value));
    write("none.json", {});
    write("shared.json", { extends: ["./none", "./none"] });
    write("source.json", { files: ["index.ts"] });
    write("cycle.json", { extends: ["./shared", "./cycle"] });
    write("invalid.json", []);
    for (let i = 0; i <= 64; i++) write(`depth${i}.json`, i ? { extends: `./depth${i - 1}` } : {});
    const cases = [
      { extends: ["./shared", "./shared"], reject: true },
      { extends: ["./source", "./shared"], reject: false },
      { extends: ["./shared", "./source"], reject: false },
      { extends: ["./shared", "./cycle"], reject: false },
      { extends: ["./shared", "./invalid"], reject: false },
      { extends: ["./shared", "./missing"], reject: false },
      { extends: "./depth63", reject: true },
      { extends: "./depth64", reject: false },
      { extends: ["./depth64", "./shared"], reject: false },
      { extends: ["./depth63", "./shared"], reject: true },
    ];
    for (const { extends: bases, reject } of cases) {
      write("tsconfig.json", { extends: bases, include: [], references: [{ path: "./lib" }] });
      const r = Bun.spawnSync([process.execPath, cli, root, "--baseline", join(root, "missing-compiler"), "--runs", "1"], { stdout: "pipe", stderr: "pipe" });
      expect(r.exitCode).toBe(2);
      if (reject) expect(r.stderr.toString()).toContain("only lists project references");
      else expect(r.stderr.toString().trim()).toBe(`tsrs-doctor: --baseline ${join(root, "missing-compiler")}: file not found`);
      expect(r.stdout.toString()).toBe("");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 10000);
