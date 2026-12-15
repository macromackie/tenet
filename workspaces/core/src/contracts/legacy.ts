import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { QueryRuntime, Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { contractsError, invalid, type ContractValidationError } from "./errors.ts";
import { parseYaml } from "./frontmatter.ts";
import type { View } from "./index.ts";
import { document, markdown, scopeRoot } from "./markdown.ts";
import type { Topology } from "./policy.ts";
import { reader, source } from "./source.ts";
import { topology } from "./topology.ts";
import { decode, Relative, Text } from "./validate.ts";

const covered = new Set([
  "test-curation",
  "typescript-compiler-strictness",
  "module-structure-and-control-flow",
  "typescript-package-boundaries",
  "typescript-module-boundaries",
  "ownership-and-boundaries",
  "function-size",
  "typescript-entry-points",
]);
const obsolete = new Set([
  "contract-maintenance",
  "context-note-curation",
  "context-agent-instruction-files",
]);

const Metadata = Schema.Struct({
  name: Schema.optionalKey(Text),
  paths: Schema.optionalKey(Schema.Union([Text, Schema.Array(Text)])),
  id: Schema.optionalKey(Schema.Unknown),
  kind: Schema.optionalKey(Schema.Unknown),
  owner: Schema.optionalKey(Schema.Unknown),
  governs: Schema.optionalKey(Schema.Unknown),
});

export type LegacyContract = {
  path: string;
  scopeRoot: string;
  legacyName: string;
  paths: readonly string[];
  hasLocalAdaptations: boolean;
  hasChecks: boolean;
  disposition: "pack-covered" | "local-product" | "obsolete";
  proposedId: string;
  proposedKind: "boundary" | "package";
  proposedGoverns: readonly string[];
  topology?: Topology;
};

type Issue = { path: string; message: string };
export type LegacyInventory = {
  contracts: readonly LegacyContract[];
  locks: readonly string[];
  issues: readonly Issue[];
};

export function visible(path: string) {
  return !/(?:^|\/)(?:node_modules|\.git|\.local|\.tenet)\//u.test(path);
}

export const legacyMetadata = Effect.fnUntraced(function* (text: string) {
  const { header, body } = yield* document(text);
  const data = yield* parseYaml(header);
  const metadata = yield* Schema.decodeUnknownEffect(Metadata, { onExcessProperty: "ignore" })(
    data,
  ).pipe(Effect.mapError((cause) => invalid(cause.message, cause)));
  if ("id" in metadata && "kind" in metadata && "owner" in metadata && "governs" in metadata)
    return null;
  if (!metadata.name && !metadata.paths) return yield* invalid("Unrecognized contract frontmatter");
  const paths = typeof metadata.paths === "string" ? [metadata.paths] : (metadata.paths ?? []);
  return { name: metadata.name, paths, body };
});

function slug(name: string) {
  return name
    .toLowerCase()
    .replace(/^\d+-/u, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
}

function disposition(name: string): LegacyContract["disposition"] {
  if (obsolete.has(name)) return "obsolete";
  if (covered.has(name.replace(/^code-/u, ""))) return "pack-covered";
  return "local-product";
}

function checks(files: readonly string[]) {
  const directories = new Set<string>();
  for (const path of files) {
    const match = /^(.*)\/(?:checks\/.*|checks?(?:[-_.][^/]+)?|[^/]+\.check\.[^/]+)$/u.exec(path);
    if (match?.[1]) directories.add(match[1]);
  }
  return directories;
}

function adaptations(text: string) {
  for (const { line, code } of markdown(text)) {
    if (!code && /^ {0,3}##\s+Local adaptations\s*$/iu.test(line)) return true;
  }
  return false;
}

const proposal = Effect.fnUntraced(function* (
  path: string,
  metadata: { name: string | undefined; paths: readonly string[]; body: string },
  hasChecks: boolean,
): Effect.fn.Return<LegacyContract, ContractValidationError> {
  const root = scopeRoot(path);
  const directory = posix.basename(posix.dirname(path));
  const legacyName = metadata.name ?? directory;
  const name = slug(legacyName) || slug(directory) || "contract";
  const proposedId = root ? root.split("/").map(slug).join(".") + "." + name : name;
  const patterns = metadata.paths.length ? metadata.paths : ["**/*"];
  const proposedGoverns = yield* decode(Schema.Array(Relative), patterns);
  return {
    path,
    scopeRoot: root || ".",
    legacyName,
    paths: metadata.paths,
    hasLocalAdaptations: adaptations(metadata.body),
    hasChecks,
    disposition: disposition(name),
    proposedId,
    proposedKind: /boundar(?:y|ies)|package-layers/u.test(name) ? "boundary" : "package",
    proposedGoverns,
  };
});

type Inspection = Pick<View, "snapshot"> & Partial<Pick<View, "graph">>;

const inspectFile = Effect.fnUntraced(function* (
  view: Inspection,
  read: Reader,
  path: string,
  hasChecks: boolean,
  issues: Issue[],
) {
  const metadata = yield* legacyMetadata(yield* source(view.snapshot, read, path));
  if (!metadata) return null;
  const contract = yield* proposal(path, metadata, hasChecks);
  const doc = {
    root: scopeRoot(path),
    governs: contract.proposedGoverns,
    clauses: [{ text: metadata.body }],
  };
  const declaration = yield* topology([doc], read, view.graph).pipe(
    Effect.catchTag(["ContractProjectionError", "ContractValidationError"], (error) => {
      issues.push({ path, message: error.message });
      return Effect.succeed(null);
    }),
  );
  if (declaration) contract.topology = declaration;
  return contract;
});

export const inspectLegacy = Effect.fn("tenet.contracts.inspectLegacy")(function* (
  input: Snapshot | Inspection,
  access: Reader | QueryRuntime,
) {
  const view = "snapshot" in input ? input : { snapshot: input };
  const read = reader(access);
  const files = (yield* read.get(view.snapshot.glob, "**/*")).filter(visible);
  const locks = files.filter((path) => posix.basename(path) === ".tenet.lock");
  const directories = checks(files);
  const contracts: LegacyContract[] = [];
  const issues: Issue[] = [];
  for (const path of files) {
    if (!/(?:^|\/)\.contracts\/(?:.*\/)?CONTRACT\.md$/u.test(path)) continue;
    const contract = yield* inspectFile(
      view,
      read,
      path,
      directories.has(posix.dirname(path)),
      issues,
    ).pipe(
      Effect.catchTag(["ContractValidationError", "ContractParseError"], (error) => {
        issues.push({ path, message: error.message });
        return Effect.succeed(null);
      }),
    );
    if (contract) contracts.push(contract);
  }
  return { contracts, locks, issues } satisfies LegacyInventory;
}, Effect.mapError(contractsError));
