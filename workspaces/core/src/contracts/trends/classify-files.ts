import { isUtf8 } from "node:buffer";
import { Effect, Schema as S } from "effect";
import { aliasChanges, hashBytes, type Digest, type Snapshot } from "../../snapshot/index.ts";
import {
  generatedHeader,
  readGeneratedPatterns,
  roleAssignment,
  rustTestOnly,
} from "../../graph/index.ts";
import { explicitRoles, Config } from "../policy/tenet-config.ts";
import { source as readText } from "../policy/read-source.ts";
import { source } from "../policy/source-kinds.ts";

export type Group = "production" | "test" | "fixture" | "snapshot" | "story";
export type File = { group: Group | null; lines: number };
export type Endpoint = ReadonlyMap<string, File>;

export function category(path: string, role: string): Group | undefined {
  if (role === "generated") return;
  if (/(?:^|\/)(?:__snapshots__|goldens?)\/|\.(?:snap|golden)$/u.test(path)) return "snapshot";
  if (/(?:^|\/)(?:fixtures|__fixtures__)\//u.test(path)) return "fixture";
  if (role === "story" || /\.stories\./u.test(path)) return "story";
  if (!source.test(path)) return;
  if (role === "test" || role === "production") return role;
  return;
}

const historicalRoles = S.decodeUnknownEffect(S.Struct({ roles: Config.fields.roles }));
const readRoles = Effect.fnUntraced(function* (view: Snapshot) {
  if (!view.file("tenet.toml")) return explicitRoles();
  const text = yield* readText(view, "tenet.toml");
  const data = yield* Effect.try((): unknown => Bun.TOML.parse(text));
  return explicitRoles((yield* historicalRoles(data)).roles);
});

const settings = Effect.fnUntraced(function* (view: Snapshot) {
  const roles = yield* readRoles(view);
  const patterns = [
    "**/generated/**",
    "**/__generated__/**",
    ...(yield* readGeneratedPatterns(view)),
  ];
  return { roles, patterns };
});
type Settings = Effect.Success<ReturnType<typeof settings>>;

type Content = { valid: boolean; lines: number; generated: boolean; rustTest?: boolean };

function lineCount(text: string) {
  let count = 0;
  for (let start = 0; start < text.length;) {
    count++;
    const end = text.indexOf("\n", start);
    if (end < 0) break;
    start = end + 1;
  }
  return count;
}

function classify(path: string, facts: Content, { roles, patterns }: Settings, gaps: Set<string>) {
  const assigned = roles(path);
  if (assigned.length > 1) gaps.add("Ambiguous role for " + path);
  const role = roleAssignment(path, facts, patterns, assigned[0]).role;
  const group = category(path, role);
  if (!facts.valid) {
    if (group) gaps.add("Binary or unreadable source " + path);
    return;
  }
  return { group: group ?? null, lines: facts.lines };
}

function contentCache() {
  const content = new Map<Digest, Content>();
  const decoder = new TextDecoder();

  function cached(path: string, hash: Digest) {
    const known = content.get(hash);
    if (path.endsWith(".rs") && known?.rustTest === undefined) return;
    return known;
  }

  function inspect(path: string, hash: Digest, bytes: Uint8Array) {
    const text = decoder.decode(bytes);
    const facts: Content = content.get(hash) ?? {
      valid: !text.includes("\0") && isUtf8(bytes),
      lines: lineCount(text),
      generated: generatedHeader(text),
    };
    if (path.endsWith(".rs")) facts.rustTest = rustTestOnly(text);
    content.set(hash, facts);
    return facts;
  }

  return { cached, inspect };
}

export function classifier() {
  const gaps = new Set<string>();
  const digests = new Map<string, Digest>();
  const { cached, inspect } = contentCache();

  function historicalFile(path: string, oid: string, bytes: Uint8Array, policy: Settings) {
    const hash = digests.getOrInsertComputed(oid, () => hashBytes(bytes));
    const facts = cached(path, hash) ?? inspect(path, hash, bytes);
    return classify(path, facts, policy, gaps);
  }

  const endpoint = Effect.fnUntraced(function* (view: Snapshot) {
    const files = new Map<string, File>();
    const policy = yield* settings(view).pipe(
      Effect.catch(() => {
        gaps.add("Historical role settings could not be classified");
        return Effect.succeed({
          roles: explicitRoles(),
          patterns: ["**/generated/**", "**/__generated__/**"],
        });
      }),
    );
    for (const path of view.glob("**/*")) {
      const entry = view.file(path);
      if (!entry || entry.mode === "symlink" || !category(path, "production")) continue;
      const known = cached(path, entry.hash);
      const facts = known ?? inspect(path, entry.hash, yield* view.bytes(entry.hash));
      const file = classify(path, facts, policy, gaps);
      if (file) files.set(path, file);
    }
    return { files, policy, affectsAlias: aliasChanges(view) };
  });
  return { endpoint, historicalFile, gaps };
}

export type Classifier = ReturnType<typeof classifier>;
export type State = Effect.Success<ReturnType<Classifier["endpoint"]>>;
