import { Effect, Schema } from "effect";
import type { Scope } from "../contracts/index.ts";
import {
  commands,
  basicFormats,
  reshapeOption,
  globals,
  bootstrap,
  type Option,
  type Action,
  type CommandSpec,
  type Format,
} from "./definitions.ts";
import { usage, type CliUsageError } from "./io.ts";

const edits = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      path: Schema.String,
      text: Schema.NullOr(Schema.String),
    }),
  ),
);

const decodeEdits = Schema.decodeEffect(edits, { onExcessProperty: "error" });

const overlayEdits = Effect.fnUntraced(function* (value: string | undefined) {
  if (value === undefined) return [];
  return yield* decodeEdits(value).pipe(
    Effect.mapError(() =>
      usage(
        "Expected --overlay to be a JSON array of {path, text} edits with string paths and string or null text.",
      ),
    ),
  );
});
type Options = Map<string, string>;
type Decoded = { options: Options; paths: string[]; format: Format; spec: CommandSpec };

const option = Effect.fnUntraced(function* (
  options: Options,
  spec: Option,
  args: Iterator<string, undefined>,
) {
  const arg = spec.name;
  const key = spec.alias?.name ?? arg;
  if (options.has(key)) return yield* usage(`Specify ${key} only once.`);
  if (spec.value) {
    const next = args.next();
    if (next.done || !next.value.trim() || next.value.startsWith("-"))
      return yield* usage(`Missing value for ${arg}.`);
    options.set(key, next.value);
  } else options.set(key, spec.alias?.value ?? "");
});

const decode = Effect.fnUntraced(function* (spec: CommandSpec, args: readonly string[]) {
  const options: Options = new Map();
  const paths: string[] = [];
  const tokens = args.values();
  for (const arg of tokens) {
    if (!arg.trim()) return yield* usage("Expected a non-empty argument.");
    if (!arg.startsWith("-")) {
      paths.push(arg);
      continue;
    }
    const entry = spec.options.find((item) => item.name === arg);
    if (!entry) return yield* usage(`Unknown option for ${spec.name}: ${arg}`);
    yield* option(options, entry, tokens);
  }
  const requested = options.get("--format") ?? globals.format;
  const format = spec.formats.find((f) => f === requested);
  if (!format) return yield* usage(`Invalid format for ${spec.name}: ${requested}`);
  return { options, paths, format, spec };
});

function conflicting({ spec, options, paths }: Decoded) {
  return (
    spec.exclusive.filter((key) => (key.startsWith("--") ? options.has(key) : paths.length > 0))
      .length > 1
  );
}

function basic({ format, spec }: Decoded) {
  const allowed = spec.restricted?.formats ?? basicFormats;
  const chosen = allowed.find((value) => value === format);
  return chosen
    ? Effect.succeed(chosen)
    : Effect.fail(usage("Choose text or json for repository or path status."));
}

const check = Effect.fnUntraced(function* (
  parsed: Decoded,
): Effect.fn.Return<Action, CliUsageError> {
  const { options, format, paths } = parsed;
  if (conflicting(parsed)) return yield* usage("Choose only one of paths, --all or --base.");
  if (options.has(reshapeOption.name)) {
    if (
      reshapeOption.requires.some((key) => !options.has(key)) ||
      reshapeOption.excludes.some((key) => options.has(key))
    )
      return yield* usage("Use --reshape with --all and without --mechanical or --overlay.");
    return { cmd: "check", scope: "all", base: null, mode: "reshape", overlay: [], format };
  }
  const [first, ...rest] = paths;
  let scope: Scope = options.has("--all") ? "all" : "changed";
  if (first) scope = [first, ...rest];
  const overlay = yield* overlayEdits(options.get("--overlay"));
  return {
    cmd: "check",
    scope,
    base: options.get("--base") ?? null,
    mode: options.has("--mechanical") ? "mechanical" : "full",
    overlay,
    format,
  };
});

const status = Effect.fnUntraced(function* (
  parsed: Decoded,
): Effect.fn.Return<Action, CliUsageError> {
  const { options, paths, format } = parsed;
  const cmd = "status";
  const run = options.get("--run");
  if (conflicting(parsed)) return yield* usage("Choose either a path or --run.");
  if (run !== undefined) return { cmd, run, format };
  if (paths.length > 1) return yield* usage("status accepts at most one path.");
  return { cmd, path: paths[0] ?? null, format: yield* basic(parsed) };
});

const command = Effect.fnUntraced(function* (
  parsed: Decoded,
): Effect.fn.Return<Action, CliUsageError> {
  const {
    options,
    paths,
    spec: { name: cmd },
  } = parsed;
  if (cmd === "check") return yield* check(parsed);
  if (cmd === "status") return yield* status(parsed);
  if (cmd === "ask") {
    const [target, question = null] = paths;
    if (!target || paths.length > 2)
      return yield* usage("ask requires a target and accepts one optional question.");
    return { cmd, target, question, format: yield* basic(parsed) };
  }
  if (paths.length) return yield* usage("sync takes no paths.");
  return { cmd, dryRun: options.has("--dry-run"), format: yield* basic(parsed) };
});

export function parse(args: readonly string[]): Effect.Effect<Action, CliUsageError> {
  const [name = globals.bare, ...rest] = args;
  const immediate = bootstrap(args);
  if (immediate) return Effect.succeed(immediate);
  const spec = commands.find((c) => c.name === name);
  if (!spec) return Effect.fail(usage(`Unknown command: ${name}`));
  return Effect.flatMap(decode(spec, rest), command);
}
