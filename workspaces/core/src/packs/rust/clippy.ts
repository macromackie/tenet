import type { Adapter } from "../diagnostics.ts";
import { messages, workspaceFlags } from "./cargo.ts";

export const clippy: Adapter = {
  argv: () => ["cargo", "clippy", ...workspaceFlags, "--", "-D", "warnings"],
  parse: messages,
};
