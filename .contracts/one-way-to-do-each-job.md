---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# There is one way to do each job

Keep one implementation of each shared decision. Look for an existing owner first.
Give new callers one path. Remove the old one when its last caller moves.

Show why the callers share a rule today. For each implementation, trace an input that reaches
it and lets it decide the result. A guard whose outcome is already fixed by validation makes
no second decision. Even if both agree, show which caller a fix in just one place would miss.
Name the paths the fix must reach and the differences to preserve.

## Why

A fix to how an invoice displays prices should reach both the line items and the total.

## Bad

Invoice line items use `formatMoney` from `src/money.ts`. The total has its own currency format.

    // src/reports/format.ts
    const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

## Good

    import { formatMoney } from "../money.ts";

A staged migration can move one caller while the others keep working.

    // New reports use formatMoney. Remove legacyPrice once invoices move too.
    return formatMoney(invoice.totalCents);

## Exceptions

- Independent decisions may use the same guard, calculation or error message.
- Two implementations may coexist during a migration when the change identifies the destination, moves a caller
  or a responsibility toward it, and says when the old path can go. Existing callers must keep working.
  A migration note alone cannot justify adding a second implementation.
- Tests may repeat setup when that makes each one readable on its own.
