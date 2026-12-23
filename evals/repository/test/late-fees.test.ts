import { expect, test } from "bun:test";
import { lateFeeCents } from "../src/loans/late-fees.ts";

const drill = { dailyLateFeeCents: 250, depositCents: 2000 };

test("a tool that is back on time costs nothing", () => {
  expect(lateFeeCents(drill, "2025-03-09", "2025-03-09")).toBe(0);
});

test("one day late is forgiven, and two days are both charged", () => {
  expect(lateFeeCents(drill, "2025-03-09", "2025-03-10")).toBe(0);
  expect(lateFeeCents(drill, "2025-03-09", "2025-03-11")).toBe(500);
});

test("the fee stops at the deposit", () => {
  expect(lateFeeCents(drill, "2025-03-09", "2025-06-01")).toBe(2000);
});
