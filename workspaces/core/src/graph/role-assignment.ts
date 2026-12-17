import { Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { Role, RoleAssignment, Text } from "./decode.ts";
import type {
  Graph,
  ImportEdge,
  Lookup,
  RoleAssignment as Assignment,
  SymbolRef,
} from "./model.ts";
import { contents } from "./inputs.ts";
import { config } from "./packages.ts";
import { lookup } from "./cache.ts";
import { readGeneratedPatterns, roleAssignment } from "./roles.ts";
import { crateIndex, type RustIndex } from "./rust-modules.ts";

const Roles = Schema.Record(Text, Schema.Array(Text));
const Settings = Schema.Struct({ roles: Schema.optionalKey(Roles) });
const Patterns = Schema.Struct({ explicit: Roles, generated: Schema.Array(Text) });

type Settings = typeof Patterns.Type;
const matchers = new WeakMap<Settings, ReturnType<typeof compile>>();

function compile({ explicit }: Settings) {
  return Role.literals.flatMap((role) =>
    (explicit[role] ?? []).map((pattern) => {
      const path = pattern
        .split("/")
        .filter((part) => part && part !== ".")
        .join("/");
      return { role, glob: new Bun.Glob(path) };
    }),
  );
}

function explicit(path: string, settings: Settings) {
  const rules = matchers.getOrInsertComputed(settings, compile);
  return rules.find(({ glob }) => glob.match(path))?.role;
}

export function roleQuery(view: Snapshot, rust: Lookup<RustIndex>, owner: Graph["owner"]) {
  const patterns = lookup("rolePatterns", Patterns, function* () {
    const gaps: string[] = [];
    const generated = [
      "**/generated/**",
      "**/__generated__/**",
      ...(yield* readGeneratedPatterns(view)),
    ];
    const file = "tenet.toml";
    const data = view.file(file) ? yield* config(view, file, gaps, Settings) : null;
    return { value: { generated, explicit: data?.roles ?? {} }, gaps };
  });
  return lookup<Assignment>("role", RoleAssignment, function* (path) {
    const { value: settings, gaps } = yield* patterns(".");
    const matched = roleAssignment(path, "", settings.generated, explicit(path, settings));
    if (matched.source === "explicit" || matched.source === "generated")
      return { value: matched, gaps };
    const text = yield* contents(view, path, []);
    const local = text === null ? matched : roleAssignment(path, text);
    if (local.role !== "production" || !path.endsWith(".rs")) return { value: local, gaps };
    const index = yield* crateIndex(path, owner, rust);
    const entries = index.filter((row) => row.path === path && !row.inline.length);
    if (entries.length && entries.every((row) => row.test))
      return {
        value: { role: "test", source: "attribute", reason: "Descendant of a Rust test module" },
        gaps,
      };
    return { value: local, gaps };
  });
}

export function usage(edge: ImportEdge, assignment: Assignment) {
  const role = assignment.role;
  if (role === "test" || role === "story") return "test";
  if (role === "config" || role === "tooling") return "build";
  if (assignment.source === "explicit" && !edge.path.endsWith(".rs"))
    return edge.erased ? "type" : "runtime";
  return edge.usage;
}

export function assigned(symbol: SymbolRef, assignment: Assignment): SymbolRef {
  const attribute = symbol.role === "test" && assignment.source !== "explicit";
  const role = attribute ? "test" : assignment.role;
  const role_reason = attribute ? (symbol.role_reason ?? assignment.reason) : assignment.reason;
  const shape = symbol.shape === "fn" && role === "test" ? "test_fn" : symbol.shape;
  return { ...symbol, role, role_reason, shape };
}
