import { implementationDigest } from "./implementation.ts" with { type: "macro" };
import { packDigest } from "./digest.ts";
import type * as C from "../contracts/index.ts";

const implementation = implementationDigest();

type Specification = [string, C.Rule["domain"], string];

function standard(id: C.PackId, embedded: Specification[], tools: C.Tool[]): C.Standard {
  const rules: C.Rule[] = [];
  for (const [name, domain, text] of embedded) {
    rules.push({ clause: id + "#" + name, domain, scope: domain, text, tool: null });
  }
  for (const tool of tools) {
    rules.push({
      clause: id + "#" + tool,
      domain: "package",
      scope: "package",
      text: "Pass the package's " + tool + " check without modifying sources.",
      tool,
    });
  }
  return { id, rules, digest: packDigest(implementation, JSON.stringify({ id, rules })) };
}

export const standards: readonly C.Standard[] = [
  standard(
    "universal@1",
    [
      [
        "module-dag",
        "repository",
        "Import only declared dependencies through their public entries and keep modules acyclic.",
      ],
      ["acyclic-components", "component", "Break runtime import cycles, including self-imports."],
      ["file-ceiling", "file", "Keep production sources at or below 300 lines."],
      ["function-ceiling", "symbol", "Keep functions and methods at or below 50 lines."],
      [
        "hazard-containment",
        "repository",
        "Declare each marked hazard and isolate it behind one safe entry.",
      ],
      [
        "canonical-examples",
        "contract",
        "Nominate a safe, valid example with public exports inside the contract scope.",
      ],
      ["no-orphan-helpers", "repository", "Place helpers and types with their owning module."],
      [
        "policy-authority",
        "repository",
        "Restore the base guarantee or record a decision from the base owner and migrate all projections and checks.",
      ],
    ],
    [],
  ),
  standard(
    "typescript@1",
    [
      [
        "explicit-exports",
        "file",
        "Name public exports explicitly at package and module boundaries.",
      ],
      [
        "strict-tsconfig",
        "package",
        "Enable strict and noUncheckedIndexedAccess in tsconfig.json.",
      ],
    ],
    ["oxlint", "oxfmt", "tsc"],
  ),
  standard(
    "python@1",
    [
      [
        "package-boundaries",
        "file",
        "Keep relative and private imports inside their Python package.",
      ],
    ],
    ["ruff", "ty"],
  ),
  standard(
    "rust@1",
    [["unsafe-containment", "file", "Restrict unsafe blocks and functions to declared hazards."]],
    ["clippy", "rustfmt", "cargo"],
  ),
];
