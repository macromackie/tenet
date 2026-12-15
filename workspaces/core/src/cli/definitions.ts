import type { SandboxLive } from "../mechanical/index.ts";
import type { ReviewProvider } from "../review/index.ts";
import type { Mode, Open, Scope } from "../contracts/index.ts";
import type { PreviewReport } from "./render/preview.ts";
import type { Archived, Progress } from "../evidence/index.ts";

export type Format = "text" | "json" | "jsonl" | "sarif" | "github";
export type Exit = 0 | 1 | 2 | 3 | 130;
type Basic = "text" | "json";

export type Action =
  | {
      cmd: "check";
      scope: Scope;
      base: string | null;
      mode: Mode;
      overlay: Open["overlay"];
      overlayFile?: string;
      virtual?: true;
      clauses?: readonly [string, ...string[]];
      headOnly: boolean;
      includeExcluded: boolean;
      trace: boolean;
      format: Format;
    }
  | { cmd: "status"; path: string | null; format: Basic; strict: boolean }
  | { cmd: "status"; run: string; format: Format; includeExcluded: boolean; noReplayExit: boolean }
  | { cmd: "sync"; dryRun: boolean; format: Basic }
  | { cmd: "ask"; target: string; question: string | null; format: Basic }
  | { cmd: "help"; command?: CommandSpec }
  | { cmd: "version" };

export type Event = {
  schema: "tenet.event/2";
  run: string;
} & (
  | { type: "progress"; data: Progress }
  | { type: "result"; report: Archived & { roadmap?: PreviewReport["roadmap"] } }
);

export type Services = { sandbox?: typeof SandboxLive; provider?: ReviewProvider };

export type IO = {
  cwd: () => string;
  out: (s: string) => void;
  err: (s: string) => void;
};

export type Option = {
  name: string;
  value?: string;
  alias?: { name: string; value: string };
  requires?: readonly string[];
  excludes?: readonly string[];
  description: string;
};

type Argument = {
  name: string;
  required: boolean;
  multiple: boolean;
  description: string;
};

export type CommandSpec = {
  name: "check" | "status" | "sync" | "ask";
  usage: string;
  arguments: readonly Argument[];
  options: readonly Option[];
  defaults: Readonly<Record<string, string>>;
  formats: readonly Format[];
  restricted?: { unless: string; formats: readonly Basic[] };
  exclusive: readonly string[];
  jsonRequires?: string;
};

const jsonAlias = { name: "--format", value: "json" };
const jsonFlag = "--json";
export const globals = {
  bare: "status",
  help: ["-h", "--help", "help"],
  version: ["-V", "--version"],
  format: "text",
  output: [jsonFlag, jsonAlias.name],
};

export const basicFormats: readonly Basic[] = ["text", "json"];
const reports: readonly Format[] = [...basicFormats, "jsonl", "sarif", "github"];
const output: readonly Option[] = [
  {
    name: jsonFlag,
    alias: jsonAlias,
    description: "Emit one JSON document.",
  },
  { name: jsonAlias.name, value: "format", description: "Set output format." },
];

export const reshapeOption = {
  name: "--reshape",
  requires: ["--all"],
  excludes: ["--mechanical", "--overlay", "--clause", "--base", "--trace", "--include-excluded"],
  description: "Preview changes in dependency order without saving.",
};

const statusFormats = { unless: "--run", formats: basicFormats };
const jsonRequires = "a recorded finding";

