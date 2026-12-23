---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# There is one way to do each job

Before adding anything, whether a function, a type, a setting, a database index or a dependency, look for one that already
does the job, and use it. If it almost fits, change it so that it serves both. If the new way is better, move the old
callers over in the same change.

## Allowed

- Two pieces of code may look alike when they serve different jobs that will change for different reasons.
- Tests may repeat setup when that makes each one readable on its own.

## Breaks

    // src/reports/format.ts
    const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

`formatMoney` in `src/money.ts` already does this, and also handles other currencies.

## Keeps

    import { formatMoney } from "../money.ts";

## Why

Two ways to do one job drift apart. A later fix reaches one of them, and nobody can tell which copy is right. Copies are
the most common way that code written by agents gets worse.
