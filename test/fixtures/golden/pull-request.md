```text
7 keepers reviewed this change
  ✓ 5 hold              4 by script, 1 by reading
  × 1 violated          refunds: "A refund never exceeds its charge"
  ? 1 behavior change   export() now throws on empty input. Intended?

  Changed clause, needs your approval:
    "0 means use the default"  became  "0 means no timeout"
  New code: 1 contract drafted for packages/api/src/export.ts
```

### Violations

```text
violated  refunds: A refund never exceeds its charge.
    ╭─[packages/billing/src/refunds/refund.ts:41:17]
 41 │   const cents = Math.ceil(amount);
    │                 ─────────────────  rounds up, so a refund can exceed its charge
    ╰─
  observed  refund(1000.5) returned 1001, expected at most 1000
  source    stated by @macromackie on 2026-11-30
  found by  script checks/refund-cap.test.mjs
  fix       round down                       tenet fix refunds
```

### Questions

- **api-export**: export() now throws on empty input. Intended?
  - `tenet review q-3fa9c1d2 y`: intended: update the clause
  - `tenet review q-3fa9c1d2 n`: not intended: restore the old behavior
