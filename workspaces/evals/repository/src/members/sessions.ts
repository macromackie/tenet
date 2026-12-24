import { randomBytes } from "node:crypto";
import { type Actor, hashSecret } from "../access.ts";
import { loadRoles } from "../branches.ts";
import { db, type Tx } from "../db.ts";
import { AppError } from "../errors.ts";

/** Starts a session, and returns the token that stands for it. We keep only a hash of the token. */
export async function signIn(email: string, password: string): Promise<string> {
  const [member] = await db.query<{ id: string; passwordHash: string }>(
    `select id, password_hash as "passwordHash" from members where email = $1 and closed_at is null`,
    [email],
  );
  if (!member || !(await Bun.password.verify(password, member.passwordHash))) {
    throw new AppError("signed-out", "That email address and password do not match.");
  }
  const token = randomBytes(32).toString("base64url");
  await db.query(
    "insert into sessions (token_hash, member_id, expires_at) values ($1, $2, now() + interval '30 days')",
    [hashSecret(token), member.id],
  );
  return token;
}

/** Who a token belongs to. */
export async function loadActor(token: string): Promise<Actor> {
  const [session] = await db.query<{ memberId: string }>(
    `select member_id as "memberId" from sessions where token_hash = $1 and expires_at > now()`,
    [hashSecret(token)],
  );
  if (!session) throw new AppError("signed-out", "Please sign in.");
  return { id: session.memberId, roles: await loadRoles(session.memberId) };
}

/** Signs a member out everywhere. */
export async function endSessions(tx: Tx, memberId: string): Promise<void> {
  await tx.query("delete from sessions where member_id = $1", [memberId]);
}
