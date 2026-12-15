import { Effect } from "effect";
import { reviewError } from "./errors.ts";
import type { Operation } from "./protocol.ts";
import type { Investigation, Side } from "./boundary.ts";

type GraphRequest = { side: Side; operation: typeof Operation.Type; input: string };

function dispatch({ side, operation, input }: GraphRequest, investigation: Investigation) {
  const { graph, get } = investigation.reader(side);
  switch (operation) {
    case "facts":
      return get(graph.facts, input);
    case "imports":
      return get(graph.imports, input);
    case "reverse":
      return get(graph.reverse, input);
    case "references":
      return get(graph.references, input);
    case "implementations":
      return get(graph.implementations, input);
    case "owner":
      return get(graph.owner, input);
    case "components":
      return get(graph.components, input);
    case "runtimeComponents":
      return get(graph.runtimeComponents, input);
  }
}

export const graph = Effect.fnUntraced(function* (
  request: GraphRequest,
  investigation: Investigation,
) {
  const result = yield* dispatch(request, investigation);
  for (const gap of result.gaps) investigation.gaps.add(gap);
  return result;
}, Effect.mapError(reviewError));
