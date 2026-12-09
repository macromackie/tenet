# TypeScript examples

Prefer the observable result over intermediate call sequences.

```ts
// Brittle: ties the test to private formatting and update steps.
expect(output).toBe('⠸ reviewing 0.1s\n');
expect(renderCalls).toBe(4);
```

```ts
// Keep: redirected output includes the completed result without terminal controls.
expect(output).toMatch(/example\/plain\s+100%/v);
expect(output).not.toContain('\u001B');
```

Inspect colors, wrapping, spacing, and animation in a real terminal during development. Do not retain a snapshot of
every frame. A fixed machine-readable format warrants stronger checks than cosmetic terminal output.

For a stale async result, hold the response, finish the review, then resolve it. Assert that it cannot reopen the
completed row. Do not enumerate every intermediate spinner or pin the number of streaming callbacks.

For websites, use a browser locally during development to check layout, navigation, and copy buttons. Keep small
automated checks for broken installer URLs or missing published documents. Never boot the full web app or drive
Playwright in CI to test domain logic that belongs in a pure `function` or `machine`, and avoid DOM assertions that
merely repeat component markup.

## Property-based testing on a `function` piece

Verify domain invariants over generated inputs instead of duplicating hand-picked examples:

```ts
describe('capRefund', () => {
  test('never exceeds the original charge in cents', () => {
    fc.assert(
      fc.property(fc.nat(), fc.nat(), (chargeCents, requestedCents) => {
        const refundCents = capRefund({ chargeCents, requestedCents });

        expect(refundCents).toBeGreaterThanOrEqual(0);
        expect(refundCents).toBeLessThanOrEqual(chargeCents);
      }),
    );
  });
});
```

## Deterministic simulation on a `machine` piece

Inject virtual time and a seeded fault schedule instead of sleeping on wall clocks:

```ts
describe('retryMachine', () => {
  test('stops after three failed attempts across seeded delays', () => {
    const schedule = [0, 250, 1000, 4000];
    const outcome = runRetrySimulation({
      faults: ['timeout', 'timeout', 'timeout', 'ok'],
      maxAttempts: 3,
      timestampsMs: schedule,
    });

    expect(outcome.attempts).toBe(3);
    expect(outcome.status).toBe('exhausted');
  });
});
```
