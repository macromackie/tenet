import { type Day, daysBetween } from "../dates.ts";
import type { Tool } from "../tools/read.ts";

/** Days a tool may be late before it costs anything. */
const GRACE_DAYS = 1;

/** What a tool that came back late costs. It is never more than the deposit, which is what the tool is worth to us. */
export function lateFeeCents(
  tool: Pick<Tool, "dailyLateFeeCents" | "depositCents">,
  dueOn: Day,
  returnedOn: Day,
): number {
  const daysLate = daysBetween(dueOn, returnedOn);
  if (daysLate <= GRACE_DAYS) return 0;
  return Math.min(daysLate * tool.dailyLateFeeCents, tool.depositCents);
}
