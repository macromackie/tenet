---
applies: "{src/{money.ts,{loans,tools,payments,mail,http}/**},db/**,scripts/**}"
---

# Money is whole cents

An amount of money is a whole number of cents, in a name that ends in `Cents`, or `_cents` in SQL and Python. A sum that
can leave part of a cent rounds it in the same expression. Only `formatMoney` turns cents into dollars.

## Why

The card company refuses an amount with a fraction, and a float that is a cent out never matches the bank statement.

## Bad

A deposit of $24.99 leaves 2124.15 cents:

    const refundCents = tool.depositCents * 0.85;

## Good

    const refundCents = Math.round(tool.depositCents * 0.85);

## Exceptions

- A rate, such as a discount of 0.25, is not an amount. It may be a fraction.
- Amounts that a person typed in dollars may be read from text, if they become cents without passing through a float.
