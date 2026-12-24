# Toolshed

The site and desk software of the Harbour Tool Library. Members borrow tools from a branch for up to 14 days.

## How a loan goes

1. A member **books** a tool. We take its deposit from their card and send a confirmation.
2. They **collect** it from the desk, or from the tool's locker when the desk is closed. A member who cannot come sends
   someone else a **pass**: a code that opens the locker until the loan ends.
3. Every morning we write to people whose tool is due tomorrow, and to people whose tool is late.
4. The desk takes the tool **back**, which refunds the deposit. More than one day late costs the tool's daily fee for
   every day, up to the amount of its deposit.

A booking that has not been collected can be **cancelled**. A loan can be **extended** if nobody else has booked the tool.

## Run it

You need Bun, Postgres and [dbmate](https://github.com/amacneil/dbmate).

    createdb toolshed
    bun install
    bun run migrate
    bun run start

`bun run check` checks types and runs the tests. The tests need no database.

| Setting | What it is |
| --- | --- |
| `PORT` | Where the site listens |
| `DATABASE_URL` | The Postgres database |
| `SITE_URL` | The address we put in messages |
| `MAIL_URL`, `MAIL_TOKEN` | The mail company |
| `CARDS_URL`, `CARDS_TOKEN` | The card company |
| `BUCKET_URL`, `BUCKET_TOKEN` | Where photos of tools are kept |

## Jobs

Mail, card payments and everything on a schedule go through a queue in Postgres. A job that fails runs again after 2, 4, 8
and 16 minutes. After five attempts it is marked `dead` and waits for a person.

| Job | When |
| --- | --- |
| `loans.remind` | Every day at 8:00 |
| `photos.sweep` | Every week. Deletes photos that no tool shows any more |
| `mail.send`, `cards.charge`, `cards.refund` | When something else asks for them |

## Add many tools at once

    python3 scripts/import_tools.py harbour tools.csv

The script needs `psycopg` and `DATABASE_URL`, and explains the file it expects at the top.

## Rules

What should stay true of the code is in [.contracts](.contracts). `every-file-has-a-home.md` lists the modules.
