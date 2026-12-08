---
name: refunds
description: What must stay true of refunds in the billing package.
governs: src/refunds/**
kind: function
---

# Refunds

## A refund never exceeds its charge.

Stated by @macromackie on 2026-11-30.

## Refunding twice with the same request id changes nothing.

Derived from the doc comment on `refund()`.

## An empty batch returns an empty result.

Observed.
