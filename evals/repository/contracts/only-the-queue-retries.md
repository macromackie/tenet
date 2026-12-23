---
applies: "src/{*.ts,{queue,mail,payments,loans,tools}/**}"
---

# Only the queue retries

The queue decides whether a failed job runs again, and when. A job, and everything it calls, makes one attempt and
throws if it fails.

## Why

Two sets of retries multiply. When the bucket was slow in January, one sweep asked it for the same page 15 times, and the
failure never showed up in the queue.

## Bad

A loop around the call:

    // src/storage.ts
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await callService("bucket", path, init);
      } catch {
        await Bun.sleep(attempt * 1000);
      }
    }

## Good

If this fails, so does the job that called it, and the queue runs that again in two minutes:

    return await callService("bucket", path, init);

## Exceptions

- `src/db.ts` may repeat a transaction that Postgres rolled back because it clashed with another one.
- Asking a service for the next page of a list is not a retry.
