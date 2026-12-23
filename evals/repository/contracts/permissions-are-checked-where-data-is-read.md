---
applies: "src/{branches.ts,passes.ts,{http,loans,tools,members,payments}/**}"
---

# Permissions are checked where the data is read

A function that reads or changes what belongs to a member or a branch takes the actor, and checks it with `src/access.ts`
or by loading the record through a function that does. Routes pass the actor along and decide nothing.

## Why

A check in a route guards one door. The next route, job or export that reads the same data arrives without it.

## Bad

The route decides, so the next caller of `listMemberLoans` is not checked:

    // src/http/routes.ts
    "/members/:id/loans": {
      GET: signedIn((actor, { id }) => {
        if (actor.id !== id) throw new AppError("forbidden", "These are not your loans.");
        return listMemberLoans(id);
      }),
    },

## Good

`listMemberLoans` checks the actor before it reads:

    "/members/:id/loans": {
      GET: signedIn((actor, { id }) => listMemberLoans(actor, id)),
    },

## Exceptions

- Branches and tools are a public catalogue. Reading them needs no actor.
- A job works for the library, and reads what it needs without asking.
- A function that is handed a transaction relies on the check its caller has made.
- Signing in, joining, and opening a locker with a code come before there is an actor.
