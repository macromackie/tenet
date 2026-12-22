import type { ReviewProvider, ReviewOptions } from "../review/index.ts";
import type { SandboxLive } from "../sandbox/index.ts";
export type Format = "text" | "json" | "github";
export type Exit = 0 | 1 | 2 | 3 | 130;
type Basic = "text" | "json";
export type Command =
  | {
      cmd: "check";
      reply?: { target: string; message: string };
      scope: "changed" | "all";
      base: string | null;
      fresh: boolean;
      format: Format;
    }
  | { cmd: "status"; path: string | null; format: Basic }
  | { cmd: "ask"; target: string; question: string | null; format: Basic }
  | { cmd: "sync"; dryRun: boolean; format: Basic };
export type ConfiguredCommand =
  | Extract<Command, { cmd: "status" | "sync" }>
  | (Extract<Command, { cmd: "check" | "ask" }> & { options: ReviewOptions });
export type Action = Command | { cmd: "help"; command?: CommandSpec } | { cmd: "version" };
export type IO = {
  cwd: () => string;
  out: (s: string) => void;
  err: (s: string) => void;
  tty?: boolean;
  columns?: () => number;
  rows?: () => number;
  now?: () => number;
  env?: Readonly<Record<string, string | undefined>>;
};
export type Services = {
  provider?: ReviewProvider;
  options?: ReviewOptions;
  sandbox?: typeof SandboxLive;
};
export type Option = { name: string; value?: string; description: string };
export type CommandSpec = {
  name: Command["cmd"];
  usage: string;
  replyUsage?: string;
  description: string;
  options: readonly Option[];
  formats: readonly Format[];
};
export const globals = {
  bare: "status",
  help: ["-h", "--help", "help"],
  version: ["-V", "--version"],
  format: "text",
  output: ["--json", "--github"],
};
const json = { name: "--json", description: "Write one structured result to stdout." };
export const commands: readonly CommandSpec[] = [
  {
    name: "check",
    usage: "check [--base <ref>] [--all] [--fresh] [--json | --github]",
    replyUsage: "check <R42/F7|R42/C12> [message] [--json | --github]",
    description: "Review changes against HEAD with the coordinator, subagents and probes.",
    formats: ["text", "json", "github"],
    options: [
      {
        name: "--base",
        value: "ref",
        description: "Compare against the merge base with this Git ref.",
      },
      { name: "--all", description: "Check the whole repository." },
      {
        name: "--fresh",
        description: "Bypass prior verdicts, probe receipts and analysis summaries.",
      },
      json,
      { name: "--github", description: "Print annotations and write a GitHub Actions summary." },
    ],
  },
  {
    name: "status",
    usage: "status [path] [--json]",
    description: "Show health and freshness or plan an edit locally.",
    formats: ["text", "json"],
    options: [json],
  },
  {
    name: "sync",
    usage: "sync [--dry-run] [--json]",
    description: "Record explicit standards adoption locally in tenet.toml.",
    formats: ["text", "json"],
    options: [
      { name: "--dry-run", description: "Preview adoption and conflicts without writing." },
      json,
    ],
  },
  {
    name: "ask",
    usage: "ask <R42|R42/F7|contract[#clause]> [question] [--json]",
    description: "Inspect a sealed record or ask a quoted question.",
    formats: ["text", "json"],
    options: [json],
  },
];
export function bootstrap(args: readonly string[]): Exclude<Action, Command> | undefined {
  const head = String(args[0]),
    tail = String(args[1]);
  if (args.length === 1 && globals.version.includes(head)) return { cmd: "version" };
  if (args.length === 1 && globals.help.includes(head)) return { cmd: "help" };
  if (args.length !== 2) return;
  const name = head === "help" ? tail : globals.help.slice(0, 2).includes(tail) ? head : null;
  const command = commands.find((s) => s.name === name);
  if (command) return { cmd: "help", command };
  return;
}
