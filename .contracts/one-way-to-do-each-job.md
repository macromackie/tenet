---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Implement each shared decision once

Find the code that makes the decision. Send new callers there. Remove the old path when its last caller moves.

Similar code alone is fine. Show why the callers must agree today. Trace an input to each
place that independently decides the result. A guard that repeats an earlier guarantee
makes no second decision. Even if both implementations agree,
show which caller a fix in just one place would miss. Name the paths the fix must reach and
the differences to preserve.

## Why

Changing the currency format on an invoice should update both the line items and the total.

## Bad

Invoice line items use `formatMoney` from `src/money.ts`. The total has its own currency format.

    // src/reports/format.ts
    const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

## Good

    import { formatMoney } from "../money.ts";

    // New reports use formatMoney. Remove legacyPrice once invoices move too.
    return formatMoney(invoice.totalCents);

## Exceptions

- Independent decisions may use the same guard, calculation or error message.
- A migration can keep both paths. Name the destination, move a caller or responsibility there
  and say when the old path can go. Keep existing callers working. A migration note alone isn’t enough.
- Tests may repeat setup when that makes each one readable on its own.
