---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# There is one way to do each job

Before adding a function, type, setting, index or dependency, look for one that already does the job.
Keep one implementation of each shared decision. To report a duplicate, name the policy and show which result
would be wrong after changing it in just one place. Two copies can agree today and still break this rule.
Give new callers one path. Remove the old one when its last caller moves.

## Why

A fix to how an invoice displays prices should reach both the line items and the total.

## Bad

Invoice line items use `formatMoney` from `src/money.ts`. The total has its own currency format.

    // src/reports/format.ts
    const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

## Good

    import { formatMoney } from "../money.ts";

A staged migration can move one caller while the others keep working:

    // New reports use formatMoney. Remove legacyPrice once invoices move too.
    return formatMoney(invoice.totalCents);

## Exceptions

- Two pieces of code may look alike when they serve different jobs that will change for different reasons.
  A shared guard or error message alone does not make two operations the same job.
- Two implementations may coexist during a migration when the change identifies the destination, moves a caller
  or a responsibility toward it, and says when the old path can go. Existing callers must keep working.
  A migration note alone cannot justify adding a second implementation.
- Tests may repeat setup when that makes each one readable on its own.
