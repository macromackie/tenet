---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Follow the conventions callers rely on

Use the same names, control flow and error handling for the same job.
Show which caller or maintenance task depends on that convention and what goes wrong here.
Spelling alone is harmless.

## Why

A route that expects a thrown error can report a failed deletion as a success.

## Bad

Other delete operations throw `AppError`. This one returns it.

    if (project.locked) return new AppError("locked");

## Good

    if (project.locked) throw new AppError("locked");

## Exceptions

- No convention exists for this job. A missing comment alone is harmless.
- Details nobody outside a function sees, such as a local variable name.
- A comment explains why recovery, security or a workaround requires different behavior.
- A caller chooses a different value where the API allows it.
- A deliberate change, including a migration step, explains how callers benefit.
