import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { commands, exits, globals, parse } from "@tenet/core/cli";
import { Candidate, invocation, walkthrough } from "../src/walkthrough/index.ts";
import { escape, render } from "../src/render.ts";
import { routes } from "../content/routes.ts";
import { renderTerminal } from "../src/terminal.ts";

const dist = resolve(import.meta.dir, "../dist");
const paths = [
  "/",
  "/quickstart",
  "/contracts",
  "/status",
  "/check",
  "/ask",
  "/architecture",
  "/reference",
];
const assets = ["/style.css", "/favicon.svg", "/playback.js"];

function html(path: string) {
  return readFileSync(join(dist, path, "index.html"), "utf8");
}

function inventory() {
  const files = Array.from(new Bun.Glob("**/*").scanSync({ cwd: dist, dot: true }));
  const expected = paths.map((route) => join(route, "index.html")).concat(assets);
  assert.deepEqual(files.sort(), expected.map((path) => path.slice(1)).sort());
  const js = Bun.file(join(dist, "playback.js"));
  assert(js.size > 0 && js.size < 2048);
  const bytes = files.reduce((sum, path) => sum + Bun.file(join(dist, path)).size, 0);
  assert(bytes < 30 * 1024, `Site weighs ${bytes} bytes`);
  for (const name of ["style.css", "favicon.svg"]) {
    const asset = readFileSync(join(dist, name), "utf8");
    assert.equal(asset, readFileSync(join(dist, "../public", name), "utf8"));
    assert.doesNotMatch(asset, /@import|url\(|<script/);
  }
}

function links(path: string, source: string) {
  const destinations: string[] = [];
  const base = "https://docs.invalid";
  new HTMLRewriter()
    .on("[href], [src]", {
      element(node) {
        const url = new URL(
          node.getAttribute("href") ?? node.getAttribute("src") ?? "",
          base + path,
        );
        assert.equal(url.origin, base);
        if (assets.includes(url.pathname)) return;
        assert(paths.includes(url.pathname), url.href);
        if (url.hash)
          assert(html(url.pathname).includes('id="' + url.hash.slice(1) + '"'), url.href);
        destinations.push(url.pathname);
      },
    })
    .transform(source);
  return destinations;
}

function snippets(source: string, executed: Set<string>) {
  const usage = new Set(commands.map((spec) => "tenet " + spec.usage));
  for (const { replyUsage } of commands) if (replyUsage) usage.add("tenet " + replyUsage);
  const text = source
    .replaceAll(/<[^>]*>/g, "\n")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
  for (const line of text.split(/[\n`]/)) {
    const match = /^(?:\$ )?(?:\.\/workspaces\/core\/bin\/)?(tenet(?:\s+.*)?)$/.exec(line.trim());
    if (match?.[1] && !usage.has(match[1]))
      assert(executed.has(match[1]), "Unverified command: " + match[1]);
  }
}

function readmeExamples() {
  const readme = readFileSync(resolve(import.meta.dir, "../../../README.md"), "utf8");
  for (const [, shell] of readme.matchAll(/```sh\n([\s\S]*?)```/gu)) {
    for (const line of shell?.split("\n") ?? []) {
      if (!line.startsWith("tenet ")) continue;
      const args = Array.from(
        line.slice(6).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/gu),
        (arg) => arg[1] ?? arg[2] ?? arg[0],
      );
      Effect.runSync(parse(args));
    }
  }
}

function reference() {
  const page = html("/reference");
  const tags = {
    check: "tenet.check/3",
    ask: "tenet.ask/2",
    status: "tenet.status/3",
    sync: "tenet.sync/3",
  };
  assert(page.includes("tenet.error/1"));
  for (const { name, usage, replyUsage, options, description, formats } of commands) {
    const section = page.split('<section id="' + name + '">')[1]?.split("</section>")[0];
    assert(section);
    assert(section.includes(escape("tenet " + usage)));
    if (replyUsage) assert(section.includes(escape("tenet " + replyUsage)));
    assert(section.includes(escape(description)));
    for (const option of options) assert(section.includes(escape(option.description)));
    assert(section.includes(formats.join(", ")));
    assert(section.includes(tags[name]));
  }
  for (const { code, description } of exits) {
    assert(page.includes(`<code>${code}</code>`));
    assert(page.includes(escape(description)));
  }
  for (const alias of [...globals.help, ...globals.version]) assert(page.includes(alias));
}

function* escaping() {
  const value = `</code><script>"x" & 'y'</script>`;
  const terminal = yield* renderTerminal([{ command: value, note: value, output: value }]);
  assert(!terminal.includes("<script>"));
  const escaped = "&lt;/code&gt;&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;";
  assert.equal(terminal.split(escaped).length, 4);
}

export function* site() {
  const project = yield* Candidate;
  inventory();
  const walk = yield* walkthrough();
  yield* project.run(invocation([]));
  const pages = yield* routes(walk);
  const graph = new Map<string, string[]>();
  for (const page of pages) {
    const source = html(page.path);
    assert.equal(source, yield* render(page, pages), "Stale page " + page.path);
    graph.set(page.path, links(page.path, source));
    snippets(source, project.executed);
    assert.doesNotMatch(
      source,
      /\/Users\/|\/private\/|\.tenet\/v2\/(?:runs|objects|sessions)|b3:[0-9a-f]{64}/,
    );
  }
  const reachable = new Set(["/"]);
  for (const path of reachable) for (const link of graph.get(path) ?? []) reachable.add(link);
  assert.deepEqual(reachable, new Set(paths));
  assert(html("/").includes("<details open>"));
  assert(html("/").includes('<script defer src="/playback.js">'));
  readmeExamples();
  reference();
  yield* escaping();
}
