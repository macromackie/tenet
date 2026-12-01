## A mutation that a client may retry accepts a caller-generated idempotency key and commits its receipt in the same transaction as the mutation.

Pack.

A retried request without a key runs twice. Committing the receipt with the change makes the retry find the first
result.
