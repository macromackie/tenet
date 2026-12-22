import { Data, Effect, Schema } from "effect";

export class CheckError extends Data.TaggedError("CheckError")<{
  readonly code: string;
  readonly message: string;
}> {}
export function problem(message: string, code = "integrity") {
  return new CheckError({ code, message });
}
export function failure(e: { message: string }) {
  return e instanceof CheckError ? e : problem(e.message, "operation");
}
export function decode<A>(schema: Schema.ConstraintDecoder<A>, raw: unknown) {
  return Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(raw).pipe(
    Effect.mapError(failure),
  );
}
export function parse<A>(schema: Schema.ConstraintDecoder<A>, data: Uint8Array) {
  return Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(data),
    catch: () => problem("Invalid UTF-8"),
  }).pipe(Effect.flatMap((text) => decode(Schema.fromJsonString(schema), text)));
}
