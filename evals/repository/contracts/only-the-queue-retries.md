---
applies: "src/{*.ts,{queue,mail,payments,loans,tools}/**}"
---

# Only the queue retries

The queue decides whether a failed job runs again, and when. A job, and everything it calls, makes one attempt and
throws if it fails.

## Allowed

- `src/db.ts` may repeat a transaction that Postgres rolled back because it clashed with another one.
- Asking a service for the next page of a list is not a retry.

## Breaks

    // src/storage.ts
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await callService("bucket", path, init);
      } catch {
        await Bun.sleep(attempt * 1000);
      }
    }

## Keeps

    return await callService("bucket", path, init);

The job that called it fails, and the queue runs it again in two minutes.

## Why

Two sets of retries multiply. When the bucket was slow in January, one sweep asked it for the same page 15 times, and the
failure never showed up in the queue.
