// Both the deployed site and a local preview use the files in dist.
import { copyFileSync, cpSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { highlightMarkdown } from "../design/ui/markdown.ts";
import rule from "./site/only-the-queue-retries.md" with { type: "text" };

const web = import.meta.dir;
const ui = join(web, "../design/ui");
const dist = join(web, "dist");
rmSync(dist, { recursive: true, force: true });
cpSync(join(web, "public"), dist, { recursive: true });
copyFileSync(join(ui, "fonts/OFL.txt"), join(dist, "font-license.txt"));
copyFileSync(join(web, "../../node_modules/@ui-sdk/core/LICENSE"), join(dist, "ui-sdk-license.txt"));

const { outputs } = await Bun.build({
  entrypoints: [join(web, "site/style.css"), join(web, "site/terminal.js"), join(ui, "controls.js")],
  outdir: dist,
  naming: "[name]-[hash].[ext]",
  loader: { ".woff2": "copy" },
  target: "browser",
  minify: true,
  banner: "/*! UI SDK (Apache-2.0) · /ui-sdk-license.txt */",
});

const assets = outputs.map((file) => `/${basename(file.path)}`);
const headers = assets.map((url) => `${url}\n  Cache-Control: public, max-age=31536000, immutable\n`);
await Bun.write(join(dist, "_headers"), headers.join("\n"));

function asset(name: string) {
  const url = assets.find((path) => path.startsWith(`/${name}-`));
  if (!url) throw new Error(`Missing website asset: ${name}`);
  return url;
}

const fonts = assets
  .filter((url) => url.endsWith(".woff2"))
  .map((url) => `<link rel="preload" href="${url}" as="font" type="font/woff2" crossorigin />`)
  .join("\n    ");

const markdown = await highlightMarkdown(rule);
const contract = `<div class="contract"><div class="filename">.contracts/only-the-queue-retries.md</div>${markdown}</div>`;

const topics = {
  start: "Get started",
  contracts: "Contracts",
  "how-it-works": "How it works",
  commands: "Commands",
};

function navigation(page: string) {
  const links = Object.entries(topics).map(
    ([path, label]) => `<a href="/${path}"${page === path ? ' aria-current="page"' : ""}>${label}</a>`,
  );
  return `<nav class="topics" aria-label="Documentation">${links.join("")}</nav>`;
}

async function render(page: string, title: string) {
  const content = await Bun.file(join(web, "site", `${page}.html`)).text();
  const home = page === "index";
  await Bun.write(
    join(dist, `${page}.html`),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title} · Tenet</title>
    <meta name="description" content="Write your repository’s rules in Markdown. Tenet checks your diff against them and tells you or your coding agent what needs to change." />
    <link rel="icon" href="/favicon.svg" />
    ${fonts}
    <link rel="stylesheet" href="${asset("style")}" />
    <script type="module">
      import "${asset("controls")}";
      ${home ? `import "${asset("terminal")}";` : ""}
    </script>
  </head>
  <body class="${home ? "home" : "docs"}">
    <a class="skip" href="#content">Skip to content</a>
    <header>
      <div>
        <a class="wordmark" href="/">tenet</a>
        <nav aria-label="Main">
          <a href="/start">Docs</a>
          <a href="https://github.com/macromackie/tenet">GitHub ↗</a>
        </nav>
      </div>
    </header>
    ${home ? "" : navigation(page)}
    <main id="content">${content.replace("<!-- mail contract -->", () => contract)}</main>
  </body>
</html>
`,
  );
}

await render("index", "Code review for your repo’s rules");
for (const [page, title] of Object.entries(topics)) await render(page, title);
await render("404", "Page not found");
