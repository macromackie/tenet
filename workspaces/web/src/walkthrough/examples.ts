import type { Exit } from "@tenet/core/cli";

export type Invocation = {
  argv: readonly string[];
  expectedExit: Exit;
  stdin?: string;
  effect: "none" | "history" | "adoption";
};

export const mail = "src/providers/mail.ts";
export const orphan = "src/shared/retry.ts";
export const sibling = "src/providers/retry.ts";
export const manifest = '{"name":"mailer"}';
export const retry = "export function retry() { return true; }";
export const provider = `import { retry } from "../shared/retry.ts";
export function mail() { return retry(); }`;
export const corrected = provider.replace("../shared/", "./");
export const question = "Could retry live beside mail?";

export function invocation(
  argv: readonly string[],
  expectedExit: Exit = 0,
  effect: Invocation["effect"] = "none",
): Invocation {
  return { argv, expectedExit, effect };
}

export const ceilings = ["universal@1#file-ceiling", "universal@1#function-ceiling"];
export const edits = JSON.stringify([{ path: "draft.ts", text: "export const ready = true;" }]);
const gate = ["check", "--all", "--mechanical", "--clause", ceilings.join(","), "--json"];

export const examples = {
  size: invocation(gate, 0, "history"),
  file: invocation([...gate, "--overlay", "@../edits.json"], 0, "history"),
  stdin: { ...invocation([...gate, "--overlay", "-"], 0, "history"), stdin: edits },
  preview: invocation(["sync", "--dry-run"]),
  adopt: invocation(["sync"], 0, "adoption"),
  status: invocation(["status", mail]),
  failure: invocation(["check"], 1, "history"),
  ask: invocation(["ask", "$finding"]),
  alternative: invocation(["ask", "$finding", question]),
  reshape: invocation(["check", "--all", "--reshape"], 1),
  success: invocation(["check"], 0, "history"),
  offline: invocation(["check", "--all", "--mechanical", "--json"], 0, "history"),
  previewJson: invocation(["sync", "--dry-run", "--json"]),
  strictText: invocation(["status", "--strict"], 1),
  head: invocation(["check", "--all", "--mechanical", "--head-only"], 2, "history"),
  replay: invocation(["status", "--run", "$run", "--json", "--no-replay-exit"]),
  strict: invocation(["status", "--strict", "--json"], 1),
  version: invocation(["--version"]),
};

export function command({ argv }: Invocation) {
  return ["tenet", ...argv.map((arg) => (/[$\s]/.test(arg) ? JSON.stringify(arg) : arg))].join(" ");
}

export type Scene = { note: string; command: string; output: string };
export type Walkthrough = {
  preview: string;
  adopt: string;
  scenes: readonly [Scene, Scene, Scene, Scene, Scene];
  existing: string;
};
