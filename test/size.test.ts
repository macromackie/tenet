import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";

// The first Tenet grew by two thirds in a week, one reasonable fix at a time. Make room before adding more.
test("Tenet stays small enough to read in one sitting", () => {
  const source = join(import.meta.dirname, "../src");
  const lines = readdirSync(source).map(
    (file) => readFileSync(join(source, file), "utf8").split("\n").length - 1,
  );
  expect(lines.reduce((sum, each) => sum + each, 0)).toBeLessThan(3_700);
});
