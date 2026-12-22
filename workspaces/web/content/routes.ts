import { Effect } from "effect";
import { architecture } from "./architecture.ts";
import { ask } from "./ask.ts";
import { check } from "./check.ts";
import { contracts } from "./contracts.ts";
import { quickstart } from "./quickstart.ts";
import { status } from "./status.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";
import { reference } from "../src/reference.ts";
import type { WebBuildError } from "../src/errors.ts";
import type { Page } from "../src/render.ts";
import { renderTerminal } from "../src/terminal.ts";

const home = Effect.fn("tenet.web.home")(function* (walk: Walkthrough) {
  return `<h1>Code review for <em>your repository’s rules</em></h1><p>Tenet uses AI and your project’s tools to check changes against Markdown contracts and built-in rules. You make the edits.</p>${yield* renderTerminal(Object.values(walk.scenes))}<nav class="actions"><a href="/quickstart">Get started <span aria-hidden="true">→</span></a><a href="/reference">See all commands</a></nav>`;
});

export const routes = Effect.fn("tenet.web.routes")(function* (
  walk: Walkthrough,
): Effect.fn.Return<Page[], WebBuildError> {
  return [
    { path: "/", title: "Code review for your repository’s rules", body: yield* home(walk) },
    { path: "/quickstart", title: "Quickstart", body: quickstart(walk) },
    { path: "/contracts", title: "Contracts", body: contracts() },
    { path: "/status", title: "Status", body: status(walk) },
    { path: "/check", title: "Check", body: check(walk) },
    { path: "/ask", title: "Ask", body: ask(walk) },
    { path: "/architecture", title: "Architecture", body: architecture() },
    { path: "/reference", title: "Reference", body: yield* reference() },
  ];
});
