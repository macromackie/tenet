## Every case and hook of a test file is inside one top-level `describe` suite.

Pack.

One top-level suite names the unit under test and scopes its hooks. Loose cases and hooks mix across files.

Check: `node {assets}/checks/test-suites.mjs {scope}`
