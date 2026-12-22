import { implementationInventory } from "./implementation.ts" with { type: "macro" };
import { fingerprint } from "../snapshot/index.ts";
import type * as C from "../contracts/index.ts";

import type { Rules, Builtin } from "./inspection.ts";
import type { Adapter } from "./diagnostics.ts";
import { universal3 } from "./universal/automation.ts";
import { universal1, universal2 } from "./universal/rules.ts";
import { typescript1, typescript2, adapters as ts } from "./typescript/rules.ts";
import { python1, adapters as python } from "./python/rules.ts";
import { rust1, adapters as rust } from "./rust/rules.ts";

const inventory = implementationInventory();
export const implementation = fingerprint(["implementation/2", inventory.shared]);
export const familySources = inventory.files;
export const adapters: Record<C.Tool, Adapter> = {
  oxlint: ts.oxlint,
  oxfmt: ts.oxfmt,
  tsc: ts.tsc,
  ruff: python.ruff,
  ty: python.ty,
  clippy: rust.clippy,
  rustfmt: rust.rustfmt,
  cargo: rust.cargo,
};
type Registered = Builtin & { rule: C.Rule };
const dispatch = new Map<string, Registered>();
export const checks: ReadonlyMap<string, Registered> = dispatch;

type Pack = { id: C.Standard["id"]; rules: Rules; native?: Partial<typeof adapters> };
function standard({ id, rules: definitions, native }: Pack): C.Standard {
  const rules: C.Rule[] = [];
  const modes = [];
  for (const [name, [domain, text, check]] of Object.entries(definitions)) {
    const clause = id + "#" + name;
    const rule = { clause, domain, scope: domain, text, tool: null };
    if (check === "semantic") {
      rules.push({ ...rule, binding: check });
      continue;
    }
    const builtin: Builtin = typeof check === "function" ? { inspect: check } : check;
    dispatch.set(clause, Object.freeze({ ...builtin, rule }));
    rules.push(rule);
    modes.push([clause, builtin.mode ?? "regression", !!builtin.paired, builtin.example !== false]);
  }
  for (const tool in native) {
    if (!isTool(tool)) continue;
    rules.push({
      clause: id + "#" + tool,
      domain: "package",
      scope: "package",
      text: "Pass the package's " + tool + " check without modifying sources.",
      tool,
    });
  }
  for (const rule of rules) Object.freeze(rule);
  const metadata = fingerprint(["metadata/1", id, rules, modes]);
  const digest = fingerprint(["pack/3", metadata, implementation]);
  return Object.freeze({ id, rules: Object.freeze(rules), digest });
}

function isTool(name: string): name is C.Tool {
  return Object.hasOwn(adapters, name);
}

export const standards = Object.freeze([
  standard({ id: "universal@1", rules: universal1 }),
  standard({ id: "typescript@1", rules: typescript1, native: ts }),
  standard({ id: "universal@2", rules: universal2 }),
  standard({ id: "universal@3", rules: universal3 }),
  standard({ id: "typescript@2", rules: typescript2 }),
  standard({ id: "python@1", rules: python1, native: python }),
  standard({ id: "rust@1", rules: rust1, native: rust }),
]);
