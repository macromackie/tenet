import { Effect } from "effect";
import { config, fake, output } from "../tools/probe.ts";
import { parsedResults, pass, reply, source, type fixture } from "./harness.ts";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";

export function compiler(repo: ReturnType<typeof fixture>) {
  repo.write("tenet.toml", config("typescript@1"));
  repo.write(
    "tsconfig.json",
    '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}',
  );
  const launches: string[] = [];
  const sandbox = fake(({ argv }) => {
    if (argv[0] === "tsc") launches.push(argv[1] ?? "");
    const count = argv.filter((arg) => arg.endsWith(".ts")).length;
    const json = JSON.stringify({ diagnostics: [], number_of_files: count });
    return Effect.succeed(output(argv[0] === "oxlint" ? json : ""));
  });
  return { launches, sandbox };
}

export function runProbes(ctx: TranscriptContext) {
  const [list, ...rest] = parsedResults(ctx);
  if (!list) return reply(call("checklist", {}));
  const pending: { id: string }[] = list.probes ?? [];
  if (!rest.length && pending.length)
    return reply(...pending.map((p) => call("probe", { target: p.id, wait: true })));
  return fauxAssistantMessage("Probes settled");
}
export function deletion(
  path: string,
  policies: Map<string, { standard: string; deleted: string[]; context: string }>,
  errors: string[],
) {
  return (ctx: TranscriptContext) => {
    const [list, ...rest] = parsedResults(ctx);
    if (!list) return reply(call("checklist", {}));
    const items: { id: string; row: string }[] = list.items;
    if (!rest.length)
      return reply(
        ...items.flatMap(({ id: claim, row }) => [
          call("read", { claim, kind: "policy" }),
          call("read", {
            claim,
            kind: "file",
            ...(row === "mail" ? { path: "mail.ts", side: "head" } : { path, side: "base" }),
          }),
        ]),
        ...(list.probes ?? []).map(({ id }: { id: string }) =>
          call("probe", { target: id, wait: true }),
        ),
      );
    const reads = rest.filter((r) => !("target" in r));
    const rejected = reads[items.length * 2];
    if (rejected) errors.push(...rejected.errors);
    const decide = items.map(({ id, row }, i) => {
      const [policy, source] = [reads[i * 2], reads[i * 2 + 1]];
      policies.set(row, policy);
      return pass(id, rejected ? [...policy.refs, ...source.refs] : source.refs);
    });
    return reply(call("finish", { accept: [], decide }));
  };
}

export function tools(ctx: TranscriptContext) {
  return ctx.messages.flatMap((m) =>
    m.role === "system" ? (m.toolsAdded?.map((t) => t.name) ?? []) : [],
  );
}
export function assignment(ctx: TranscriptContext) {
  const m = ctx.messages.find((m) => m.role === "user");
  if (!m || m.role !== "user") return;
  const text =
    typeof m.content === "string"
      ? m.content
      : m.content.flatMap((b) => (b.type === "text" ? b.text : [])).join("");
  return JSON.parse(text);
}
export function coordinator(ctx: TranscriptContext) {
  const [list, ...rest] = parsedResults(ctx);
  if (!list) return reply(call("checklist", {}));
  if (!rest.length) {
    const work = list.items.filter(
      (i: { row: string; state: string }) => i.row === "mail" && i.state === "running",
    );
    const probes = (list.probes ?? []).filter(
      (p: { id: string; tool: string }) => !(p.tool === "tsc" && work.length),
    );
    if (work.length || probes.length)
      return reply(
        ...work.map(({ id }: { id: string }) => call("delegate", { claims: [id] })),
        ...probes.map(({ id }: { id: string }) => call("probe", { target: id, wait: true })),
      );
    return reply(call("finish", { accept: [], decide: [] }));
  }
  const delegated = rest.filter((r) => !("target" in r));
  const proposals = delegated.flatMap((d) => d.proposals ?? []);
  const due = proposals.filter(
    (p) =>
      p.status === "open" &&
      !proposals.some((other) => other.id === p.id && other.status === "confirmed"),
  );
  if (due.length) return reply(...due.map((p) => call("delegate", { proposal: p.id })));
  const accept = delegated
    .flatMap((d) => d.reports ?? [])
    .filter((d) => d.outcome === "pass")
    .map((d) => d.id);
  return reply(call("finish", { accept, decide: [] }));
}
function pendingCompiler(
  tools: { id: string; name: string }[],
  consult: boolean,
  responses: number,
) {
  if (!consult || responses) return;
  return tools.find((t) => t.name === "tsc");
}
export function worker(ctx: TranscriptContext, red: boolean | "source", consult = true) {
  const { batch, work } = assignment(ctx);
  const [{ claim, subjects }] = work;
  const outputs = parsedResults(ctx);
  const compiler = pendingCompiler(work[0].tools, consult, outputs.length);
  if (compiler) return reply(call("probe", { target: compiler.id, wait: true }));
  const [policy, file] = outputs.filter((r) => r.location);
  if (!policy) return reply(call("read", { kind: "policy", claim }));
  if (!file) return reply(call("read", { kind: "file", claim, path: "mail.ts" }));
  const decision = pass(claim, [...policy.refs, ...file.refs]);
  const blind = !tools(ctx).includes("codemode");
  const name = work[0].clause.split("#")[1];
  const line = file.text.replace(/^\d+(?::\d+)?\|/u, "");
  const defect = {
    subject: subjects[0].id,
    location: file.location,
    anchor: red === "source" ? line : source,
    code: red === "source" ? name : "duplicate-send",
    observed: "twice",
    expected: "once",
    consequence: "duplicate",
    guidance: blind ? "new investigation" : "PRIVATE_REVIEWER_NARRATIVE",
  };
  const failure = {
    ...decision,
    outcome: "proposeFailure",
    defects: [defect],
  };
  const violation = defective(red, line, name);
  const decisions = violation ? [failure] : [decision];
  return reply(call("report", { batch, decisions, final: true }));
}
export function parallel(ctx: TranscriptContext) {
  return tools(ctx).includes("delegate") ? coordinator(ctx) : worker(ctx, true);
}
export function partial(ctx: TranscriptContext) {
  const responses = parsedResults(ctx);
  if (tools(ctx).includes("delegate")) {
    const [list, delegate] = responses;
    if (!list) return reply(call("checklist", {}));
    if (!delegate)
      return reply(
        call("delegate", {
          effort: "medium",
          claims: list.items.map((c: { id: string }) => c.id),
        }),
      );
    return reply(
      call("finish", { accept: delegate.reports.map((r: { id: string }) => r.id), decide: [] }),
    );
  }
  const { batch, work } = assignment(ctx);
  const index = responses.filter((d) => d.ok).length;
  const claim = work[index].claim;
  const [policy, file] = responses.filter((r) => r.claim === claim);
  if (!policy) return reply(call("read", { kind: "policy", claim }));
  if (!file) return reply(call("read", { kind: "file", claim, path: "mail.ts" }));
  return reply(
    call("report", {
      batch,
      decisions: [pass(claim, [...policy.refs, ...file.refs])],
      final: index === 1,
    }),
  );
}

function defective(red: boolean | "source", line: string, name: string) {
  return red === "source" ? line.includes(name + "=0") : red && name === "send";
}
