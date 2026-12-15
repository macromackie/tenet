import { posix } from "node:path";
import { Effect, Schema, Struct } from "effect";
import type { QueryRuntime, Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { contractsError, invalid, type ContractValidationError } from "./errors.ts";
import { Kind, parseYaml } from "./frontmatter.ts";
import type { View } from "./index.ts";
import { document, markdown, scopeRoot } from "./markdown.ts";
import type { Topology } from "./policy.ts";
import { reader, source } from "./source.ts";
import { topology } from "./topology.ts";
import { Governs, topologyScope } from "./scope.ts";
import { decode, Text } from "./validate.ts";

const Metadata = Schema.Struct({
  name: Schema.optionalKey(Text),
  description: Schema.optionalKey(Text),
  paths: Schema.optionalKey(Schema.Unknown),
  id: Schema.optionalKey(Text),
  kind: Schema.optionalKey(Schema.Unknown),
  owner: Schema.optionalKey(Text),
  governs: Schema.optionalKey(Schema.Unknown),
  checks: Schema.optionalKey(Schema.Unknown),
  check: Schema.optionalKey(Schema.Unknown),
});

const proposalFields = {
  path: Text,
  scopeRoot: Text,
  legacyName: Text,
  owner: Schema.optionalKey(Text),
  description: Schema.optionalKey(Text),
  hasLocalAdaptations: Schema.Boolean,
  hasChecks: Schema.Boolean,
  proposedId: Text,
  proposedKind: Kind,
  proposedGoverns: Schema.Array(Text),
};
const LegacyProposal = Schema.Struct({
  ...proposalFields,
  candidate_overlaps: Schema.Array(Schema.Struct({ clause: Text, basis: Text })),
});

// Older status and sync consumers can still read the previous proposal shape.
const PriorProposal = Schema.Struct({
  ...proposalFields,
  disposition: Schema.Literals(["local-product", "obsolete", "pack-covered"]),
  candidate_overlaps: Schema.optionalKey(Schema.Never),
});
export type LegacyContract = typeof LegacyProposal.Type & {
  paths: readonly string[];
  topology?: Topology;
};

const Issue = Schema.Struct({ path: Text, message: Text });
type Issue = typeof Issue.Type;
export type LegacyInventory = {
  contracts: readonly LegacyContract[];
  locks: readonly string[];
  issues: readonly Issue[];
};

export const Migration = Schema.Struct({
  count: Schema.Natural,
  locks: Schema.Array(Text),
  issues: Schema.Array(Issue),
  contracts: Schema.Array(Schema.Union([LegacyProposal, PriorProposal])),
  packCovered: Schema.Literal(0),
  obsolete: Schema.Literal(0),
  localProduct: Schema.Natural,
});
export type Migration = typeof Migration.Type;

export function migrationSummary({
  contracts,
  locks,
  issues,
}: LegacyInventory): Migration | undefined {
  if (!contracts.length && !issues.length && !locks.length) return;
  return {
    count: contracts.length,
    locks,
    issues,
    packCovered: 0,
    obsolete: 0,
    localProduct: contracts.length,
    contracts: contracts.map((contract) => Struct.omit(contract, ["paths", "topology"])),
  };
}

export function visible(path: string) {
  return !/(?:^|\/)(?:node_modules|\.git|\.local|\.tenet)\//u.test(path);
}

export const legacyMetadata = Effect.fnUntraced(function* (text: string) {
  const { header, body } = yield* document(text);
  const data = yield* parseYaml(header);
  const metadata = yield* Schema.decodeUnknownEffect(Metadata, { onExcessProperty: "ignore" })(
    data,
  ).pipe(Effect.mapError((cause) => invalid(cause.message, cause)));
  if (!metadata.name && metadata.paths === undefined && !metadata.description) {
    if (metadata.id) return null;
    return yield* invalid("Unrecognized contract frontmatter");
  }
  const declarations = [...header.matchAll(/^(?:["']?)(governs|paths)["']?\s*:/gmu)].map(
    (m) => m[1],
  );
  const ambiguous = new Set(declarations).size !== declarations.length;
  return { ...metadata, body, ambiguous };
});

function slug(name: string) {
  return name
    .toLowerCase()
    .replace(/^\d+-/u, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
}

function overlaps(body: string) {
  const candidates = new Map<string, string>();
  for (const { line, code } of markdown(body)) {
    if (code) continue;
    for (const match of line.matchAll(
      /\buniversal@1#(?:file-ceiling|function-ceiling|module-dag|canonical-examples|hazard-containment|acyclic-components|no-orphan-helpers|policy-authority)\b/gu,
    ))
      candidates.set(match[0], line.trim());
    if (/\bfunctions?\b.*\b50[- ]lines?\b/iu.test(line))
      candidates.set("universal@1#function-ceiling", line.trim());
    if (/\bfiles?\b.*\b300[- ]lines?\b/iu.test(line))
      candidates.set("universal@1#file-ceiling", line.trim());
  }
  return [...candidates].map(([clause, basis]) => ({ clause, basis }));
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
    if (!code && /^ {0,3}#{2,6}\s+Local adaptations(?:\s+#+)?\s*$/iu.test(line)) return true;
  }
  return false;
}

type LegacyMetadata = NonNullable<Effect.Success<ReturnType<typeof legacyMetadata>>>;

const scope = Effect.fnUntraced(function* ({ governs, paths, ambiguous }: LegacyMetadata) {
  if (ambiguous) return yield* invalid("Ambiguous legacy scope: duplicate scope declaration");
  if (governs === undefined && paths === undefined) return yield* invalid("Missing legacy scope");
  const patterns = (value: unknown) => decode(Governs, typeof value === "string" ? [value] : value);
  const result = yield* patterns(governs === undefined ? paths : governs);
  if (governs !== undefined && paths !== undefined) {
    const other = yield* patterns(paths);
    if (JSON.stringify([...result].sort()) !== JSON.stringify([...other].sort()))
      return yield* invalid("Ambiguous legacy scope: governs and paths disagree");
  }
  return result;
});

function identity(path: string, root: string, metadata: LegacyMetadata) {
  const directory = posix.basename(posix.dirname(path));
  const legacyName = metadata.name ?? metadata.id ?? directory;
  const name = slug(legacyName) || slug(directory) || "contract";
  const proposedId =
    metadata.id ?? (root ? root.split("/").map(slug).join(".") + "." + name : name);
  return { legacyName, proposedId, name };
}

const proposal = Effect.fnUntraced(function* (
  path: string,
  metadata: LegacyMetadata,
  hasChecks: boolean,
  issues: Issue[],
): Effect.fn.Return<LegacyContract, ContractValidationError> {
  const root = scopeRoot(path);
  const { legacyName, proposedId, name } = identity(path, root, metadata);
  const proposedGoverns = yield* scope(metadata).pipe(
    Effect.catch((error) => {
      issues.push({ path, message: error.message });
      return Effect.succeed([]);
    }),
  );
  const fallback = /boundar(?:y|ies)|package-layers/u.test(name) ? "boundary" : "package";
  return {
    path,
    scopeRoot: root || ".",
    legacyName,
    ...(metadata.owner ? { owner: metadata.owner } : {}),
    ...(metadata.description ? { description: metadata.description } : {}),
    paths: proposedGoverns,
    hasLocalAdaptations: adaptations(metadata.body),
    hasChecks: hasChecks || Boolean(metadata.checks || metadata.check),
    candidate_overlaps: overlaps(metadata.body),
    proposedId,
    proposedKind: Schema.is(Kind)(metadata.kind) ? metadata.kind : fallback,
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
  const contract = yield* proposal(path, metadata, hasChecks, issues);
  const doc = {
    root: scopeRoot(path),
    governs: contract.proposedGoverns,
    clauses: [{ text: metadata.body }],
  };
  const declaration = yield* topology([topologyScope(doc)], read, view.graph).pipe(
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
