import { implementationDigest } from "./implementation.ts" with { type: "macro" };
import { fingerprint } from "../snapshot/index.ts";
import type * as C from "../contracts/index.ts";

export const implementation = fingerprint(["implementation/2", implementationDigest()]);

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
  for (const rule of rules) Object.freeze(rule);
  return Object.freeze({
    id,
    rules: Object.freeze(rules),
    digest: fingerprint(["pack/2", implementation, id, rules]),
  });
}

export const standards: readonly C.Standard[] = Object.freeze([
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
      ["canonical-examples", "contract", "Validate each nominated canonical example."],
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
    "universal@2",
    [
      ["folder-dag", "repository", "Break runtime cycles between sibling folders."],
      ["public-entries", "repository", "Import through the target folder's public entry."],
      [
        "zero-junk",
        "repository",
        "Keep production files reachable, runtime dependencies used and exports consumed.",
      ],
      [
        "hazard-discovery",
        "repository",
        "Quarantine raw SQL, child processes and eval in declared hazard owners.",
      ],
      [
        "verifiable-enforcement",
        "contract",
        "Back each enforcement claim with a verifiable checker.",
      ],
      [
        "canonical-example-coverage",
        "contract",
        "Nominate a canonical example for each nontrivial production scope.",
      ],
    ],
    [],
  ),
  standard(
    "typescript@2",
    [
      ["named-arguments", "file", "Group independent inputs in one named object parameter."],
      ["named-options", "file", "Pass flags as named options in an object parameter."],
      [
        "function-form",
        "file",
        "Use named function declarations for ordinary functions and Effect.fn for Effect operations.",
      ],
      ["filename-grammar", "file", "Use kebab-case for source files and directories."],
      [
        "assertion-containment",
        "file",
        "Validate unknown values before use and contain unchecked assertions.",
      ],
      ["typed-failures", "file", "Branch on typed failures or stable error codes."],
    ],
    [],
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
]);
