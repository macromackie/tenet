import { posix } from "node:path";
import { Effect } from "effect";
import type { Graph } from "../../graph/index.ts";
import { fingerprint, type Snapshot } from "../../snapshot/index.ts";
import { indexPolicy } from "./requirements.ts";
import { type CeilingRatchet, type DecisionRecord, parseDecisionDocument } from "./decisions.ts";
import { validateApproval } from "./decision-validation.ts";
import { effectivePacks, explicitRoles, inspectConfig, type PackId } from "./tenet-config.ts";
import { parseContract } from "./markdown.ts";
import { resolve } from "./projection.ts";
import { source } from "./read-source.ts";
import { legacyMetadata, visible } from "./legacy-policy.ts";
import { topology } from "./topology.ts";
import { compare, decode } from "./policy-values.ts";
import { type Contract, Policy, type Standard, Standards } from "./policy-schema.ts";
import { ContractConfigError, ContractDecisionError, contractsError, invalid } from "./errors.ts";
import { bindChecks } from "./check-binding.ts";
import { governed, topologyScope } from "./scope.ts";

export const validateExample = Effect.fn("tenet.contracts.validateExample")(function* (
  contract: Contract,
  snapshot: Snapshot,
  owner: Graph["owner"],
) {
  if (!contract.example) return;
  const path = posix.join(contract.root, contract.example);
  const entry = snapshot.file(path);
  if (!entry || entry.mode === "symlink" || !governed(contract)(path))
    return yield* invalid(`Invalid example ${path} for ${contract.id}`);
  const expected = yield* owner(contract.path);
  const actual = yield* owner(path);
  if (expected.gaps.length || actual.gaps.length || expected.value?.root !== actual.value?.root)
    return yield* invalid(`Invalid example package for ${path} in ${contract.id}`);
});

const readDecisions = Effect.fn("tenet.contracts.decisions")(function* (snapshot: Snapshot) {
  const paths = snapshot.glob("**/.contracts/decisions.yaml");
  const seen = new Set<string>();
  const result: DecisionRecord[] = [];
  let ceiling_ratchet: CeilingRatchet | undefined;
  for (const path of paths) {
    const text = yield* source(snapshot, path);
    const document = yield* parseDecisionDocument(path, text);
    if (document.ratchet) {
      ceiling_ratchet = document.ratchet;
      seen.add(ceiling_ratchet.id);
    }
    for (const entry of document.decisions) {
      if (seen.has(entry.id))
        return yield* new ContractDecisionError({
          path,
          message: "Duplicate decision id " + entry.id,
        });
      seen.add(entry.id);
      result.push(entry);
    }
  }
  const decisions = result.sort((a, b) => compare(a.id, b.id));
  return ceiling_ratchet ? { decisions, ceiling_ratchet } : { decisions };
});

const configuration = Effect.fnUntraced(function* (snapshot: Snapshot, allowLegacy: boolean) {
  const exists = snapshot.file("tenet.toml");
  const inspection = yield* inspectConfig(exists ? yield* source(snapshot, "tenet.toml") : null);
  if (inspection.kind === "legacy") {
    if (!allowLegacy)
      return yield* new ContractConfigError({
        path: "tenet.toml",
        message: "Legacy tenet.toml requires migration: " + inspection.sections.join(", "),
      });
    return { config: null, legacy_config: inspection.sections };
  }
  const config = inspection.kind === "current" ? inspection.config : null;
  if (config?.roles) {
    const roles = explicitRoles(config.roles);
    for (const { path } of snapshot.manifest.members) {
      if (roles(path).length > 1)
        return yield* new ContractConfigError({
          path: "tenet.toml",
          message: "Conflicting explicit roles for " + path,
        });
    }
  }
  return { config };
});

const resolveEntries = Effect.fnUntraced(function* (
  contract: Contract,
  snapshot: Snapshot,
  declarations: Map<string, string>,
) {
  if (!contract.entries) return contract;
  const resolved: Record<string, string[]> = {};
  for (const [kind, names] of Object.entries(contract.entries)) {
    const paths = names.map((name) => posix.join(contract.root, name));
    for (const path of paths) {
      const previous = declarations.get(path);
      if (previous && previous !== kind)
        return yield* invalid(`Contradictory entries for ${path} in ${contract.path}`);
      const entry = snapshot.file(path);
      const valid =
        kind === "capabilities"
          ? snapshot.list(path).length > 0
          : entry && entry.mode !== "symlink";
      if (!valid) return yield* invalid(`Invalid ${kind} entry ${path} in ${contract.path}`);
      declarations.set(path, kind);
    }
    resolved[kind] = paths;
  }
  return { ...contract, entries: resolved };
});

