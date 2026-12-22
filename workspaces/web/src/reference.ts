import { Effect } from "effect";
import { commands, exits, globals, type CommandSpec, type Option } from "@tenet/core/cli";
import { version } from "../../core/package.json";
import { block, escape } from "./render.ts";
import { schemas } from "./walkthrough/index.ts";

function definition(name: string, text: string) {
  return `<dt><code>${escape(name)}</code></dt><dd>${escape(text)}</dd>`;
}

function option({ name, value, description }: Option) {
  return definition(value ? `${name} <${value}>` : name, description);
}

function schema(name: keyof typeof schemas) {
  return schemas[name].properties.schema.enum.join(", ");
}

function section({ name, usage, replyUsage, description, options, formats }: CommandSpec) {
  const lines = ["tenet " + usage];
  if (replyUsage) lines.push("tenet " + replyUsage);
  return `<section id="${name}"><h2>${name}</h2><p>${escape(description)}</p>
    ${block(lines.join("\n"))}
    <dl>${options.map(option).join("")}
    ${definition("Formats", formats.join(", "))}
    ${definition("JSON schema", schema(name))}</dl></section>`;
}

export const reference = Effect.fn("tenet.web.reference")(function () {
  const anchors = commands.map(({ name }) => `<a href="#${name}">${name}</a>`);
  const outputs = globals.output.map((flag) => `<code>${escape(flag)}</code>`);
  return Effect.succeed(`<p>Tenet ${escape(version)} runs <code>${globals.bare}</code> when you type <code>tenet</code> alone.</p>
    <nav class="jump">${anchors.join("")}<a href="#exits">Exit codes</a></nav>
    <h2>Global options</h2>
    <dl>${definition(globals.help.join(", "), "Show help. Use help followed by a command for details.")}
    ${definition(globals.version.join(", "), "Print the installed version.")}</dl>
    <p>Output defaults to <code>${globals.format}</code>. Use each option once. Where available, choose either ${outputs.join(" or ")}. Invalid requests with <code>--json</code> return <code>${escape(schema("error"))}</code>.</p>
    ${commands.map(section).join("")}
    <h2 id="exits">Exit codes</h2><p>The first matching condition wins.</p>
    <dl>${exits.map(({ code, description }) => definition(String(code), description)).join("")}</dl>`);
});
