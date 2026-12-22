import { Effect } from "effect";
import { commands, exits, globals, type CommandSpec, type Option } from "@tenet/core/cli";
import { reviewOptions } from "../../core/src/cli/review.ts";
import { ordinaryLimit } from "../../core/src/review/provider/budget.ts";
import { failure } from "./errors.ts";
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

export const reference = Effect.fn("tenet.web.reference")(function* () {
  const { limits, coordinator, worker } = yield* reviewOptions({
    command: "check",
    env: { OPENROUTER_API_KEY: "documentation" },
  }).pipe(Effect.mapError(failure("Read CLI defaults")));
  const { maxUsd, maxTokens, maxWallMs, maxCalls, maxSpawns, maxConcurrency } = limits;
  const ordinary = ordinaryLimit(maxConcurrency);
  const anchors = commands.map(({ name }) => `<a href="#${name}">${name}</a>`);
  const outputs = globals.output.map((flag) => `<code>${escape(flag)}</code>`);
  return `<p>Tenet ${escape(version)} runs <code>${globals.bare}</code> when you type <code>tenet</code> alone.</p>
    <nav class="jump">${anchors.join("")}<a href="#limits">Limits</a><a href="#exits">Exit codes</a></nav>
    <h2>Global options</h2>
    <dl>${definition(globals.help.join(", "), "Show help. Use help followed by a command for details.")}
    ${definition(globals.version.join(", "), "Print the installed version.")}</dl>
    <p>Output defaults to <code>${globals.format}</code>. Use each option once. Where available, choose either ${outputs.join(" or ")}. Progress goes to stderr. GitHub output never posts a comment. Invalid requests with <code>--json</code> return <code>${escape(schema("error"))}</code>.</p>
    ${commands.map(section).join("")}
    <h2 id="limits">Live review defaults</h2>
    <p>Check and ask require <code>OPENROUTER_API_KEY</code> and positive limits. Invalid settings exit 3.</p>
    ${block(`TENET_COORDINATOR_MODEL=${coordinator.modelId}:${coordinator.effort}
TENET_WORKER_MODEL=${worker.modelId}:${worker.effort}
TENET_MAX_USD=${maxUsd}
TENET_MAX_TOKENS=${maxTokens}
TENET_MAX_WALL_MS=${maxWallMs}`)}
    <p>Use whole numbers for tokens and milliseconds. USD can be fractional. Setting worker effort explicitly pins it. The default time limit is ${maxWallMs / 60000} minutes. Each run allows up to ${maxCalls.toLocaleString("en-US")} calls and ${maxSpawns.toLocaleString("en-US")} worker starts. Of ${maxConcurrency} concurrent requests, ordinary work can use ${ordinary}, leaving ${maxConcurrency - ordinary} for confirmations and the coordinator.</p>
    <p>In <code>check --json</code>, <code>spend.actualUsd</code> covers settled costs. Under <code>diagnostics</code>, <code>peakPending</code> measures in-flight reservations and <code>peakExposure</code> also includes settled and unresolved charges. Cumulative reservations include released amounts. Compare peaks with <code>effectiveLimits</code>. For refusals, check <code>terminalDenial.dimension</code>.</p>
    <h2 id="exits">Exit codes</h2><p>The first matching condition wins.</p>
    <dl>${exits.map(({ code, description }) => definition(String(code), description)).join("")}</dl>`;
});
