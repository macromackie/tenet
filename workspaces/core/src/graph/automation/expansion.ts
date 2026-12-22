import type { Command } from "./shell-commands.ts";
import type { Branch } from "./shell-branches.ts";

export type Call = { key: string | undefined; cmd: Command };
type Graph = {
  commands: Map<string, Command[]>;
  invocations(cmd: Command): Call[];
};
type Route = {
  env: Record<string, string>;
  branches: readonly Branch[];
  trace: string[];
  stack: Set<string>;
  scheduled: Set<string>;
  caller?: Command;
};
type Leaf = Command & { trace: string[]; branches: readonly Branch[] };
type Options = { skip: (cmd: Command) => boolean; gap: (reason: string) => void; root?: string };
function selected(branch: Branch, env: Route["env"]) {
  if (!branch.selector) return true;
  const variable = /^\$\{?(\w+)\}?$/u.exec(branch.selector);
  const value = variable?.[1] ? env[variable[1]] : branch.selector;
  if (typeof value !== "string" || value.includes("$")) return true;
  for (const [i, patterns] of branch.patterns.entries()) {
    if (patterns.some((p) => p === "*" || p === value)) return i + 1 === branch.arm;
    if (patterns.some((p) => /[^\w.:-]/u.test(p))) return true;
  }
  return false;
}

function interpolate(command: Command, env: Route["env"]) {
  const argv = command.argv.map((word) =>
    word.replace(/\$(?:\{(\w+)\}|(\w+))/gu, (match, braced: string, plain: string) => {
      const key = braced ?? plain;
      return Object.hasOwn(env, key) ? (env[key] ?? match) : match;
    }),
  );
  return { ...command, argv };
}

function describe(cmd: Command) {
  return cmd.at.path + ":" + cmd.at.line + " " + cmd.argv.join(" ");
}

class Expansion {
  readonly leaves: Leaf[] = [];
  private remaining = 32768;
  private serial = 0;
  constructor(
    private graph: Graph,
    private options: Options,
  ) {}

  private exhausted(depth: number, conditions: number) {
    return --this.remaining < 0 || depth > 64 || conditions > 128;
  }

  visit(commands: Command[], route: Route) {
    const scope = ++this.serial;
    for (const command of commands) {
      if (this.remaining < 0) return;
      const env = { ...route.env, ...command.env };
      const local = command.branches ?? [];
      if (!local.every((b) => selected(b, env))) continue;
      const branches = route.branches.concat(local.map((b) => ({ ...b, id: scope + "/" + b.id })));
      // One mise invocation shares dependencies across all selectors. A nested run starts a new schedule.
      const scheduled = command.dependency ? route.scheduled : new Set<string>();
      for (const call of this.graph.invocations(interpolate(command, env))) {
        if (this.exhausted(route.stack.size, branches.length)) {
          this.options.gap(command.at.path + ": task expansion limit");
          return;
        }
        if (!this.options.skip(call.cmd)) this.follow(call, { ...route, scheduled, branches, env });
      }
    }
  }

  private invalid({ cmd, key }: Call, stack: Set<string>) {
    const mise = cmd.argv[0] === "mise" && cmd.argv[1] === "run";
    if (!key && mise) {
      this.options.gap(describe(cmd) + " unresolved mise task in " + cmd.cwd);
      return true;
    }
    if (key && stack.has(key)) {
      this.options.gap(cmd.at.path + ": recursive task " + key);
      return true;
    }
    return false;
  }

  private commands(key?: string) {
    return key ? (this.graph.commands.get(key) ?? []) : [];
  }
  private follow(call: Call, route: Route) {
    const { cmd, key } = call;
    const { stack, scheduled, branches } = route;
    if (this.invalid(call, stack)) return;
    const mise = cmd.argv[0] === "mise";
    const trace = [...route.trace, describe(cmd)];
    const caller = route.caller ?? cmd;
    const nested = this.commands(key);
    if (!key || !nested.length) {
      this.leaves.push({
        ...cmd,
        ...(caller.context && { context: caller.context, at: caller.at }),
        trace,
        branches,
      });
      return;
    }
    if (mise && scheduled.has(key)) return;
    if (mise) scheduled.add(key);
    const env = argumentsFor(cmd, key, route.env);
    this.visit(nested, { ...route, env, trace, caller, stack: new Set([...stack, key]) });
  }
}

export function expansion(graph: Graph) {
  return (commands: Command[], options: Options) => {
    const expansion = new Expansion(graph, options);
    expansion.visit(commands, {
      env: {},
      trace: [],
      branches: [],
      stack: new Set(options.root ? [options.root] : []),
      scheduled: new Set(),
    });
    return expansion.leaves;
  };
}

function argumentsFor(cmd: Command, key: string, prior: Route["env"]) {
  const index = cmd.argv.indexOf(key);
  if (index < 0) return prior;
  const env = { ...prior };
  cmd.argv.slice(index + 1).forEach((v, i) => {
    env[String(i + 1)] = v;
  });
  return env;
}
