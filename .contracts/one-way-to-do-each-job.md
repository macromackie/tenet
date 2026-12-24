---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# There is one way to do each job

Before adding anything, whether a function, a type, a setting, a database index or a dependency, look for one that already
does the job. If a change to one policy would need the same edit in two places, keep one implementation.
Give new callers one path. It can replace the existing implementation. Remove the old one when its
last caller moves.

## Why

Two ways to do one job drift apart. A later fix reaches one of them, and nobody can tell which copy is right. Copies are
the most common way that code written by agents gets worse.

## Bad

`formatMoney` in `src/money.ts` already does this, and also handles other currencies:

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
