---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# A change leaves nothing behind

When a change replaces or removes something, remove everything that served it alone.
Trace callers, helpers, types, settings and tests, even under a different name.
Check exports and read the public documentation. If the owner explicitly retires a public entry point,
remove its exports and declarations too. Otherwise keep it even after its last local use.

Read the workflow's instructions, comments and message templates, even when they never name the code.
They must stop promising removed behavior. Check external readers and retention rules before discarding data.

## Why

Leftovers look alive. The next person keeps them working, copies them, or builds on them.

## Bad

A change deletes the only code that reads `user.legacyPlan`, and the sign-up form still writes it.

## Good

The same change stops writing `legacyPlan` after all readers have migrated and preserves the original values in the new field.

## Exceptions

- Keep what existing readers still use during a migration. For temporary copies, name the condition for safe removal.
- Keep data needed for retention or recovery.
