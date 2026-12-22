import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// Bun runs this macro before bundling so a checkout cannot supply its own verifier.
export function engineDigest() {
  const root = join(import.meta.dir, "../..");
  const paths = [...new Bun.Glob("{review,check,cli}/**/*.ts").scanSync({ cwd: root })].sort();
  const hash = new Bun.CryptoHasher("sha256");
  for (const path of paths) {
    hash.update(path + "\0");
    hash.update(Bun.SHA256.hash(readFileSync(join(root, path))));
  }
  for (const specifier of [
    "@earendil-works/pi-codemode/worker",
    "@earendil-works/pi-durable/codemode",
    "quickjs-wasi/quickjs.wasm",
  ]) {
    hash.update(specifier + "\0");
    hash.update(Bun.SHA256.hash(readFileSync(fileURLToPath(import.meta.resolve(specifier)))));
  }
  hash.update(readFileSync(join(root, "../package.json")));
  return hash.digest("hex");
}
