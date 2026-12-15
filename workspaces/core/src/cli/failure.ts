import { Effect, Schema } from "effect";
import type { IO } from "./definitions.ts";
import { CliUsageError, type CliError, write } from "./io.ts";

const Provenance = Schema.Struct({
  side: Schema.optionalKey(Schema.Literals(["base", "head"])),
  revision: Schema.optionalKey(Schema.String),
  path: Schema.optionalKey(Schema.String),
});
const Failure = Schema.Struct({
  schema: Schema.Literal("tenet.error/1"),
  code: Schema.NonEmptyString,
  message: Schema.NonEmptyString,
  ...Provenance.fields,
  hint: Schema.optionalKey(Schema.String),
  exit: Schema.Literal(3),
});
const encode = Schema.encodeSync(Schema.fromJsonString(Failure));

export function wantsJson(args: readonly string[]) {
  return args.some((arg, i) => arg === "--json" || (arg === "--format" && args[i + 1] === "json"));
}

function details(error: CliError) {
  if (error instanceof CliUsageError) {
    let hint = "Run tenet --help for usage.";
    if (error.message.includes("--budget")) hint = "Set TENET_MAX_USD or use --mechanical.";
    if (error.message.includes("--private")) hint = "Use --mechanical to check without a provider.";
    return { code: "usage", hint };
  }
  const cause = error.cause;
  const location = Schema.decodeUnknownOption(Provenance)(cause);
  const fields = location._tag === "Some" ? location.value : {};
  if (error.message.includes("Legacy tenet.toml"))
    return { ...fields, code: "legacy_config", hint: "Run tenet sync --dry-run --json." };
  if (cause instanceof Error && "_tag" in cause && typeof cause._tag === "string") {
    const code = cause._tag
      .replace(/Error$/u, "")
      .replace(/([a-z])([A-Z])/gu, "$1_$2")
      .toLowerCase();
    return { ...fields, code };
  }
  return { code: "operational" };
}

export function failure(io: IO, json: boolean, error: CliError) {
  const info = details(error);
  const message = error.message || "Command failed";
  const hint = "hint" in info ? " " + info.hint : "";
  const diagnostic = write(io.err, "tenet: " + message + hint + "\n").pipe(Effect.ignore);
  const document = json
    ? write(io.out, encode({ schema: "tenet.error/1", message, ...info, exit: 3 }) + "\n")
    : Effect.void;
  return Effect.andThen(diagnostic, document).pipe(Effect.ignore, Effect.as(3 as const));
}
