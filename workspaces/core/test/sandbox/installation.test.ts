import { chmodSync } from "node:fs";
import { expect, test } from "bun:test";
import {
  mkdirSync,
  writeFileSync,
  symlinkSync,
  unlinkSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  readlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Deferred, Effect, Fiber, Tracer } from "effect";
import { compilerProjection } from "../../src/contracts/index.ts";
import { capture, captureGenerated } from "../../src/snapshot/index.ts";
import {
  SandboxService,
  SandboxLive,
  defaults,
  ChangedIdentityError,
} from "../../src/sandbox/index.ts";
import { freeze, rebase, stageInstallation } from "../../src/sandbox/installation.ts";
import { batchInstallations, pool } from "../../src/sandbox/mounts.ts";
import { temporary } from "../../src/sandbox/links.ts";

function setup() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "tenet-install-")));
  mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
  for (const tool of ["tsc", "oxfmt", "oxlint"])
    writeFileSync(join(root, "node_modules/.bin", tool), "#!/bin/sh\necho ok", { mode: 0o755 });
  writeFileSync(join(root, "node_modules/helper"), "original");
  symlinkSync("helper", join(root, "node_modules/link"));
  symlinkSync("node_modules", join(root, "alias"));
  mkdirSync(join(root, "more"));
  writeFileSync(join(root, ".gitignore"), "generated.ts\nnode_modules/\nalias\n");
  writeFileSync(join(root, "generated.ts"), "export {}");
  return root;
}
test("compiler projection, ordinary tools, checker, repeated prepares and aliases share one physical installation scan", async () => {
  const root = setup();
  const spans = new Map<string, number>();
  const tracer = Tracer.make({
    span(o) {
      spans.set(o.name, (spans.get(o.name) ?? 0) + 1);
      return Tracer.nativeTracer.span(o);
    },
  });
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const view = (yield* captureGenerated(yield* capture(root, null), ["generated.ts"])).head;
          const service = yield* SandboxService;
          const prepare = preparer(service, root, view);
          const [one] = yield* Effect.forEach(
            ["tsc", "oxlint", "oxfmt", "node", "tsc"],
            (name) => prepare(name),
            { concurrency: "unbounded" },
          );
          if (!one) throw new Error("missing compiler");
          expect((yield* prepare("tsc", "node_modules", "node_modules")).identity).toBe(
            one.identity,
          );
          expect((yield* prepare("tsc", "other")).identity).not.toBe(one.identity);
          expect(spans.get("tenet.sandbox.fingerprint")).toBe(1);
          expect(spans.has("tenet.sandbox.materialize")).toBe(false);
          expect(spans.has("tenet.sandbox.probe")).toBe(false);
          yield* prepare("tsc", "another", "more");
          expect(spans.get("tenet.sandbox.fingerprint")).toBe(2);
          unlinkSync(join(root, "alias"));
          symlinkSync("more", join(root, "alias"));
          expect(yield* Effect.flip(one.validate())).toBeInstanceOf(ChangedIdentityError);
          const before = yield* prepare("oxlint", "node_modules", "node_modules");
          writeFileSync(join(root, "node_modules/helper"), "new");
          expect(yield* Effect.flip(before.run())).toBeInstanceOf(ChangedIdentityError);
          expect(
            yield* Effect.flip(prepare("oxlint", "node_modules", "node_modules")),
          ).toBeInstanceOf(ChangedIdentityError);
        }),
      ).pipe(Effect.provide(SandboxLive), Effect.withTracer(tracer)),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("61 targets share one physical check per batch and a changed closing fence poisons all", async () => {
  const root = setup();
  let scans = 0;
  const tracer = Tracer.make({
    span(o) {
      if (o.name === "tenet.sandbox.physicalValidation") scans++;
      return Tracer.nativeTracer.span(o);
    },
  });
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const service = yield* SandboxService;
          const view = (yield* capture(root, null)).head;
          const commands = yield* batchInstallations(
            Effect.forEach(
              Array.from({ length: 61 }, (...[, i]) => String(i)),
              (arg) =>
                service.prepare(view, {
                  projectRoot: root,
                  cwd: ".",
                  files: [],
                  argv: ["tsc", arg],
                  limits: defaults,
                }),
            ),
          );
          expect(new Set(commands.map((c) => c.identity)).size).toBe(61);
          const validate = batchInstallations(Effect.forEach(commands, (c) => c.validate()));
          scans = 0;
          yield* validate;
          expect(scans).toBe(1);
          writeFileSync(join(root, "node_modules/helper"), "changed");
          expect(yield* Effect.flip(validate)).toBeInstanceOf(ChangedIdentityError);
          expect(scans).toBe(2);
          for (const cmd of commands)
            expect(yield* Effect.flip(cmd.validate())).toBeInstanceOf(ChangedIdentityError);
        }),
      ).pipe(Effect.provide(SandboxLive), Effect.withTracer(tracer)),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("fallback copy rebases redirects, omits volatile files and validates membership", async () => {
  const root = setup();
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const target = join(root, "node_modules");
          const scan = yield* freeze(root, target, true, yield* Effect.scope);
          const image = rebase(scan, { path: "vendor", target }).projection();
          const stage = yield* temporary();
          writeFileSync(join(target, ".eslintcache"), "");
          yield* stageInstallation(stage, image, false);
          expect(readlinkSync(join(stage, "vendor/link"))).toBe("helper");
          expect(yield* Effect.promise(() => Bun.file(join(stage, "vendor/link")).text())).toBe(
            "original",
          );
          writeFileSync(join(target, "added"), "");
          expect(yield* Effect.flip(scan.validate)).toBeInstanceOf(ChangedIdentityError);
        }),
      ),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function preparer(
  service: SandboxService["Service"],
  root: string,
  view: ReturnType<typeof compilerProjection>,
) {
  return (name: string, path = "./node_modules", target = "alias") => {
    const projected = name === "tsc" ? compilerProjection(view) : view;
    const entry = projected.file("generated.ts");
    return service.prepare(projected, {
      argv: [name],
      cwd: ".",
      limits: defaults,
      files: entry ? [{ path: "generated.ts", entry }] : [],
      projectRoot: root,
      readOnlyLinks: [{ path, target: join(root, target) }],
    });
  };
}

