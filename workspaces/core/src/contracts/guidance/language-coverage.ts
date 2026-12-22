import { posix } from "node:path";
import { Schema } from "effect";
import { detectLanguageManifests } from "../../graph/index.ts";
import { effectivePacks, type PackId } from "../policy/tenet-config.ts";
import { Text } from "../policy/policy-values.ts";

export const LanguageCoverage = Schema.Struct({
  language: Text,
  roots: Schema.Array(Text),
  standalone: Schema.Array(Text),
  status: Schema.Literals(["adopted", "available", "unsupported"]),
});
export type LanguageCoverage = typeof LanguageCoverage.Type;

const languages: {
  language: keyof ReturnType<typeof detectLanguageManifests>;
  pack: PackId | null;
  extension: RegExp;
}[] = [
  { language: "typescript", pack: "typescript@1", extension: /\.(?:[cm]?[jt]s|[jt]sx)$/u },
  { language: "python", pack: "python@1", extension: /\.pyi?$/u },
  { language: "rust", pack: "rust@1", extension: /\.rs$/u },
  { language: "bazel", pack: null, extension: /\.bzl$/u },
  { language: "opentofu", pack: null, extension: /\.tf$/u },
  { language: "go", pack: null, extension: /\.go$/u },
];

function owned(path: string, roots: ReadonlySet<string>) {
  for (let dir = posix.dirname(path); ; dir = posix.dirname(dir)) {
    if (roots.has(dir)) return true;
    if (dir === "." || dir === "/") return false;
  }
}

export function languageCoverage(paths: readonly string[], selected: readonly PackId[] = []) {
  const adopted = effectivePacks(selected);
  const manifests = detectLanguageManifests(paths);
  const result: LanguageCoverage[] = [];
  for (const { language, pack, extension } of languages) {
    const roots = manifests[language];
    const owners = new Set(roots);
    const standalone = paths.filter((path) => extension.test(path) && !owned(path, owners)).sort();
    if (!roots.length && !standalone.length) continue;
    let status: LanguageCoverage["status"] = "unsupported";
    if (pack) status = adopted.includes(pack) ? "adopted" : "available";
    result.push({ language, roots, standalone, status });
  }
  return result;
}
