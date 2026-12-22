import { Schema } from "effect";
import { Digest, fingerprint, hashBytes } from "../../snapshot/index.ts";
import { directiveComments, stripSpans } from "../syntax/ast-scan.ts";
import { analyzeModule, localFlow } from "./module-bindings.ts";
import type * as Oxc from "oxc-parser";

const names = Schema.Array(Schema.String);
const imported = { specifier: Schema.String, imported: Schema.String };
const binding = Schema.Struct({ name: Schema.String, syntax: Digest, refs: names });
const exposed = Schema.Struct({
  exported: Schema.String,
  local: Schema.NullOr(Schema.String),
  specifier: Schema.NullOr(Schema.String),
  imported: Schema.NullOr(Schema.String),
});
export const ModuleSummary = Schema.NullOr(
  Schema.Struct({
    directives: Digest,
    program: Digest,
    topLevel: Schema.NullOr(Digest),
    bindings: Schema.Array(binding),
    declarations: Schema.Array(Schema.Tuple([Schema.String, Digest])),
    imports: Schema.Array(
      Schema.Struct({ ...imported, local: Schema.String, namespace: Schema.Boolean }),
    ),
    typeImports: Schema.Array(Schema.Struct(imported)),
    wildcards: names,
    exports: Schema.Array(exposed),
    dependents: Schema.Array(Schema.Tuple([Schema.String, names])),
    effects: names,
  }),
);

const encoder = new TextEncoder();

// Reuse declaration digests in the program comparison. The outer nodes still
// encode statement order, export wrappers and syntax without a local binding.
function syntaxDigests() {
  const parts = new Map<object, Digest>();
  function syntax(node: Oxc.Node) {
    const digest = hashBytes(encoder.encode(stripSpans(node)));
    parts.set(node, digest);
    return digest;
  }
  function program(root: Oxc.Program) {
    const text = JSON.stringify(root, (key, value: unknown) => {
      if (key === "start" || key === "end") return;
      if (value && typeof value === "object") return parts.get(value) ?? value;
      return typeof value === "bigint" ? value.toString() + "n" : value;
    });
    return hashBytes(encoder.encode(text));
  }
  return { syntax, program };
}

export function summarize(
  path: string,
  parsed: ReturnType<typeof Oxc.parseSync> | null,
): typeof ModuleSummary.Type {
  if (!parsed || parsed.errors.length) return null;
  const { program, comments } = parsed;
  const directives = [
    program.sourceType,
    program.hashbang?.value ?? null,
    directiveComments(path, comments),
  ];
  const digests = syntaxDigests();
  const model = analyzeModule(path, program, digests.syntax);
  const { dependents, effects } = localFlow(model);
  const { statements, wildcardReexports } = model;
  const topLevel = model.opaque
    ? null
    : fingerprint([wildcardReexports.map((w) => w.ast), statements.map((s) => s.ast)]);
  return {
    directives: fingerprint(directives),
    program: digests.program(program),
    topLevel,
    bindings: [...model.bindings].map(([name, b]) => ({
      name,
      syntax: fingerprint(b.asts),
      refs: [...b.refs],
    })),
    declarations: [...model.exports].map(([name, entries]) => [
      name,
      fingerprint(entries.map((e) => e.ast)),
    ]),
    imports: model.imports,
    typeImports: model.typeImports,
    wildcards: wildcardReexports.map((w) => w.specifier),
    exports: [...model.exports.values()].flat().map(({ exported, local, specifier, imported }) => ({
      exported,
      local,
      specifier,
      imported,
    })),
    dependents: [...dependents],
    effects: [...effects],
  };
}

export function restoreModule(data: typeof ModuleSummary.Type) {
  if (!data) return null;
  const { bindings, declarations, dependents, effects, ...facts } = data;
  return {
    ...facts,
    bindings: new Map(bindings.map((b, order) => [b.name, { ...b, order }])),
    declarations: new Map(declarations),
    dependents: new Map(dependents),
    effects: new Set(effects),
  };
}

export type ModuleFacts = NonNullable<ReturnType<typeof restoreModule>>;
