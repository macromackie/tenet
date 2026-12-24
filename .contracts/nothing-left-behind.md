---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# A change leaves nothing behind

When a change replaces or removes something, remove everything that served it alone. Check callers, helpers, types,
settings, tests, stored values, comments and documents. Trace any remaining uses, even under a different name.
For a removed action, find and read the instructions and message templates for that workflow, even when they never name the code.
They must stop promising the action. Check external readers and retention requirements before treating stored data as unused.

## Why

Leftovers look alive. The next person keeps them working, copies them, or builds on them.

## Bad

A change deletes the only code that reads `user.legacyPlan`, and the sign-up form still writes it.

## Good

The same change stops writing `legacyPlan` after all readers have migrated and preserves the original values in the new field.

## Exceptions

- Keep what existing readers still use during a migration. For temporary copies, name the condition for safe removal.
- Keep data needed for retention or recovery.
