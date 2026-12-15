import { commands, globals, type CommandSpec } from "./definitions.ts";

function synopsis({ usage, formats }: CommandSpec) {
  const suffix = " [" + globals.output.join(" | ") + " " + formats.join("|") + "]";
  return usage
    .split("\n")
    .map((form) => {
      const lines = [];
      let line = "  tenet";
      for (const part of (form + suffix).split(/ (?=\[)/u)) {
        if (line.length + part.length > 77) {
          lines.push(line);
          line = "       ";
        }
        line += " " + part;
      }
      return [...lines, line].join("\n");
    })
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
    "Tenet checks repository contracts.",
    "",
    "  Inspect   tenet status src/router.ts",
    "  Offline   tenet check --all --mechanical",
    "  Replay    tenet status --run R42 --json",
    "  Preview   tenet sync --dry-run",
    "",
    "Bare tenet shows status. By default, check reviews affected code and may",
    "use a model. Use --all for the whole project and --mechanical to stay offline.",
    "Use tenet ask R42/F1 to explain a finding or check --all --reshape to plan.",
    "",
    ...commands.map(synopsis),
    "",
    "Exits   0 success · 1 violations or blocked adoption · 2 incomplete",
    "        3 invalid request or operational failure · 130 interrupted",
    "Run tenet <command> --help for options and defaults.",
    "",
    "  " + globals.help.slice(0, 2).join(", ") + "       Show this help",
    "  " + globals.version.join(", ") + "    Print the installed version",
    "",
  ].join("\n");
}
