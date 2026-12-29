---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Every option has a caller that needs it

Trace each new parameter or setting to callers that need different values today. One caller can need several.
Omitting an option and passing its default count as the same choice.

Compare the default with what callers got before. If it adds a restriction nobody needs,
remove both the option and the restriction. A wrapper, fallback or extra layer needs a real
boundary or failure the simpler code misses.

## Why

Even an unused option gives the next person another case to handle.

## Bad

Every caller uses `loadUser(id)`.

    export function loadUser(id: string, { retries = 3, cache = true, fallback = null } = {}) {

## Good

    export function loadUser(id: string) {

## Exceptions

- Values that differ between deployments, such as an address or a key.
- Handling bad input where data enters the system from outside.
- Commands or settings the docs tell people to use.
- Values another program supplies, such as a build tool’s environment variable.
