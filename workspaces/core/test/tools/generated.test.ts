import { expect } from "bun:test";
import { Effect, Tracer } from "effect";
import { SandboxLive } from "../../src/sandbox/index.ts";
import { fixture, inventory, config, memory, open, scenario, target, write } from "./probe.ts";

const script = '#!/bin/sh\nif [ "$1" = "--version" ]; then echo 1;exit 0;fi\n';
const files = {
  "tenet.toml": config("typescript@1") + '[roles]\ngenerated=["generated.ts"]',
  ".gitignore": "node_modules/\ngenerated.ts\n",
  "a.ts": 'import "./generated"',
  "tsconfig.json": "{}",
  "node_modules/.bin/tsc":
    script +
    'test -f generated.ts && grep -q good generated.ts || { echo "a.ts(1,1): error TS1000: missing"; exit 2; }',
  "node_modules/.bin/oxfmt":
    script + 'test ! -f generated.ts && ! echo "$@" | grep -q generated.ts',
  "node_modules/.bin/oxlint":
    script + 'test ! -f generated.ts && echo \'{"diagnostics":[],"number_of_files":1}\'',
};

scenario(
  "generated absence, appearance and edits change only compiler inputs, with no staging or preflight on a warm hit",
  function* () {
    const root = yield* fixture(files);
    const { store } = memory();
    const steps: string[] = [];
    const tracer = Tracer.make({
      span(o) {
        steps.push(o.name);
        return Tracer.nativeTracer.span(o);
      },
    });
    const check = Effect.fnUntraced(function* () {
      const probes = yield* open(yield* inventory(root), SandboxLive, store);
      const ids = ["tsc", "oxlint", "oxfmt"].map((tool) => target(probes, tool));
      const results = yield* Effect.forEach(ids, (id) => probes.await(id), {
        concurrency: "unbounded",
      });
      return { ids, results, states: results.map((s) => s.receipt.result) };
    }, Effect.withTracer(tracer));
    const absent = yield* check();
    expect(absent.states, JSON.stringify(absent.results.map((s) => s.receipt.gaps))).toEqual([
      "fail",
      "pass",
      "pass",
    ]);
    expect(steps.filter((name) => name === "tenet.sandbox.fingerprint")).toHaveLength(1);
    expect(steps.filter((name) => name === "tenet.sandbox.installation")).toHaveLength(1);
    steps.length = 0;
    const warm = yield* check();
    expect(warm.results.every((r) => r.hit)).toBe(true);
    for (const step of ["materialize", "installation", "probe", "execute"])
      expect(steps).not.toContain("tenet.sandbox." + step);
    write(root, "generated.ts", "good");
    const present = yield* check();
    expect(present.states).toEqual(["pass", "pass", "pass"]);
    expect(present.ids.slice(1)).toEqual(absent.ids.slice(1));
    expect(present.ids[0]).not.toBe(absent.ids[0]);
    write(root, "generated.ts", "bad");
    const changed = yield* check();
    expect(changed.states[0]).toBe("fail");
    expect(changed.ids[0]).not.toBe(present.ids[0]);
  },
);
