---
applies: src/{queue,mail}/**
---

# Only the queue retries

Send once and report failures to the queue.
If both layers try three times, one job can send nine requests.

## Bad

```ts
await retry(() => send(message));
```

## Good

```ts
await send(message);
```
