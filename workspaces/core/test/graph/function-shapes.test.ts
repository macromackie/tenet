import { expect } from "bun:test";
import { effectTest } from "../fixture.ts";
import { graphOf } from "./fixture.ts";

effectTest("Effect methods own their generator inputs when the receiver is bound", function* () {
  const graph = yield* graphOf({
    "operations.ts": `
      import { Effect as Fx } from "effect";
      import { fnUntraced as wrap } from "effect/Effect";
      class Store {
        save = wrap({ self: this }, function* (path, text) {}, finalize);
        load = Fx.fn("read")({ self: this }, function* (path, fresh: boolean) {});
        append = Fx.fnUntraced(function* (this: Store, path, data) {}.bind(this));
        remove = Fx.fn("remove")((function* (path) {}).bind(this));
      }`,
  });
  const { value, gaps } = yield* graph.typescriptFacts("operations.ts");
  expect(gaps).toEqual([]);
  expect(
    value?.functions.map(({ name, form, owned, parameterCount }) => [
      name,
      form,
      owned,
      parameterCount,
    ]),
  ).toEqual([
    ["save", "Effect.fnUntraced", true, 2],
    ["load", "Effect.fn", true, 2],
    ["append", "Effect.fnUntraced", true, 2],
    ["remove", "Effect.fn", true, 1],
  ]);
});

effectTest(
  "unrelated callbacks and partial applications do not become owned Effect methods",
  function* () {
    const graph = yield* graphOf({
      "other.ts": `
      import { Effect } from "effect";
      class Store {
        other = Fake.fnUntraced({ self: this }, function* (x, y) {});
        callback = Effect.gen({ self: this }, function* () {});
        options = Effect.fnUntraced({ target: this }, function* (x, y) {});
        partial = Effect.fnUntraced(function* (x, y) {}.bind(this, "x"));
        foreign = Effect.fnUntraced(function* (x, y) {}.bind(other));
        mapped = list.map(function* (x, y) {}.bind(this));
        test(Effect) {
          const shadowed = Effect.fn("name")({ self: this }, function* (x, y) {});
        }
      }`,
    });
    const { value, gaps } = yield* graph.typescriptFacts("other.ts");
    expect(gaps).toEqual([]);
    expect(value?.functions.filter((fn) => fn.owned).map((fn) => fn.name)).toEqual(["test"]);
  },
);
