---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Every option has a caller that needs it

Add an option only when current callers need different values. Trace each new parameter or setting to its uses.
One caller can need several values. Passing the default explicitly and omitting it make the same choice.
Before keeping a default, compare its effect with what existing callers got before the change.
If it adds a restriction nobody needs, remove that restriction along with the option.
A wrapper, fallback or separate layer must handle a real boundary or failure that the simpler code misses.

## Why

An unused option makes maintainers account for behavior no caller needs.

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
