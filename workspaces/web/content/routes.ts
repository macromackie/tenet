import { Effect } from "effect";
import { architecture } from "./architecture.ts";
import { ask } from "./ask.ts";
import { check } from "./check.ts";
import { contracts } from "./contracts.ts";
import { quickstart } from "./quickstart.ts";
import { status } from "./status.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";
import { reference } from "../src/reference.ts";
import type { Page } from "../src/render.ts";
import { renderTerminal } from "../src/terminal.ts";

const home = Effect.fn("tenet.web.home")(function* (walk: Walkthrough) {
  return `<h1>Check the change. <em>Keep the intent.</em></h1>
    <p>An AI linter for your repository’s rules. Fast workers review changes in parallel and report pass, fail or inconclusive. You make the fixes.</p>
    ${yield* renderTerminal(Object.values(walk.scenes))}
    <nav class="actions"><a href="/quickstart">Get started <span aria-hidden="true">→</span></a>
    <a href="/reference">See all commands</a></nav>`;
});

export const routes = Effect.fn("tenet.web.routes")(function* (
  walk: Walkthrough,
): Effect.fn.Return<Page[]> {
  return [
    { path: "/", title: "Check the change. Keep the intent.", body: yield* home(walk) },
    { path: "/quickstart", title: "Quickstart", body: quickstart(walk) },
    { path: "/contracts", title: "Contracts", body: contracts() },
    { path: "/status", title: "Status", body: status(walk) },
    { path: "/check", title: "Check", body: check(walk) },
    { path: "/ask", title: "Ask", body: ask(walk) },
    { path: "/architecture", title: "Architecture", body: architecture() },
    { path: "/reference", title: "Reference", body: yield* reference() },
  ];
});
