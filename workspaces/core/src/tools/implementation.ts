import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Bun evaluates this macro at build time. The standalone binary needs no source tree.
export function implementationDigest() {
  const root = resolve(import.meta.dir, "../../../..");
  const sources = new Bun.Glob(
    "workspaces/core/src/{snapshot,graph,contracts,sandbox,tools}/**/*.ts",
  );
  const paths = [
    ...sources.scanSync({ cwd: root }),
    "bun.lock",
    "mise.toml",
    "package.json",
    "tsconfig.json",
    "workspaces/core/build.ts",
    "workspaces/core/package.json",
  ].sort();
  const hash = new Bun.CryptoHasher("sha256");
  const encoder = new TextEncoder();
  for (const path of paths) {
    hash.update(encoder.encode(path + "\0"));
    hash.update(Bun.SHA256.hash(readFileSync(resolve(root, path))));
  }
  return hash.digest("hex");
}
