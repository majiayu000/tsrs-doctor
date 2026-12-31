import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

function withToolchain(run: (f: {
  packages: string;
  install: (modules: string, key: string, metadata: string, version: string) => string;
  invoke: (...flags: string[]) => { baseline: { version: string; source: string }; tsrs: { version: string; source: string } };
}) => void) {
  const root = mkdtempSync(join(tmpdir(), "tsrs-doctor-alias-"));
  const project = join(root, "project");
  const doctor = join(root, "doctor");
  const packages = join(project, "node_modules");
  const bundled = join(doctor, "node_modules");
  const source = resolve(import.meta.dir, "..");
  const install = (modules: string, key: string, metadata: string, version: string) => {
    const pkg = join(modules, key);
    mkdirSync(join(pkg, "lib"), { recursive: true });
    writeFileSync(join(pkg, "package.json"), metadata);
    const bin = join(pkg, "compiler");
    writeFileSync(bin, `#!/bin/sh\n[ "$1" != "--version" ] || echo "Version ${version}"\n`, { mode: 0o755 });
    writeFileSync(join(pkg, "lib/getExePath.js"), `export default () => ${JSON.stringify(bin)};`);
    return bin;
  };
  try {
    mkdirSync(project);
    mkdirSync(bundled, { recursive: true });
    cpSync(join(source, "src"), join(doctor, "src"), { recursive: true });
    cpSync(join(source, "package.json"), join(doctor, "package.json"));

    symlinkSync(join(source, "node_modules/jsonc-parser"), join(bundled, "jsonc-parser"), "dir");
    writeFileSync(join(project, "tsconfig.json"), "{}");
    install(packages, "tsrs", '{"name":"tsrs","version":"7.1.0-beta.tsrs5"}', "7.1.0-beta (tsrs fixture)");
    install(packages, "typescript", '{"name":"typescript","version":"6.0.0","type":"module"}', "6.0.0");
    install(bundled, "typescript", '{"name":"typescript","version":"7.1.0-dev.20260930.4","type":"module"}', "7.1.0-dev.20260930.4");
    run({ packages, install, invoke: (...flags) => {
      const report = join(root, "report.json");
      const result = Bun.spawnSync([process.execPath, join(doctor, "src/cli.ts"), ".", "--runs", "1", "--json", report, ...flags], {
        cwd: project, stdout: "pipe", stderr: "pipe",
      });
      expect(result.stderr.toString()).not.toContain("unexpected alias helper");
      if (result.exitCode !== 0) throw new Error(result.stderr.toString());

      expect(result.exitCode).toBe(0);
      return JSON.parse(readFileSync(report, "utf8"));
    } });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const nativeAlias = '{"name":"typescript","version":"7.1.0-beta","type":"module"}';

test("CLI selects the project native alias instead of a version-skewed bundled compiler", () => {
  withToolchain(({ packages, install, invoke }) => {
    install(packages, "typescript7", nativeAlias, "7.1.0-beta");
    const { baseline, tsrs } = invoke();
    expect(baseline).toMatchObject({ version: "Version 7.1.0-beta", source: "project" });
    expect(tsrs).toMatchObject({ version: "Version 7.1.0-beta (tsrs fixture)", source: "project" });
    // Zero-padded build identifiers are valid, unlike numeric prerelease identifiers.
    const build = JSON.stringify({ name: "typescript", version: "7.1.0-rc.0+build.01", type: "module" });
    install(packages, "typescript7", build, "7.1.0-rc.0+build.01");
    expect(invoke().baseline).toMatchObject({ version: "Version 7.1.0-rc.0+build.01", source: "project" });
  });
});

test("CLI ignores alias manifests that do not identify a native TypeScript package", () => {
  withToolchain(({ packages, install, invoke }) => {
    for (const metadata of [
      '{"name":"unrelated","version":"7.1.0","type":"module"}',
      '{"name":"typescript","version":"6.0.0","type":"module"}',
      '{"name":"typescript","version":"7.invalid","type":"module"}',
      '{"name":"typescript","version":"7.1.0-dev..1","type":"module"}',
      '{',
    ]) {
      install(packages, "typescript7", metadata, "7.1.0");
      writeFileSync(join(packages, "typescript7/lib/getExePath.js"), 'throw new Error("unexpected alias helper");');
      expect(invoke().baseline).toMatchObject({ version: "Version 7.1.0-dev.20260930.4", source: "tsrs-doctor" });
    }
  });
});

test("CLI keeps native package and explicit path precedence over the alias", () => {
  withToolchain(({ packages, install, invoke }) => {
    const alias = install(packages, "typescript7", nativeAlias, "7.1.0-beta");
    install(packages, "@typescript/native-preview", '{"type":"module"}', "7.0.2");
    expect(invoke().baseline).toMatchObject({ version: "Version 7.0.2", source: "project" });
    install(packages, "typescript", '{"name":"typescript","version":"7.1.2","type":"module"}', "7.1.2");
    expect(invoke().baseline).toMatchObject({ version: "Version 7.1.2", source: "project" });
    expect(invoke("--baseline", alias).baseline).toMatchObject({ version: "Version 7.1.0-beta", source: "--baseline" });
  });
});

test("CLI selects native TypeScript packages whose manifest has a UTF-8 BOM", () => {
  withToolchain(({ packages, install, invoke }) => {
    install(packages, "typescript7", "\uFEFF" + nativeAlias, "7.1.0-beta");
    expect(invoke().baseline).toMatchObject({ version: "Version 7.1.0-beta", source: "project" });
    install(packages, "typescript", '\uFEFF{"name":"typescript","version":"7.1.2","type":"module"}', "7.1.2");
    expect(invoke().baseline).toMatchObject({ version: "Version 7.1.2", source: "project" });
  });
});
