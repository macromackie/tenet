---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# A change leaves nothing behind

When a change replaces or removes something, everything that only existed for it goes too: callers, helpers, types,
settings, tests, stored values that nothing reads any more, and comments and documents that describe the old way.

## Why

Leftovers look alive. The next person keeps them working, copies them, or builds on them.

## Bad

A change deletes the only code that reads `user.legacyPlan`, and the sign-up form still writes it.

## Good

The same change also stops writing `legacyPlan` and drops the field.

## Exceptions

- Stored data may stay when the change says when it will be cleaned up.
