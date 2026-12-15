import { isDeepStrictEqual } from "node:util";
import { Effect } from "effect";
import type { Wording } from "./wording.ts";
import type { Submission } from "./submit.ts";
import type { IndependentAssessment } from "./challenge.ts";
import type * as C from "../contracts/index.ts";
import * as E from "../evidence/index.ts";
import { invalid, reviewError } from "./errors.ts";

export type Side = E.SemanticCitation["side"];
type Reader = C.Analysis["read"];
type Registered = Parameters<C.View["runtime"]["register"]>[0];
type Json = C.Observation["support"];
type Query = Omit<Registered, "evaluate"> & {
  evaluate(read: Reader, input: Json): Effect.Effect<Json, unknown>;
};
type RecordedRead = {
  side: Side;
  kind: string;
  input: C.Observation["support"];
  resultDigest: C.Obligation["id"];
};

function kind(query: Pick<Query, "name">) {
  return query.name.replace(/^snapshot\./u, "");
}

function changes(project: C.Project) {
  return {
    name: "review.changes",
    version: 1,
    kind: "input",
    input: project.head.snapshot.list.input,
    output: (raw: unknown) => Effect.succeed(typeof raw === "string" ? raw : null),
    evaluate(...[, path]: [Reader, string]) {
      return Effect.succeed(E.semanticDigest(selectedChanges(project, path)));
    },
  } satisfies Query;
}

function selectedChanges(project: C.Project, path: string) {
  if (path === ".") return project.changes;
  return project.changes.filter((c) => c.path === path || (c.kind === "rename" && c.from === path));
}

function adapter(side: Side, view: C.View, query: Query): Query {
  return {
    ...query,
    name: "review." + side + "." + kind(query),
    kind: "input",
    evaluate(...[, input]) {
      return Effect.map(view.runtime.run(query, input), (trace) => trace.value);
    },
  };
}

const registered = Effect.fnUntraced(function* (project: C.Project, owner: Side, side: Side) {
  const view = project[side];
  const { file, exists, list, glob } = view.snapshot;
  const queries = new Map<string, Query>();
  for (const query of [file, exists, list, glob, ...Object.values(view.graph), changes(project)]) {
    const bound = side === owner ? query : adapter(side, view, query);
    yield* project[owner].runtime.register(bound);
    queries.set(kind(query), bound);
  }
  return queries;
});

export class Investigation {
  readonly wording: Wording[] = [];
  readonly reads: RecordedRead[] = [];
  readonly gaps = new Set<string>();
  readonly side: Side;
  readonly view: C.View;
  private readonly searched = new Set<Side>();
  private review?: Submission;
  private challenge?: IndependentAssessment;

  constructor(
    readonly project: C.Project,
    readonly item: C.Obligation,
  ) {
    this.side = item.cell.endsWith("/base") ? "base" : "head";
    this.view = project[this.side];
  }

  register() {
    return Effect.all({
      base: registered(this.project, this.side, "base"),
      head: registered(this.project, this.side, "head"),
    });
  }

  reader(side: Side) {
    const { runtime, graph, snapshot } = this.project[side];
    const get: Reader["get"] = (query, input) =>
      Effect.map(runtime.run(query, input), ({ value, root }) => {
        this.reads.push({
          side,
          kind: kind(query),
          input: root.key.input,
          resultDigest: root.hash,
        });
        return value;
      });
    return { get, graph, snapshot };
  }

  changes(path: string) {
    const query = changes(this.project);
    return Effect.map(this.reader(this.side).get(query, path), () =>
      selectedChanges(this.project, path),
    );
  }

  trackSearch(side: Side) {
    if (this.searched.has(side)) return Effect.void;
    const { get, snapshot } = this.reader(side);
    return Effect.map(trackSnapshot(get, snapshot), () => {
      this.searched.add(side);
    });
  }

  submit(review: Submission) {
    return Effect.suspend(() => {
      if (this.review && !isDeepStrictEqual(this.review, review))
        return Effect.fail(invalid("Conflicting duplicate submission"));
      this.review = structuredClone(review);
      return Effect.void;
    });
  }

  respond(challenge: IndependentAssessment) {
    return Effect.suspend(() => {
      if (this.review?.outcome !== "proposed")
        return Effect.fail(invalid("No outstanding proposal"));
      if (this.challenge && !isDeepStrictEqual(this.challenge, challenge))
        return Effect.fail(invalid("Conflicting challenge"));
      this.challenge = structuredClone(challenge);
      return Effect.void;
    });
  }

  assessments() {
    return structuredClone({ review: this.review, challenge: this.challenge });
  }

  replay(read: Reader, queries: Effect.Success<ReturnType<Investigation["register"]>>) {
    return Effect.gen({ self: this }, function* () {
      for (const request of this.reads) {
        const query = queries[request.side].get(request.kind);
        if (!query) return yield* invalid("Unknown dependency");
        const value = yield* read.get(query, request.input);
        if (E.semanticDigest(value) !== request.resultDigest)
          return yield* invalid("Frozen read changed");
      }
      if (this.wording.length || this.searched.has(this.side)) return;
      if (this.item.target === ".") return yield* trackSnapshot(read.get, this.view.snapshot);
      yield* boundary(read, this.view, this.item.target);
    }).pipe(Effect.mapError(reviewError));
  }
}
const trackSnapshot = Effect.fnUntraced(function* (
  get: Reader["get"],
  snapshot: C.View["snapshot"],
) {
  for (const file of yield* get(snapshot.glob, "**/*")) yield* get(snapshot.file, file);
});

const neighbors = Effect.fnUntraced(function* (
  read: Reader,
  view: C.View,
  paths: Set<string>,
  path: string,
) {
  const { graph, snapshot } = view;
  yield* read.get(snapshot.file, path);
  const owner = yield* read.get(graph.owner, path);
  if (owner.value) yield* read.get(snapshot.list, owner.value.root);
  const facts = yield* read.get(graph.facts, path);
  if (!facts.value || facts.value.effects.includes("fs")) return false;
  const imports = yield* read.get(graph.imports, path);
  const reverse = yield* read.get(graph.reverse, path);
  if ([owner, facts, imports, reverse].some((result) => result.gaps.length)) return false;
  for (const edge of imports.value) if (edge.to) paths.add(edge.to);
  for (const caller of reverse.value) paths.add(caller);
  for (const symbol of facts.value.symbols) {
    if (!(yield* related(read, graph, paths, symbol.id))) return false;
  }
  return true;
});

const related = Effect.fnUntraced(function* (
  read: Reader,
  graph: C.View["graph"],
  paths: Set<string>,
  id: string,
) {
  const refs = yield* read.get(graph.references, id);
  const impl = yield* read.get(graph.implementations, id);
  if (refs.gaps.length || impl.gaps.length) return false;
  for (const hit of [...refs.value, ...impl.value]) paths.add(hit.path);
  return true;
});

const boundary = Effect.fnUntraced(function* (read: Reader, view: C.View, target: string) {
  const { snapshot, graph } = view;
  const configs = "**/{tsconfig*.json,package.json,pyproject.toml,Cargo.toml}";
  for (const path of yield* read.get(snapshot.glob, configs)) yield* read.get(snapshot.file, path);
  const packages = yield* read.get(graph.packages, ".");
  const paths = new Set([target]);
  for (const path of paths) {
    if (!packages.gaps.length && (yield* neighbors(read, view, paths, path))) continue;
    return yield* trackSnapshot(read.get, snapshot);
  }
});
