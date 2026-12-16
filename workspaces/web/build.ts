import { readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { Effect, Metric } from "effect";
import { attempt, expectThat, failure, WebBuildError } from "./src/errors.ts";
import { render } from "./src/render.ts";
import { routes } from "./content/routes.ts";
import { isolated, walkthrough } from "./src/walkthrough/index.ts";

const dist = resolve(import.meta.dir, "dist");
const siteBytes = Metric.gauge("tenet.web.site.bytes");

const playback = Effect.fn("tenet.web.playback")(function* () {
  const bundle = yield* Effect.tryPromise({
    try: () =>
      Bun.build({
        entrypoints: [join(import.meta.dir, "src/playback.ts")],
        target: "browser",
        minify: true,
        throw: false,
        metafile: true,
      }),
    catch: failure("Bundle playback"),
  });
  if (!bundle.success) return yield* new WebBuildError({ message: bundle.logs.join("\n") });
  const [script] = bundle.outputs;
  const inputs = Object.values(bundle.metafile?.inputs ?? {});
  yield* expectThat(
    inputs.length === 1 && inputs[0]?.imports.length === 0,
    "Playback must have zero dependencies",
  );
  if (!script || !script.size || script.size >= 2048 || bundle.outputs.length !== 1) {
    return yield* new WebBuildError({ message: "Expected standalone playback.js below 2 KiB" });
  }
  return script;
});

type Asset = { path: string; content: Blob };

const write = Effect.fn("tenet.web.write")(function* ({ path, content }: Asset) {
  return yield* Effect.tryPromise({
    try: () => Bun.write(join(dist, path), content),
    catch: failure(`Write ${path}`),
  });
});

const build = Effect.fn("tenet.web.build")(function* () {
  const walk = yield* isolated(walkthrough());
  const pages = yield* routes(walk);
  const script = yield* playback();
  const files: Asset[] = [{ path: "playback.js", content: script }];
  for (const page of pages) {
    const html = yield* render(page, pages);
    files.push({ path: join(page.path, "index.html"), content: new Blob([html]) });
  }
  for (const path of ["style.css", "favicon.svg"]) {
    const content = yield* attempt(
      `Read ${path}`,
      () => new Blob([readFileSync(resolve(import.meta.dir, "public", path))]),
    );
    files.push({ path, content });
  }
  const bytes = files.reduce((sum, file) => sum + file.content.size, 0);
  yield* expectThat(bytes < 30 * 1024, `Expected site below 30 KiB, got ${bytes} bytes`);
  yield* attempt("Clean dist", () => rmSync(dist, { recursive: true, force: true }));
  yield* Effect.forEach(files, write, { discard: true });
  yield* Metric.update(siteBytes, bytes);
  yield* Effect.logDebug("Built documentation", {
    pages: pages.length,
    bytes,
    playbackBytes: script.size,
  });
});

await Effect.runPromise(build());
