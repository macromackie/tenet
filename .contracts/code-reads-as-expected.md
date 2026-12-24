---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Code reads the way the rest of the code leads you to expect

Use familiar names, control flow and error handling for the same job. To report a break, point to the existing pattern
and show a concrete mistake someone would make using or changing the new code.

## Why

People and models both read code by predicting it. Every needless surprise costs a second look, and hides the surprises
that matter.

## Bad

The functions beside it are called `deleteUser` and `deleteTeam`:

    async function removeProject(id: string): Promise<void> {

Everywhere else in the module, failures are thrown as `AppError`:

    async function deleteProject(id: string): Promise<[Error | null, boolean]> {

## Good

    async function deleteProject(id: string): Promise<void> {

## Exceptions

- Code that does something nothing else here does. There is no usual way to compare it with, and a missing comment alone
  breaks nothing.
- Details that nobody outside a function sees, such as the name of a local value.
- Surprising code that recovers from a failure, protects against an attack or works around someone else's bug, with a
  comment that says which.
- A caller that passes its own value where the code offers a choice.
- A deliberate improvement that explains how callers benefit, including one step of a larger migration.
