import { Effect } from "effect";
import { executionTargets, type Project, type Tool, type View } from "../contracts/index.ts";
import type { Command, Limits, SandboxService } from "../sandbox/index.ts";
import { focused } from "./hazards.ts";
import { cargoProject } from "./rust/cargo.ts";
import { formatterSelection } from "./rust/formatter-selection.ts";

type Candidate = { cwd: string; name: string };

function candidates(view: View) {
  const commands = new Map<string, Candidate>();
  function add(cwd: string, name: string) {
    commands.set(JSON.stringify([cwd, name]), { cwd, name });
  }
  const paths = view.snapshot.glob("**/*");
  const tools = new Set<Tool>();
  for (const pack of view.policy.packs)
    for (const rule of pack.rules) if (rule.tool) tools.add(rule.tool);
  for (const name of tools) for (const cwd of executionTargets(name, paths).keys()) add(cwd, name);
  function runtime(cwd: string, name: string) {
    if (["bun", "node", "python", "python3"].includes(name)) add(cwd, name);
  }
  for (const contract of view.policy.contracts)
    for (const clause of contract.clauses)
      if (clause.command) runtime(contract.root, clause.command[0]);
  for (const { command } of focused(view)) runtime(".", command[0]);
  return commands.values();
}

const commandFor = Effect.fnUntraced(function* (
  view: View,
  { cwd, name }: Candidate,
  projectRoot: string,
  limits: Limits,
) {
  const cmd: Command = { projectRoot, cwd, argv: [name], files: [], limits };
  if (name === "cargo" || name === "clippy") {
    const { root } = yield* cargoProject(view, cwd);
    const action = name === "cargo" ? "check" : "clippy";
    return { ...cmd, cwd: root, argv: ["cargo", action] } satisfies Command;
  }
  if (name !== "rustfmt") return cmd;
  const { root } = yield* cargoProject(view, cwd);
  const formatter = yield* formatterSelection(view.snapshot, cwd, root);
  return { ...cmd, formatter };
});

export function warmBinaries(sandbox: SandboxService["Service"], project: Project, limits: Limits) {
  const warm = sandbox.prewarmBinary;
  if (!warm) return Effect.void;
  const { head, revision } = project;
  return Effect.forEach(
    candidates(head),
    (item) =>
      commandFor(head, item, revision.root, limits).pipe(
        Effect.flatMap((command) => warm(head.snapshot, command)),
        Effect.ignore,
      ),
    { concurrency: 4, discard: true },
  );
}
