import type { Adapter } from "../diagnostics.ts";
import { messages } from "./cargo.ts";

export const clippy: Adapter = {
  argv: () => ["cargo", "clippy", "--message-format=json", "--", "-D", "warnings"],
  parse: messages,
};
