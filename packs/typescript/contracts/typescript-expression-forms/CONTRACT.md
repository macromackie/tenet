---
name: typescript-expression-forms
description: TypeScript expressions use one spelling for destructuring, strings, conversions, operators and object keys.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Expression forms

Each kind of expression has one spelling. These clauses pick the plain one for destructuring, strings, conversions,
comparisons, loops and object keys, so a diff shows a change in meaning and not a change in style.

## A control-flow statement, `return` or `throw` is set apart from its neighboring statements by one blank line, unless it starts or ends its block.

Pack.

A blank line before a branch or an exit marks where the flow changes, so a reader sees it without reading each line.

Check: `node {assets}/checks/statement-spacing.mjs {scope}`

## Keys of an object literal are written in ascending code point order, with spread elements splitting the groups.

Pack.

Sorted keys have one place for each new key, so two people adding keys do not collide, and a reader finds a key without
scanning.

Check: `node {assets}/checks/object-key-order.mjs {scope}`

## The variants of an enum and the members of an interface or object type are declared in ascending code point order.

Pack.

Sorted members have one place for each new member, and a reader finds one without scanning.

Check: `node {assets}/checks/member-order.mjs {scope}`

## Code reads a property into a variable of the same name by destructuring, such as `const { usage } = response.data`.

Pack.

Destructuring names the property once. `const usage = response.data.usage` repeats it and invites a mismatch.

Check: `node {assets}/checks/property-reads.mjs {scope}`

## Code joins text with a value using a template literal, never with `+` on a string operand.

Pack.

`+` on a string and a number may add or join, depending on the values. A template literal always joins.

Check: `node {assets}/checks/string-concatenation.mjs {scope}`

## Code never converts a value with an operator, such as `+digits`, `digits * 1`, `'' + count` or `label += ''`.

Pack.

`+digits` and `'' + count` convert silently, and `NaN` follows. `Number(digits)` and `String(count)` say what they do.

Check: `node {assets}/checks/operator-conversions.mjs {scope}`

## Code parses decimal text with `Number(digits)`, never with `parseFloat` or the global `parseInt`.

Pack.

`parseFloat('3abc')` is `3`, and `parseInt` without a radix guesses one. `Number` rejects trailing text.

Check: `node {assets}/checks/number-parsing.mjs {scope}`

## Code never uses a bitwise operator such as `|`, `&`, `^`, `~`, `<<` or `>>`.

Pack.

Bitwise operators truncate to 32 bits and are often typos for `||` or `&&`. Code that needs bits names the operation in
a function.

Check: `node {assets}/checks/bitwise-operators.mjs {scope}`

## An arrow function that only returns a value has an expression body, never a block holding only `return`.

Pack.

A block that only returns is three lines where one would do.

Check: `node {assets}/checks/arrow-bodies.mjs {scope}`

## A property whose value is a same-name variable is written in shorthand, such as `{ invoice }`.

Pack.

`{ invoice: invoice }` repeats the name and hides a typo when the two drift.

Check: `node {assets}/checks/shorthand-properties.mjs {scope}`

## Code replaces every match with `replaceAll`, never with `replace` and a regular expression flagged `g`.

Pack.

`replace` with a `g` flag works, but `replaceAll` says that every match is replaced, and refuses a regular expression
without the flag.

Check: `node {assets}/checks/replace-all.mjs {scope}`

## Every regular expression has the `v` flag.

Pack.

The `v` flag turns on Unicode sets and strict escapes, so a pattern means the same on every input.

Check: `node {assets}/checks/regex-flags.mjs {scope}`

## Code compares with `===` and `!==`, never `==` or `!=`.

Pack.

`==` converts its operands by rules few readers remember. `===` compares as written.

Check: `node {assets}/checks/strict-equality.mjs {scope}`

## A loop that runs until its body leaves is written as `for (;;)`, never `while (true)`.

Pack.

`for (;;)` says that the loop has no condition. `while (true)` reads like a condition that might change.

Check: `node {assets}/checks/infinite-loops.mjs {scope}`

## Code never tests a condition that is constant as written, such as `if (true)` or `while (1)`.

Pack.

A constant condition is dead code or a leftover from debugging.

Check: `node {assets}/checks/constant-conditions.mjs {scope}`