export const commands: readonly CommandSpec[] = [
  {
    name: "check",
    usage:
      "check [paths... | --all] [--base <ref>] [--mechanical] [--head-only] [--include-excluded] [--trace] [--clause <ids>] [--overlay <json|@path|->]\ncheck --all --reshape",
    arguments: [
      {
        name: "paths",
        required: false,
        multiple: true,
        description: "Check only these paths.",
      },
    ],
    options: [
      {
        name: "--base",
        value: "ref",
        description: "Compare with the merge base of HEAD and ref.",
      },
      { name: "--all", description: "Check all files." },
      { name: "--mechanical", description: "Skip semantic review." },
      {
        name: "--clause",
        value: "ids",
        description: "Repeat or list clause IDs with commas.",
      },
      {
        name: "--overlay",
        value: "input",
        description: "Read {path, text} edits as a JSON array, @path or - for stdin. Null deletes.",
      },
      {
        name: "--head-only",
        requires: ["--all", "--mechanical"],
        excludes: ["--base"],
        description: "Skip base policy. Requires --all --mechanical.",
      },
      { name: "--include-excluded", description: "Expand excluded obligations." },
      { name: "--trace", description: "Record detailed local spans up to 8 MiB." },
      reshapeOption,
      ...output,
    ],
    defaults: { scope: "changed", mode: "full", base: "HEAD in Git", overlay: "[]" },
    formats: reports,
    exclusive: ["paths", "--all"],
  },
  {
    name: "status",
    usage: "status [path | --strict | --run <id> [--include-excluded] [--no-replay-exit]]",
    arguments: [
      {
        name: "path",
        required: false,
        multiple: false,
        description: "Inspect an existing or proposed path.",
      },
    ],
    options: [
      {
        name: "--include-excluded",
        requires: ["--run"],
        description: "Expand exclusions in a saved report.",
      },
      {
        name: "--no-replay-exit",
        requires: ["--run"],
        description: "Exit zero on successful replay.",
      },
      { name: "--strict", description: "Validate adoption and contract scopes." },
      { name: "--run", value: "id", description: "Replay a check and its exit status." },
      ...output,
    ],
    defaults: { scope: "repository" },
    formats: reports,
    restricted: statusFormats,
    exclusive: ["path", "--run", "--strict"],
  },
  {
    name: "sync",
    usage: "sync [--dry-run]",
    arguments: [],
    options: [
      { name: "--dry-run", description: "Preview pack selection and conflicts." },
      ...output,
    ],
    defaults: { action: "update tenet.toml" },
    formats: basicFormats,
    exclusive: [],
  },
  {
    name: "ask",
    usage: "ask <target> [question]",
    arguments: [
      {
        name: "target",
        required: true,
        multiple: false,
        description: "A saved run, run/finding, or contract[#clause] in the latest run.",
      },
      {
        name: "question",
        required: false,
        multiple: false,
        description: "Quote multiword questions.",
      },
    ],
    defaults: { question: "explain the recorded evidence" },
    options: output,
    formats: basicFormats,
    exclusive: [],
    jsonRequires,
  },
];

function synopsis({ usage, formats }: CommandSpec) {
  const suffix = ` [${globals.output.join(" | ")} ${formats.join("|")}]`;
  return usage
    .split("\n")
    .map((form) => "  tenet " + form + suffix)
    .join("\n");
}

function commandHelp(spec: CommandSpec) {
  const lines = [synopsis(spec), ""];
  for (const arg of spec.arguments) lines.push("  " + arg.name.padEnd(20) + arg.description);
  if (spec.arguments.length) lines.push("");
  for (const option of spec.options) {
    const name = option.value ? option.name + " <" + option.value + ">" : option.name;
    lines.push("  " + name.padEnd(20) + option.description);
    if (option.excludes) lines.push(" ".repeat(22) + "Omit " + option.excludes.join(" and ") + ".");
  }
  lines.push("  " + globals.help.slice(0, 2).join(", ").padEnd(20) + "Show this help.");
  if (spec.restricted)
    lines.push(
      "",
      "Without " +
        spec.restricted.unless +
        ", choose " +
        spec.restricted.formats.join(" or ") +
        ".",
    );
  if (spec.jsonRequires) lines.push("", "JSON answers require " + spec.jsonRequires + ".");
  lines.push(
    "",
    "Defaults",
    ...Object.entries(spec.defaults).map(([name, value]) => "  " + name.padEnd(20) + value),
    "",
  );
  return lines.join("\n");
}

export function help(spec?: CommandSpec): string {
  if (spec) return commandHelp(spec);
  return [
    "Tenet checks repository contracts. Run tenet alone for repository status.",
    "",
    ...commands.map(synopsis),
    "",
    `Status without ${statusFormats.unless} supports ${basicFormats.join(" and ")}. ${jsonFlag} means ${jsonAlias.name} ${jsonAlias.value}.`,
    "Use --overlay with a JSON array of {path, text} edits, @path or - for stdin. Null deletes a file.",
    "Use --mechanical to skip semantic review. Preview adoption with sync --dry-run.",
    "Use --all --reshape to preview architectural changes without saving a run or changing files.",
    "Ask about a saved run (R42), a finding (R42/F1), or a contract[#clause] in the latest run.",
    `Quote multiword questions. JSON answers require ${jsonRequires}.`,
    "",
    "  " + globals.help.slice(0, 2).join(", ") + "       Show this help",
    "  " + globals.version.join(", ") + "    Print the installed version",
    "",
  ].join("\n");
}

export function bootstrap(
  args: readonly string[],
): Extract<Action, { cmd: "help" | "version" }> | undefined {
  const [name = "", flag] = args;
  if (args.length === 1 && globals.help.includes(name)) return { cmd: "help" };
  if (args.length === 1 && globals.version.includes(name)) return { cmd: "version" };
  if (args.length !== 2 || (flag !== "--help" && flag !== "-h")) return;
  const command = commands.find((spec) => spec.name === name);
  return command ? { cmd: "help", command } : undefined;
}
