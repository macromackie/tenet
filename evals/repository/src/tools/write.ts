import { type Actor, assertManager, assertStaff } from "../access.ts";
import { recordAudit } from "../audit.ts";
import { transaction } from "../db.ts";
import { loadTool, type Tool, type ToolState } from "./read.ts";

export type NewTool = Pick<Tool, "branchId" | "name" | "locker" | "depositCents" | "dailyLateFeeCents">;

export async function addTool(actor: Actor, tool: NewTool): Promise<string> {
  assertStaff(actor, tool.branchId);
  const id = crypto.randomUUID();
  await transaction(async (tx) => {
    await tx.query(
      `insert into tools (id, branch_id, name, locker, deposit_cents, daily_late_fee_cents)
       values ($1, $2, $3, $4, $5, $6)`,
      [id, tool.branchId, tool.name, tool.locker, tool.depositCents, tool.dailyLateFeeCents],
    );
    await recordAudit(tx, actor, "tool.added", id, tool);
  });
  return id;
}

/** Sends a tool for repair, puts it back on the shelf, or retires it. Loans already made go ahead. */
export async function setToolState(actor: Actor, toolId: string, state: ToolState): Promise<void> {
  const tool = await loadTool(toolId);
  assertStaff(actor, tool.branchId);
  await transaction(async (tx) => {
    await tx.query("update tools set state = $2 where id = $1", [toolId, state]);
    await recordAudit(tx, actor, "tool.moved", toolId, { from: tool.state, to: state });
  });
}

/** Changes what a tool costs. Loans already made keep the deposit they were booked with. */
export async function setToolPrices(
  actor: Actor,
  toolId: string,
  prices: Pick<Tool, "depositCents" | "dailyLateFeeCents">,
): Promise<void> {
  const tool = await loadTool(toolId);
  assertManager(actor, tool.branchId);
  await transaction(async (tx) => {
    await tx.query("update tools set deposit_cents = $2, daily_late_fee_cents = $3 where id = $1", [
      toolId,
      prices.depositCents,
      prices.dailyLateFeeCents,
    ]);
    await recordAudit(tx, actor, "tool.priced", toolId, prices);
  });
}
