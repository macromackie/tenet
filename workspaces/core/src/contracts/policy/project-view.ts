import type { Snapshot, Revision } from "../../snapshot/index.ts";
import type { Graph, ParseCache } from "../../graph/index.ts";
import type { Policy } from "./policy-schema.ts";

export type MeasurementView = { readonly snapshot: Snapshot; readonly graph: Graph };
type Analysis = ReturnType<NonNullable<ParseCache["summaries"]>["bind"]>;
export type View = MeasurementView & {
  readonly analysis?: Analysis;
  readonly policy: Policy;
  readonly base?: View | null;
  readonly revision?: Revision;
  readonly comparisonGaps?: readonly string[];
};
export type Project = {
  readonly analysis?: Analysis;
  readonly revision: Revision;
  readonly base: View;
  readonly head: View;
  readonly seed: MeasurementView | null;
  readonly comparisonGaps: readonly string[];
};
