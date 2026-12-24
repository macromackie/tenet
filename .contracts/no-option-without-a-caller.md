---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Every option has a caller that needs it

Add a choice only when current callers need it. For each new parameter or setting, find callers that supply different
values. Count an omitted argument as its default. Two calls with the same value need only that value.
A wrapper, fallback or separate layer must handle a real boundary or failure that the simpler code misses.

## Why

An unused option promises behavior that no caller exercises. The next caller can select an untested path,
or a maintainer can spend time preserving a combination nobody needs.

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
