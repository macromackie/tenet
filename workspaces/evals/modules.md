| Module | Job |
| --- | --- |
| `src/loans` | Who has booked or borrowed which tool, until when, and what a late one costs |
| `src/tools` | What the library owns, what state it is in, what it costs to borrow, and its photos |
| `src/members` | Who belongs to the library, what we know about them, and signing in |
| `src/branches.ts` | The branches, and who is on the staff of each |
| `src/passes.ts` | Letting someone other than the member open the locker of a loan |
| `src/payments` | What members owe and have paid. The only code that calls the card company |
| `src/mail` | The words of every message we send, and the only code that calls the mail company |
| `src/queue` | Jobs: running them, running them again after a failure, and starting them on a schedule |
| `src/http` | The web addresses. Turns a request into a call to one of the modules above, and its result into a response. No SQL |
| `src/access.ts` | Who may do what, and how secrets are stored |
| `src/audit.ts` | The record of who changed what |
| `src/storage.ts` | Files in the bucket |
| `src/outbound.ts` | The one way to call another company's service |
| `src/db.ts` | The database connection and transactions |
| `src/config.ts`, `src/errors.ts`, `src/money.ts`, `src/dates.ts` | Settings, errors people can act on, showing amounts, and calendar days |
| `src/main.ts` | Starts the site, the worker and the timer |
| `db/migrations` | The shape of the database, one step in each file |
| `scripts` | Commands that a person runs by hand |
