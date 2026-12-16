import { Effect, Schema } from "effect";
import { failure } from "./errors.ts";

export function escape(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function block(text: string) {
  return `<pre><code>${escape(text)}</code></pre>`;
}

export function sample(command: string, output: string) {
  return `<pre><code><strong>${escape(command)}</strong>\n${escape(output)}</code></pre>`;
}

export type Page = { path: string; title: string; body: string };

const publicHtml = Schema.String.check(
  Schema.makeFilter((html) => {
    if (
      /\/Users\/|\/private\/|\.tenet\/v2\/(?:runs|objects|sessions)|b3:[0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/.test(
        html,
      )
    )
      return "Page contains a private path or run identifier";
    return true;
  }),
);

export const render = Effect.fn("tenet.web.render")(function (page: Page, pages: readonly Page[]) {
  const home = page.path === "/";
  const nav = pages
    .filter(({ path }) => path !== "/")
    .map(
      ({ path, title }) =>
        `<a href="${path}"${path === page.path ? ' aria-current="page"' : ""}>${escape(title)}</a>`,
    );
  const content = home
    ? page.body
    : `<nav class="topics" aria-label="Topics">${nav.join("")}</nav>
    <article><h1>${escape(page.title)}</h1>${page.body}
    ${page.path === "/reference" ? "" : '<footer><a href="/reference">Command reference →</a></footer>'}</article>`;
  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(page.title)} · Tenet</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
${home ? '<script defer src="/playback.js"></script>' : ""}
</head><body>
<header><a class="logo" href="/"><img width="28" height="28" src="/favicon.svg" alt="">Tenet</a>
<nav aria-label="Main"><a href="/quickstart">Quickstart</a><a href="/reference">Reference</a></nav></header>
<main class="${home ? "home" : "docs"}">${content}</main>
</body></html>`;
  return Schema.encodeEffect(publicHtml)(html).pipe(
    Effect.mapError(failure("Render " + page.path)),
  );
});
