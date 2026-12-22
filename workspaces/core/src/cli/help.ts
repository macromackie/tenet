import { commands, type CommandSpec } from "./definitions.ts";
import { exits } from "./exit.ts";

function usage(spec: CommandSpec, indent = "") {
  const lines = [indent + "tenet " + spec.usage];
  if (spec.replyUsage) lines.push(indent.repeat(2) + "tenet " + spec.replyUsage);
  return lines;
}

function commandHelp(spec: CommandSpec) {
  const lines = [...usage(spec), "", spec.description, ""];
  for (const o of spec.options) {
    const flag = o.name + (o.value ? " <" + o.value + ">" : "");
    lines.push("  " + flag.padEnd(18) + o.description);
  }
  if (spec.replyUsage)
    lines.push(
      "",
      '  tenet check R42/C12 "See auth.ts line 14"',
      "  Recheck a finding or claim against current files using the original scope and base.",
    );
  return lines;
}

export function help(spec?: CommandSpec) {
  const lines = spec
    ? commandHelp(spec)
    : [
        "Tenet · local pre-merge review",
        "",
        "  tenet   Show repository status.",
        ...commands.flatMap((command) => usage(command, "  ")),
      ];
  lines.push("", "  -h, --help        Show help.");
  if (!spec) lines.push("  -V, --version     Print the version (top level only).");
  if (!spec || ["check", "ask"].includes(spec.name))
    lines.push(
      "",
      "check and ask require OPENROUTER_API_KEY, including replay. Missing key exits 3.",
    );
  lines.push(
    "",
    "Exit codes",
    ...exits.map((e) => "  " + String(e.code).padEnd(5) + e.description),
  );
  return lines.join("\n") + "\n";
}