test("normalized duplicate mounts collapse, competing destinations and later installs fail closed", async () => {
  const root = setup();
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const service = yield* SandboxService;
          const view = (yield* capture(root, null)).head;
          const links = [
            { path: "vendor", target: join(root, "alias") },
            { path: "vendor/", target: join(root, "node_modules") },
          ];
          const plan = (readOnlyLinks: typeof links) =>
            service.prepare(view, {
              argv: ["node"],
              limits: defaults,
              projectRoot: root,
              cwd: "app",
              files: [],
              readOnlyLinks,
            });
          const one = yield* plan(links);
          expect((yield* plan(links.slice(0, 1))).identity).toBe(one.identity);
          for (const path of ["vendor", "vendor/sub", "../outside", "/absolute", "app"]) {
            const denied = yield* Effect.flip(
              plan([...links, { path, target: join(root, "more") }]),
            );
            expect(denied._tag).toBe("SandboxInvalidError");
          }
          mkdirSync(join(root, "app/node_modules"), { recursive: true });
          writeFileSync(join(root, "app/node_modules/new"), "installed");
          expect(yield* Effect.flip(one.validate())).toBeInstanceOf(ChangedIdentityError);
          expect(yield* Effect.flip(plan(links))).toBeInstanceOf(ChangedIdentityError);
        }),
      ).pipe(Effect.provide(SandboxLive)),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("scan identity binds file content, permissions, link targets and directory membership independently of lane count", async () => {
  const root = setup();
  try {
    const path = join(root, "node_modules");
    const scan = (count: number) =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            return (yield* freeze(root, path, true, yield* Effect.scope, count)).digest;
          }),
        ),
      );
    const first = await scan(1);
    expect(await scan(6)).toBe(first);
    writeFileSync(join(path, "helper"), "different");
    const edited = await scan(4);
    expect(edited).not.toBe(first);
    chmodSync(join(path, "helper"), 0o755);
    const mode = await scan(4);
    expect(mode).not.toBe(edited);
    unlinkSync(join(path, "link"));
    symlinkSync(".bin/tsc", join(path, "link"));
    const link = await scan(4);
    expect(link).not.toBe(mode);
    mkdirSync(join(path, "new"));
    expect(await scan(4)).not.toBe(link);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("cancelling the first prepare does not restart a shared physical scan", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scope = yield* Effect.scope;
        const cache = pool(scope);
        const root = yield* temporary();
        const target = join(root, "node_modules");
        mkdirSync(target);
        const started = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        let acquisitions = 0;
        const acquire = cache.scans(
          "installation",
          Effect.gen(function* () {
            acquisitions++;
            yield* Deferred.succeed(started, undefined);
            yield* Deferred.await(release);
            return yield* freeze(root, target, true, scope);
          }),
        );
        const first = yield* Effect.forkScoped(acquire);
        yield* Deferred.await(started);
        const next = yield* Effect.forkScoped(acquire, { startImmediately: true });
        yield* Fiber.interrupt(first);
        yield* Deferred.succeed(release, undefined);
        const scan = yield* Fiber.join(next);
        expect(yield* acquire).toBe(scan);
        expect(acquisitions).toBe(1);
      }),
    ),
  );
});
