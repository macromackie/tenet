import { commands, type CommandSpec } from "./definitions.ts";
import { exits } from "./exit.ts";
export function help(spec?: CommandSpec) {
  const lines = spec
    ? ["tenet " + spec.usage, "", spec.description, ""]
    : ["Tenet · local pre-merge review", "", "  tenet   Show repository status."];
  if (spec)
    for (const o of spec.options) {
      const flag = o.name + (o.value ? " <" + o.value + ">" : "");
      lines.push("  " + flag.padEnd(18) + o.description);
    }
  else for (const command of commands) lines.push("  tenet " + command.usage);
  lines.push("", "  -h, --help        Show help.", "  -V, --version     Print version.");
  if (!spec || spec.name === "check" || spec.name === "ask")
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