const topologyHash = Effect.fnUntraced(function* (snapshot: Snapshot, file: string) {
  const entry = snapshot.manifest.members.find(
    (m) => m.path === file && m.lane === "ordinary",
  )?.entry;
  if (!entry || entry.mode === "symlink")
    return yield* invalid("Missing canonical topology " + file);
  return entry.hash;
});
type Discovery = {
  snapshot: Snapshot;
  graph: Graph;
  mode: Mode;
  documents: Map<string, Contract>;
};
// Only the parse is independent of the tree. Resolve entries and checks on both sides.
const parsedContract = Effect.fnUntraced(function* (
  { snapshot, mode, documents }: Discovery,
  path: string,
) {
  const entry = snapshot.file(path);
  const prior = documents.get(path);
  if (entry && entry.mode !== "symlink" && prior?.sourceHash === entry.hash) return prior;
  const text = yield* source(snapshot, path);
  if (mode === "preview" && (yield* legacyMetadata(text).pipe(Effect.orElseSucceed(() => null))))
    return;
  const parsed = yield* parseContract(path, text);
  documents.set(path, parsed);
  return parsed;
});

const documents = Effect.fnUntraced(function* (input: Discovery) {
  const { snapshot, graph, mode } = input;
  const allowLegacy = mode === "preview";
  const paths = snapshot.glob("**/.contracts/**/CONTRACT.md");
  const parsed: Contract[] = [];
  const entries = new Map<string, string>();
  for (const path of paths) {
    if (allowLegacy && !visible(path)) continue;
    const doc = yield* parsedContract(input, path);
    if (!doc) continue;
    const contract = yield* resolveEntries(doc, snapshot, entries);
    const bound = yield* bindChecks(contract, snapshot, graph);
    if (contract.topology) {
      const file = posix.join(contract.root, contract.topology);
      const topologyDigest = yield* topologyHash(snapshot, file);
      parsed.push({ ...bound, topologyDigest });
    } else parsed.push(bound);
  }
  const contracts = yield* resolve(parsed.sort((a, b) => compare(a.id, b.id)));
  if (mode === "browse") return contracts;
  for (const contract of contracts)
    yield* validateExample(contract, snapshot, graph.owner).pipe(
      Effect.mapError((error) => Object.assign(error, { path: contract.path })),
    );
  return contracts;
});

const adopted = Effect.fnUntraced(function* (
  use: readonly PackId[],
  standards: readonly Standard[],
) {
  const available = yield* decode(Standards, standards);
  const catalog = new Map(available.map((s) => [s.id, s]));
  const packs: Standard[] = [];
  for (const id of effectivePacks(use).sort(compare)) {
    const pack = catalog.get(id);
    if (!pack) return yield* invalid("Adopted standard unavailable: " + id);
    packs.push(pack);
  }
  return packs;
});

const policyDigest = (body: Omit<Policy, "digest">) => fingerprint(["policy/2", body]);

type Mode = "check" | "preview" | "browse";
export const discover = Effect.fn("tenet.contracts.discover")(function* (
  input: Discovery & { standards: readonly Standard[] },
) {
  const { snapshot, graph, mode, standards } = input;
  const preview = mode === "preview";
  const settings = yield* configuration(snapshot, preview);
  const contracts = yield* documents(input);
  const packs = yield* adopted(settings.config?.pack.use ?? [], standards);
  const layout = yield* topology(contracts.map(topologyScope), graph);
  const records = yield* readDecisions(snapshot);
  const body = { ...settings, contracts, packs, topology: layout, ...records };
  const result = yield* decode(Policy, { ...body, digest: policyDigest(body) });
  const record = result.ceiling_ratchet;
  if (!preview && record) yield* validateApproval(yield* indexPolicy(result), record);
  return result;
}, Effect.mapError(contractsError));
