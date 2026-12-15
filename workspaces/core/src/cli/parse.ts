import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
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

function input(value: string, cwd: () => string) {
  if (value === "-")
    return Effect.tryPromise({
      try: () => Bun.stdin.text(),
      catch: () => usage("Could not read --overlay from stdin."),
    });
  if (!value.startsWith("@")) return Effect.succeed(value);
  const file = value.slice(1);
  if (!file.trim()) return Effect.fail(usage("Missing path after --overlay @."));
  return Effect.tryPromise({
    try: (signal) => readFile(resolve(cwd(), file), { encoding: "utf8", signal }),
    catch: () => usage("Could not read --overlay file " + file + "."),
  });
}

const overlayEdits = Effect.fnUntraced(function* (value: string | undefined, cwd: () => string) {
  if (value === undefined) return { overlay: [] };
  const overlay = yield* decodeEdits(yield* input(value, cwd)).pipe(
    Effect.mapError(() =>
      usage(
        "Expected --overlay to be a JSON array of {path, text} edits with string paths and string or null text.",
      ),
    ),
  );
  const edits = { overlay, virtual: true } as const;
  return value.startsWith("@") ? { ...edits, overlayFile: value.slice(1) } : edits;
});
type Options = Map<string, string>;
type Decoded = { options: Options; paths: string[]; format: Format; spec: CommandSpec };

function validValue(arg: string, value: string | undefined): value is string {
  if (!value?.trim()) return false;
  return !value.startsWith("-") || (arg === "--overlay" && value === "-");
}

const option = Effect.fnUntraced(function* (
  options: Options,
  spec: Option,
  args: Iterator<string, undefined>,
) {
  const arg = spec.name;
  const key = spec.alias?.name ?? arg;
  if (options.has(key) && key !== "--clause") return yield* usage(`Specify ${key} only once.`);
  if (spec.value) {
    const { value } = args.next();
    if (!validValue(arg, value)) return yield* usage(`Missing value for ${arg}.`);
    const prior = options.get(key);
    options.set(key, prior ? prior + "," + value : value);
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
    if (/^--budget(?:=|$)/u.test(arg)) return yield* usage("--budget was removed.");
    if (arg === "--private") return yield* usage("--private was removed.");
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

const validateCheck = Effect.fnUntraced(function* (parsed: Decoded) {
  const { paths, options } = parsed;
  if (conflicting(parsed) || (paths.length && options.has("--base")))
    return yield* usage("Use paths without --all or --base.");
  const headOnly = options.has("--head-only");
  if (headOnly && (!options.has("--all") || !options.has("--mechanical") || options.has("--base")))
    return yield* usage("Use --head-only with --all --mechanical and without --base.");
  return headOnly;
});

const clausesFor = Effect.fnUntraced(function* (raw: string | undefined) {
  if (!raw) return {};
  const [first, ...rest] = raw.split(",").map((id) => id.trim());
  if (!first || rest.includes(""))
    return yield* usage("Expected a clause ID after --clause. Try universal@1#file-ceiling.");
  return { clauses: [first, ...rest] as const };
});

const check = Effect.fnUntraced(function* (
  parsed: Decoded,
  cwd: () => string,
): Effect.fn.Return<Action, CliUsageError> {
  const { options, format, paths } = parsed;
  const headOnly = yield* validateCheck(parsed);
  const includeExcluded = options.has("--include-excluded");
  const trace = options.has("--trace");
  if (options.has(reshapeOption.name)) {
    if (
      reshapeOption.requires.some((key) => !options.has(key)) ||
      reshapeOption.excludes.some((key) => options.has(key))
    )
      return yield* usage(
        "Use --reshape with --all and without " + reshapeOption.excludes.join(", ") + ".",
      );
    return {
      cmd: "check",
      scope: "all",
      base: null,
      mode: "reshape",
      overlay: [],
      format,
      headOnly,
      includeExcluded,
      trace,
    };
  }
  const [first, ...rest] = paths;
  let scope: Scope = options.has("--all") ? "all" : "changed";
  if (first) scope = [first, ...rest];
  const filter = yield* clausesFor(options.get("--clause"));
  const edits = yield* overlayEdits(options.get("--overlay"), cwd);
  return {
    cmd: "check",
    scope,
    headOnly,
    includeExcluded,
    trace,
    base: options.get("--base") ?? null,
    mode: options.has("--mechanical") ? "mechanical" : "full",
    ...edits,
    ...filter,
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
  const includeExcluded = options.has("--include-excluded");
  const noReplayExit = options.has("--no-replay-exit");
  if (run !== undefined) return { cmd, run, format, includeExcluded, noReplayExit };
  if (includeExcluded || noReplayExit) return yield* usage("Saved report options require --run.");
  if (paths.length > 1) return yield* usage("status accepts at most one path.");
  return {
    cmd,
    strict: options.has("--strict"),
    path: paths[0] ?? null,
    format: yield* basic(parsed),
  };
});

const command = Effect.fnUntraced(function* (
  parsed: Decoded,
  cwd: () => string,
): Effect.fn.Return<Action, CliUsageError> {
  const {
    options,
    paths,
    spec: { name: cmd },
  } = parsed;
  if (cmd === "check") return yield* check(parsed, cwd);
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

export function parse(
  args: readonly string[],
  cwd = process.cwd,
): Effect.Effect<Action, CliUsageError> {
  const [name = globals.bare, ...rest] = args;
  const immediate = bootstrap(args);
  if (immediate) return Effect.succeed(immediate);
  const spec = commands.find((c) => c.name === name);
  if (!spec) return Effect.fail(usage(`Unknown command: ${name}`));
  return Effect.flatMap(decode(spec, rest), (parsed) => command(parsed, cwd));
}
