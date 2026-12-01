## Reuse of an idempotency key with a different operation or content is rejected as a conflict, and an exact retry returns the original receipt.

Pack.

A key reused for different content is a client bug. Rejecting it is safer than guessing which request was meant.
