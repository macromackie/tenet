import { addDays, type Day, today } from "../dates.ts";
import { db, transaction } from "../db.ts";
import { loanDueTomorrow, loanLate } from "../mail/messages.ts";
import { enqueue } from "../queue/jobs.ts";

type Reminder = {
  dueOn: Day;
  memberName: string;
  email: string;
  toolName: string;
  dailyLateFeeCents: number;
};

/** Every morning, writes to everyone whose tool is due tomorrow or late already. */
export async function remindBorrowers(): Promise<void> {
  const now = today();
  const reminders = await db.query<Reminder>(
    `select loans.due_on::text as "dueOn", members.name as "memberName", members.email,
       tools.name as "toolName", tools.daily_late_fee_cents as "dailyLateFeeCents"
     from loans
     join members on members.id = loans.member_id
     join tools on tools.id = loans.tool_id
     where loans.state = 'out' and (loans.due_on = $1::date or loans.due_on < $2::date)`,
    [addDays(now, 1), now],
  );
  await transaction(async (tx) => {
    for (const { dueOn, memberName, email, toolName, dailyLateFeeCents } of reminders) {
      const member = { name: memberName, email };
      const message =
        dueOn < now
          ? loanLate(member, { name: toolName, dailyLateFeeCents }, dueOn)
          : loanDueTomorrow(member, { name: toolName });
      await enqueue(tx, "mail.send", message);
    }
  });
}
