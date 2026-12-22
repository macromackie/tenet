import type { Exit } from "@tenet/core/cli";

export type Invocation = {
  argv: readonly string[];
  expectedExit: Exit;
  effect: "none" | "history" | "adoption";
  mode?: "binary";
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

export const examples = {
  version: invocation(["--version"]),
  preview: invocation(["sync", "--dry-run"]),
  previewJson: invocation(["sync", "--dry-run", "--json"]),
  adopt: invocation(["sync"], 0, "adoption"),
  status: invocation(["status", mail]),
  placement: invocation(["status", mail, "--json"]),
  failure: invocation(["check"], 1, "history"),
  success: invocation(["check"], 0, "history"),
  audit: invocation(["check", "--all", "--json"], 0, "history"),
  fresh: invocation(["check", "--fresh", "--json"], 0, "history"),
  pullRequest: invocation(["check", "--base", "origin/main", "--json"], 0, "history"),
};

export function command({ argv }: Invocation) {
  return ["tenet", ...argv.map((arg) => (/\s/.test(arg) ? JSON.stringify(arg) : arg))].join(" ");
}

export type Scene = { note: string; command: string; output: string };
export type Walkthrough = {
  preview: string;
  adopt: string;
  existing: string;
  gap: string;
  summary: string;
  reply: string;
  followUp: Scene;
  scenes: { plan: Scene; failure: Scene; inspect: Scene; fix: Scene; replay: Scene };
};
