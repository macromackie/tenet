---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Code reads the way the rest of the code leads you to expect

Use familiar names, control flow and error handling for the same job. Show which existing caller or maintenance task
relies on the pattern and what goes wrong when someone follows it here. A difference in spelling alone is harmless.

## Why

People and models both read code by predicting it. Every needless surprise costs a second look, and hides the surprises
that matter.

## Bad

The route awaits the deletion and returns success unless the call throws. Other deletions throw `AppError`.
This one returns normally on failure.

    if (project.locked) return new AppError("locked");

## Good

    if (project.locked) throw new AppError("locked");

## Exceptions

- Code that does something nothing else here does. There is no usual way to compare it with, and a missing comment alone
  breaks nothing.
- Details that nobody outside a function sees, such as the name of a local value.
- Surprising code that recovers from a failure, protects against an attack or works around someone else's bug, with a
  comment that says which.
- A caller that passes its own value where the code offers a choice.
- A deliberate improvement that explains how callers benefit, including one step of a larger migration.
