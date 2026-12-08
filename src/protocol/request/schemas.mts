/** Schemas of the one request line the CLI writes, with the payload of each job. */
import { Schema } from 'effect';
import { allowOmitted, Finding, NullableText, OptionalText, Texts } from '../clause/index.mts';
import { Contract } from '../contract/index.mts';

const Exempt = Schema.Struct({ path: Schema.String, reason: Schema.String });
const Exempts = Schema.Array(Exempt);
const Reshape = Schema.Literals(['adapters', 'free', 'off']);
const Surface = Schema.Union([Schema.Literal('all'), Texts]);

const Fixed = Schema.Struct({
  reshape: allowOmitted(Reshape),
  suite: OptionalText,
  surface: allowOmitted(Surface),
});

const Models = Schema.Struct({ examiner: Schema.String, keeper: Schema.String, lead: Schema.String });

/** The settings of one job. */
export const Settings = Schema.Struct({
  budget_usd: Schema.Finite,
  exempt: allowOmitted(Exempts),
  fixed: allowOmitted(Fixed),
  models: Models,
  private: Schema.Boolean,
  time_limit_seconds: allowOmitted(Schema.Finite),
});

/** The settings of one job. */
export type Settings = typeof Settings.Type;

/** Clause ids to work on, by contract name. */
export const ClauseSelection = Schema.Record(Schema.String, Texts);

/** Clause ids to work on, by contract name. */
export type ClauseSelection = typeof ClauseSelection.Type;

const PathsPayload = Schema.Struct({ files: Texts, paths: Texts });
const Asker = Schema.Literals(['agent', 'person']);
const Target = Schema.Struct({ clause: Schema.String, contract: Schema.String, findings: Schema.Array(Finding) });

/** The payload of each job, by job name. */
const PayloadFields = {
  ask: Schema.Struct({ contract: Schema.String, from: Asker, question: NullableText }),
  check: Schema.Struct({ base: NullableText, changed: Texts, clauses: ClauseSelection }),
  examine: Schema.Struct({ clauses: ClauseSelection, sharpen: Schema.Boolean }),
  fix: Schema.Struct({ targets: Schema.Array(Target) }),
  improve: PathsPayload,
  require: Schema.Struct({ by: Schema.String, on: Schema.String, path: NullableText, sentence: Schema.String }),
  scan: PathsPayload,
} as const;

/** The payload of each job. */
export type Payloads = { readonly [Name in keyof typeof PayloadFields]: (typeof PayloadFields)[Name]['Type'] };

/** The name of a job. */
export type Job = keyof Payloads;

const CommonFields = {
  contracts: Schema.Array(Contract),
  protocol: Schema.Literal(1),
  root: Schema.String,
  settings: Settings,
  state_dir: Schema.String,
} as const;

/** Input of `buildJobRequest`. */
type BuildJobRequestInput<Name extends Job> = { readonly job: Name };

/** Builds the request schema of one job. */
function buildJobRequest<Name extends Job>({ job }: BuildJobRequestInput<Name>) {
  const JobName = Schema.Literal(job);

  return Schema.Struct({ ...CommonFields, job: JobName, payload: PayloadFields[job] });
}

/** The one request line the CLI writes, for any job. */
export const AnyRequest = Schema.Union([
  buildJobRequest({ job: 'ask' }),
  buildJobRequest({ job: 'check' }),
  buildJobRequest({ job: 'examine' }),
  buildJobRequest({ job: 'fix' }),
  buildJobRequest({ job: 'improve' }),
  buildJobRequest({ job: 'require' }),
  buildJobRequest({ job: 'scan' }),
]);

/** The one request line the CLI writes, for any job. */
export type AnyRequest = typeof AnyRequest.Type;

/** The request of one job. `Request` alone is the request of any job. */
export type Request<Name extends Job = Job> = Extract<AnyRequest, { readonly job: Name }>;
