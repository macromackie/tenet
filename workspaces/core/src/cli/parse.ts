import { Effect } from "effect";
import {
  bootstrap,
  commands,
  globals,
  type Action,
  type CommandSpec,
  type Command,
} from "./definitions.ts";
import { usage, type CliUsageError } from "./io.ts";
function validArg(value?: string): value is string {
  return !!value?.trim() && !value.includes("\0");
}
function validBase(value?: string): value is string {
  return validArg(value) && !value.startsWith("-");
}
type Input = { spec: CommandSpec; args: readonly string[] };
const decode = Effect.fnUntraced(function* ({ spec, args }: Input) {
  const flags = new Set<string>(),
    operands: string[] = [];
  let base: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!validArg(arg)) return yield* usage("Expected a nonempty argument.");
    if (!arg.startsWith("-")) {
      operands.push(arg);
      continue;
    }
    if (!spec.options.some((o) => o.name === arg))
      return yield* usage(
        "Unknown option for " + spec.name + ". Try tenet " + spec.name + " --help.",
      );
    if (flags.has(arg)) return yield* usage("Duplicate option " + arg);
    flags.add(arg);
    if (arg === "--base") {
      const value = args[++i];
      if (!validBase(value)) return yield* usage("Expected a Git ref after --base.");
      base = value;
    }
  }
  if (flags.has("--github") && flags.has("--json"))
    return yield* usage("Choose either --json or --github.");
  return { flags, operands, base };
});
function target(value: string) {
  if (/^R\d/u.test(value)) return /^R[1-9]\d*(?:\/F[1-9]\d*)?$/u.test(value);
  return /^[^#\s]+(?:#[a-z0-9][a-z0-9-]*)?$/u.test(value);
}
function validAsk(operands: string[]): operands is [string] | [string, string] {
  const [first] = operands;
  return !!first && target(first) && operands.length <= 2;
}
const command = Effect.fnUntraced(function* (
  input: Input,
): Effect.fn.Return<Command, CliUsageError> {
  const { spec } = input;
  const { flags, operands, base } = yield* decode(input);
  const format = flags.has("--json") ? "json" : "text";
  const cmd = spec.name;
  const [first, second] = operands;
  if (cmd === "ask") {
    if (!validAsk(operands))
      return yield* usage("Expected an ask target and at most one quoted question.");
    return { cmd, format, target: operands[0], question: second ?? null };
  }
  if (cmd === "status" && !second) return { cmd, path: operands.at(0) || null, format };
  if (first) return yield* usage("Usage: tenet " + spec.usage);
  if (cmd === "sync") return { cmd, format, dryRun: flags.has("--dry-run") };
  return {
    cmd: "check",
    format: checkFormat(flags),
    scope: scope(flags),
    fresh: flags.has("--fresh"),
    base,
  };
});
export const parse: (args: readonly string[]) => Effect.Effect<Action, CliUsageError> = (args) => {
  const immediate = bootstrap(args);
  if (immediate) return Effect.succeed(immediate);
  const [name = globals.bare, ...rest] = args;
  const spec = commands.find((s) => s.name === name);
  if (!spec) return Effect.fail(usage("Unknown command. Try tenet --help."));
  return command({ spec, args: rest });
};

function checkFormat(flags: Set<string>) {
  if (flags.has("--github")) return "github" as const;
  return flags.has("--json") ? ("json" as const) : ("text" as const);
}

function scope(flags: Set<string>) {
  return flags.has("--all") ? ("all" as const) : ("changed" as const);
}
