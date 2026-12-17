import { Schema } from "effect";
import { Entry, Digest } from "../snapshot/index.ts";

const positive = Schema.Int.check(Schema.isGreaterThan(0));
export const Limits = Schema.Struct({
  ms: positive.check(Schema.isLessThanOrEqualTo(2_147_483_647)),
  bytes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  memory: positive,
  processes: positive,
  scratch: positive,
});
export type Limits = typeof Limits.Type;

const argument = Schema.String.check(Schema.makeFilter((arg) => !arg.includes("\0")));
const argv = Schema.NonEmptyArray(argument).check(
  Schema.makeFilter(([name]) => name.length > 0 || "Missing executable"),
);
const link = Schema.Struct({ path: argument, target: argument });
const files = Schema.Array(Schema.Struct({ path: argument, entry: Entry }));

const channel = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u));
export const Command = Schema.Struct({
  formatter: Schema.optionalKey(
    Schema.Struct({
      selection: Digest,
      pin: Schema.optionalKey(channel),
      fallback: Schema.optionalKey(channel),
    }),
  ),
  projectRoot: Schema.optionalKey(argument),
  readOnlyLinks: Schema.optionalKey(Schema.Array(link)),
  argv,
  cwd: argument,
  files,
  limits: Limits,
});
export type Command = typeof Command.Type;

export const Capture = Schema.Struct({
  bytes: Schema.Uint8Array,
  total: Schema.Natural,
  truncated: Schema.Boolean,
}).check(
  Schema.makeFilter((c) => c.bytes.length <= c.total && c.truncated === c.bytes.length < c.total),
);
export type Capture = typeof Capture.Type;

export const defaults: Limits = Object.freeze({
  ms: 120000,
  bytes: 8 * 1024 ** 2,
  memory: 2 * 1024 ** 3,
  processes: 64,
  scratch: 512 * 1024 ** 2,
});

export const Result = Schema.Struct({
  end: Schema.Literal("exit"),
  code: Schema.Int,
  stdout: Capture,
  stderr: Capture,
});
export type Result = typeof Result.Type;

export const Identity = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u));
export type Identity = typeof Identity.Type;

const Invocation = Schema.Struct({
  argv,
  cwd: argument,
  env: Schema.Record(Schema.String, Schema.String),
});
export type Invocation = typeof Invocation.Type;

export type View = { root: string; cwd: string; scratch: string };

const Phase = Schema.Literals([
  "admission",
  "staging",
  "accounting",
  "launch",
  "execution",
  "embedded",
]);
export type Phase = typeof Phase.Type;
export const Timeout = Schema.Struct({
  phase: Phase,
  reason: Schema.Union([Phase, Schema.Literal("deadline")]),
  budgetMs: Schema.Natural,
  remainingMs: Schema.NullOr(Schema.Natural),
});
export type Timeout = typeof Timeout.Type;
