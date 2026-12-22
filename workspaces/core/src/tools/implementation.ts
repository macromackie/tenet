import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fingerprint, type Digest } from "../snapshot/index.ts";

const patterns = {
  external: new Bun.Glob("{artifacts,diagnostics,external,manifest}.ts"),
  native: new Bun.Glob("native.ts"),
  embedded: new Bun.Glob("{embedded,example-scope,example-facts,occurrences}.ts"),
  cargo: new Bun.Glob("rust/cargo.ts"),
  pythonTools: new Bun.Glob("python/rules.ts"),
  tsc: new Bun.Glob("typescript/tsc.ts"),
  oxlint: new Bun.Glob("typescript/oxlint.ts"),
  oxfmt: new Bun.Glob("typescript/oxfmt.ts"),
  declared: new Bun.Glob("{declared,hazards}.ts"),
  rustfmt: new Bun.Glob("rust/{rules,formatter-selection}.ts"),
  python: new Bun.Glob("python/**/*.ts"),
  rust: new Bun.Glob("rust/rules.ts"),
  typescript: new Bun.Glob("typescript/{rules,arguments}.ts"),
  universal: new Bun.Glob("{examples.ts,hazards.ts,ratchets.ts,requirements.ts,universal/**/*.ts}"),
};

export function implementationInventory() {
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
  ];
  return inventory(paths, (path) => readFileSync(resolve(root, path)));
}

// Unclassified helpers affect every pack and probe until assigned to a family.
export function inventory(paths: readonly string[], read: (path: string) => Uint8Array) {
  const prefix = "workspaces/core/src/tools/";
  const groups = Object.values(patterns);
  const shared = new Bun.CryptoHasher("sha256");
  const files = [];
  for (const path of paths.toSorted()) {
    const source = read(path);
    const local = path.slice(prefix.length);
    if (path.startsWith(prefix) && groups.some((group) => group.match(local))) {
      files.push({ path: local, hash: Bun.SHA256.hash(source, "hex") });
    } else shared.update(path + "\0").update(Bun.SHA256.hash(source));
  }
  return { shared: shared.digest("hex"), files };
}

export function probeDigests(shared: Digest, files: ReturnType<typeof inventory>["files"]) {
  function group(base: Digest, pattern: Bun.Glob) {
    const sources = files.filter(({ path }) => pattern.match(path));
    return fingerprint(["implementation/3", base, sources]);
  }
  const external = group(shared, patterns.external);
  const native = group(external, patterns.native);
  const embedded = group(shared, patterns.embedded);
  const cargo = group(native, patterns.cargo);
  const python = group(native, patterns.pythonTools);
  return new Map([
    ["tsc", group(native, patterns.tsc)],
    ["oxlint", group(native, patterns.oxlint)],
    ["oxfmt", group(native, patterns.oxfmt)],
    ["declared", group(external, patterns.declared)],
    ["cargo", cargo],
    ["clippy", cargo],
    ["rustfmt", group(cargo, patterns.rustfmt)],
    ["ruff", python],
    ["ty", python],
    ["python", group(embedded, patterns.python)],
    ["rust", group(embedded, patterns.rust)],
    ["typescript", group(embedded, patterns.typescript)],
    ["universal", group(embedded, patterns.universal)],
  ]);
}
