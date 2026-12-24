import { db } from "../db.ts";
import { AppError } from "../errors.ts";

export type ToolState = "shelf" | "repair" | "retired";

export type Tool = {
  id: string;
  branchId: string;
  name: string;
  locker: number;
  state: ToolState;
  depositCents: number;
  dailyLateFeeCents: number;
  photoKey: string | null;
};

const COLUMNS = `id, branch_id as "branchId", name, locker, state, deposit_cents as "depositCents",
  daily_late_fee_cents as "dailyLateFeeCents", photo_key as "photoKey"`;

export async function loadTool(id: string): Promise<Tool> {
  const [tool] = await db.query<Tool>(`select ${COLUMNS} from tools where id = $1`, [id]);
  if (!tool) throw new AppError("not-found", "There is no such tool.");
  return tool;
}

/** What a branch owns, including what is out on loan or being repaired. */
export async function listTools(branchId: string): Promise<Tool[]> {
  return db.query<Tool>(
    `select ${COLUMNS} from tools where branch_id = $1 and state <> 'retired' order by name`,
    [branchId],
  );
}
