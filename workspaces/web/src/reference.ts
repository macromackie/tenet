import { Effect } from "effect";
import { commands, exits, globals, type CommandSpec, type Option } from "@tenet/core/cli";
import { block, escape } from "./render.ts";

function definition(name: string, text: string) {
  return `<dt><code>${escape(name)}</code></dt><dd>${escape(text)}</dd>`;
}

function option(entry: Option) {
  const { name, value, alias, description, requires, excludes } = entry;
  const notes = [description];
  if (alias) notes.push(`Alias for ${alias.name} ${alias.value}.`);
  if (requires) notes.push("Requires " + requires.join(" and ") + ".");
  if (excludes) notes.push("Incompatible with " + excludes.join(" and ") + ".");
  return definition(value ? `${name} <${value}>` : name, notes.join(" "));
}

function section(spec: CommandSpec) {
  const { name, usage, defaults, options, formats, restricted, exclusive, jsonRequires } = spec;
  const notes = [];
  if (exclusive.length) notes.push("Choose at most one of " + exclusive.join(", ") + ".");
  if (jsonRequires) notes.push("JSON requires " + jsonRequires + ".");
  if (restricted)
    notes.push(
      "Without " + restricted.unless + ", choose " + restricted.formats.join(" or ") + ".",
    );
  const initial = Object.entries(defaults).map(([key, value]) => key + " = " + value);
  const args = spec.arguments.map((arg) => {
    const count = arg.multiple ? "repeatable" : "single";
    return definition(
      arg.name,
      `${arg.description} ${arg.required ? "Required" : "Optional"}, ${count}.`,
    );
  });
  const restrictions = notes.length ? `<p>${escape(notes.join(" "))}</p>` : "";
  return `<section id="${name}"><h2>${name}</h2>${block(usage)}
    <dl>${args.join("")}${options.map(option).join("")}
    ${definition("Defaults", initial.join(", "))}
    ${definition("Formats", formats.join(", "))}</dl>
    ${restrictions}</section>`;
}

export const reference = Effect.fn("tenet.web.reference")(function () {
  const anchors = commands.map(({ name }) => `<a href="#${name}">${name}</a>`);
  return Effect.succeed(`<p>Run <code>tenet</code> alone for ${globals.bare}. Append a command below to choose another action.</p>
    <nav class="jump">${anchors.join("")}<a href="#exits">Exit codes</a></nav>
    <h2>Global options</h2>
    <dl>${definition(globals.help.join(", "), "Show help. Use one of these forms on its own.")}
    ${definition(globals.version.join(", "), "Print the installed version.")}</dl>
    <p>Output defaults to <code>${globals.format}</code>. Specify each option once. Choose either ${globals.output.map((flag) => `<code>${escape(flag)}</code>`).join(" or ")}.</p>
    ${commands.map(section).join("")}
    <h2 id="exits">Exit codes</h2><p>The first matching condition wins.</p>
    <dl>${exits.map(({ code, description }) => definition(String(code), description)).join("")}</dl>`);
});
