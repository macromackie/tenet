/** Schemas and types for lines of the `.tenet/verdicts.jsonl` verdict cache. */
import { Schema } from 'effect';
import { DecidedBy, FindingReport, Reason, State } from '../../report/index.mts';

/** Absent reasons are serialized as `null` in `verdicts.jsonl`. */
// ast-grep-ignore: absent-schema-fields-typescript -- `verdicts.jsonl` writes `reason` as `null` when absent.
const NullableReason = Schema.NullOr(Reason);
const Findings = Schema.Array(FindingReport);

/** Effect schema for one decoded line of `verdicts.jsonl`. */
export const VerdictLine = Schema.Struct({
  by: DecidedBy,
  clause: Schema.String,
  contract: Schema.String,
  findings: Findings,
  key: Schema.String,
  reason: NullableReason,
  state: State,
});

/** One line of `verdicts.jsonl`: a decided clause verdict and the key it is reused under. */
export type VerdictLine = typeof VerdictLine.Type;

/** The verdict cache as read from disk, indexed by verdict key. Later lines win. */
export type Verdicts = Readonly<{ lines: ReadonlyMap<string, VerdictLine> }>;
