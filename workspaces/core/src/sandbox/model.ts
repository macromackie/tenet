import { Schema } from "effect";
import { Entry } from "../snapshot/index.ts";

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

export const Command = Schema.Struct({
  projectRoot: Schema.optionalKey(argument),
  readOnlyLinks: Schema.optionalKey(Schema.Array(link)),
  argv,
  cwd: argument,
  files,
  limits: Limits,
});
export type Command = typeof Command.Type;

export const Result = Schema.Struct({
  end: Schema.Literal("exit"),
  code: Schema.Int,
  stdout: Schema.String,
  stderr: Schema.String,
  truncated: Schema.Boolean,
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

export const ToolIssue = Schema.Struct({
  kind: Schema.Literals([
    "missing_tool",
    "missing_runtime",
    "ambiguous_tool",
    "launch_failed",
    "isolation_unavailable",
    "input_unavailable",
  ]),
  tool: Schema.String,
  target: Schema.String,
  exit_code: Schema.NullOr(Schema.Int),
  stderr_head: Schema.String.check(Schema.makeFilter((text) => Buffer.byteLength(text) <= 2048)),
});
export type ToolIssue = typeof ToolIssue.Type;
