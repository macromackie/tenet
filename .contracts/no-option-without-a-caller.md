---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Every option has a caller that needs it

A parameter, setting, flag, fallback, wrapper or layer exists because something in the repository uses more than one
value of it today. Code handles what can happen, and lets an impossible case fail loudly.

## Why

Each unused choice doubles what a reader has to consider, and none of the combinations have been tried.

## Bad

Every caller writes `loadUser(id)`:

    export function loadUser(id: string, { retries = 3, cache = true, fallback = null } = {}) {

## Good

    export function loadUser(id: string) {

## Exceptions

- Values that differ between deployments, such as an address or a key.
- Handling bad input where data enters the system from outside.
- A command or setting that the documentation tells people to use, or that another program sets, such as a build tool's
  own environment variable.
