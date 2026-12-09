## Tests use `expect.assertions(n)` to declare their assertion count and never `expect.hasAssertions()`.

Pack.

A declared count fails when an assertion in a callback never runs. `hasAssertions` passes with one assertion of many.

Check: `node {assets}/checks/assertion-counts.mjs {scope}`
