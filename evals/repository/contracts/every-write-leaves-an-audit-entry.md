---
applies: "{src/{branches.ts,passes.ts,{loans,tools,members,payments}/**},scripts/**}"
---

# Every write to a record leaves an audit entry

Code that adds, changes or deletes a branch, staff role, member, tool, loan, pass or charge also writes an audit entry, in
the same transaction. The entry says who did it, what they did and to which record.

## Allowed

- Sessions, jobs and schedules are not records, and need no entry.
- One entry may cover several rows that one decision changes, when its detail says which.

## Breaks

    await db.query("update members set email = $2 where id = $1", [memberId, email]);

## Keeps

    await transaction(async (tx) => {
      await tx.query("update members set email = $2 where id = $1", [memberId, email]);
      await recordAudit(tx, actor, "member.changed", memberId, { email });
    });

## Why

The desk settles arguments with the audit list. "Who retired the big ladder?" has to have an answer.
