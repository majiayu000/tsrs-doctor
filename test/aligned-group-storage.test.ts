import { expect, test } from "bun:test";
import { alignDiagnostics, parseDiagnostics } from "../src/diagnostics.ts";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("identical ordered duplicate groups need no occurrence index in CLI", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrs-ordered-group-"));
  try {
    writeFileSync(join(root, "tsconfig.json"), "{}");
    const count = 4096;
    const common = Array.from({length: count}, (_, i) => `shared.ts(1,${i + 1}): error TS2322: message ${i}\n`).join("");
    for (const side of ["baseline", "tsrs"]) {
      const compiler = join(root, side);
      writeFileSync(compiler, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Version 7.1.0"; exit 0; fi\ncat ' + side + '.txt\nexit 1\n', { mode: 0o755 });
      writeFileSync(join(root, side + ".txt"), common + `other.ts(2,1): error TS2345: ${side}\n`);
    }
    const preload = join(root, "observe.ts");
    writeFileSync(preload, `let indexes=0;
const set=Map.prototype.set;
Map.prototype.set=function(key,value) {
  if(typeof key === "string" && /^\\d+\\0error\\0message /.test(key) && Array.isArray(value)) indexes++;
  return set.call(this,key,value);
};
process.on("exit",()=>console.error("occurrence indexes="+indexes));
`);
    const output = join(root, "report.json");
    const result = Bun.spawnSync([process.execPath, "--preload", preload, resolve(import.meta.dir, "../src/cli.ts"), ".", "--runs", "1", "--baseline", join(root,"baseline"), "--tsrs", join(root,"tsrs"), "--json", output], {cwd:root,stdout:"pipe",stderr:"pipe"});
    expect(result.exitCode).toBe(1);
    const diagnostics = JSON.parse(readFileSync(output, "utf8")).diagnostics;
    expect(diagnostics.same).toBe(count);
    expect(diagnostics.changed).toHaveLength(1);
    expect(diagnostics.missing).toEqual([]);
    expect(diagnostics.extra).toEqual([]);
    console.log(result.stderr.toString());
    expect(result.stderr.toString()).toContain("occurrence indexes=0\n");
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test("nearby unequal and reordered groups retain pairing and identity", () => {
  const parse = (parts: string[]) => parseDiagnostics(parts.map(p => `a.ts(1,2): error TS2322: ${p}`).join("\n"));
  const left = parse(["a","a","b"]);
  const same = parse(["a","a","b"]);
  expect(alignDiagnostics(left,same)).toEqual({same:3,missing:[],extra:[],changed:[]});
  const reordered = parse(["b","a","a"]);
  expect(alignDiagnostics(left,reordered)).toEqual({same:3,missing:[],extra:[],changed:[]});
  const changed = parse(["a","a","c"]);
  expect(alignDiagnostics(left,changed)).toEqual({same:2,missing:[],extra:[],changed:[{baseline:left[2]!,tsrs:changed[2]!}]});
  expect(alignDiagnostics(left,parse(["a","b"])).missing).toEqual([left[1]!]);
});
