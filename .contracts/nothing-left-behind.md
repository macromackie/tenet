---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Remove what only the old code needed

When replacing or deleting code, trace its callers, helpers, types, settings and tests, even under other names.
Check exports and public docs. Keep a public entry point after its last local use unless the owner
explicitly retires it. Then remove its exports and declarations too.

Update instructions, comments and message templates that promise the old behavior, even if they never
name the code. Check external readers and retention rules before discarding data.

## Why

The next person may copy a call that no longer does anything.

## Bad

The sign-up form still writes `user.legacyPlan` after the last reader goes away.

## Good

Once all readers use the new field, the form stops writing `legacyPlan`. The new field keeps the original values.

## Exceptions

- Keep what existing readers still use during a migration. For temporary copies, name the condition for safe removal.
- Keep data needed for retention or recovery.
