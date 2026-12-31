import { spawnSync } from "node:child_process";

export function isRealNode(bin: string): boolean {
  const probe = spawnSync(bin, ["-p", "process.release.name === 'node' && !process.versions.bun"], { encoding: "utf8" });
  return probe.status === 0 && probe.stdout?.trim() === "true";
}

export function findRealNode(): string | null {
  const node = Bun.which("node");
  return node && isRealNode(node) ? node : null;
}
