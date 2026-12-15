import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Bun evaluates this macro at build time. The standalone binary needs no source tree.
export function implementationDigest() {
  const root = resolve(import.meta.dir, "../../../..");
  const sources = new Bun.Glob(
    "workspaces/core/src/{contracts,graph,packs,snapshot,mechanical,sandbox,kernel,evidence}/**/*.ts",
  );
  const paths = [...sources.scanSync({ cwd: root }), "bun.lock", "mise.toml"].sort();
  const hash = new Bun.CryptoHasher("sha256");
  const encoder = new TextEncoder();
  for (const path of paths) {
    hash.update(encoder.encode(path + "\0"));
    hash.update(Bun.SHA256.hash(readFileSync(resolve(root, path))));
  }
  return hash.digest("hex");
}
