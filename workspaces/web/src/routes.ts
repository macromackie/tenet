import { Effect } from "effect";
import { architecture } from "../content/architecture.ts";
import { ask } from "../content/ask.ts";
import { check } from "../content/check.ts";
import { contracts } from "../content/contracts.ts";
import { quickstart } from "../content/quickstart.ts";
import { status } from "../content/status.ts";
import type { Walkthrough } from "./walkthrough/index.ts";
import { reference } from "./reference.ts";
import type { Page } from "./render.ts";
import { renderTerminal } from "./terminal.ts";

const home = Effect.fn("tenet.web.home")(function* (walk: Walkthrough) {
  return `<h1>Check the change. <em>Keep the intent.</em></h1>
    <p>A semantic linter and PR reviewer for coding agents.</p>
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
