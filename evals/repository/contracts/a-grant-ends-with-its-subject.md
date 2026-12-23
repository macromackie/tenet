---
applies: "{src/{branches.ts,passes.ts,{loans,members}/**},db/**}"
---

# A grant ends when the thing it was for ends

A pickup pass is for one loan. A session is for one membership. A staff role is for one membership at one branch.
Whatever ends the loan, the membership or the branch ends its passes, sessions and roles in the same transaction. No grant
is left for a later check, a clean-up job or a person to deal with.

## Why

A neighbour's code went on opening a locker after the loan it was for had ended, and the next member found it empty.

## Bad

The member's sessions still work:

    export async function closeMembership(actor: Actor, memberId: string): Promise<void> {
      await tx.query("update members set closed_at = now() where id = $1", [memberId]);

## Good

    await tx.query("update members set closed_at = now() where id = $1", [memberId]);
    await endSessions(tx, memberId);

## Exceptions

- A grant may also have a date on which it ends by itself, if that comes first.
