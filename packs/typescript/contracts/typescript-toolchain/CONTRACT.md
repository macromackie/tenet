---
name: typescript-toolchain
description: TypeScript projects commit lockfiles, compile strictly and suppress lint findings only with a rule and reason.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "**/package.json"
  - "**/tsconfig*.json"
  - "**/.oxlintrc.json"
  - "**/eslint.config.*"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Toolchain

The compiler and the linter catch what review misses, but only when they are strict and every exception is explained.
These clauses keep installs reproducible, compiler options strict and lint suppressions narrow.

## Every `package.json` with dependencies has a `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock` or `bun.lock` committed beside it or in a parent folder.

Pack.

Without a lockfile, two installs of the same manifest get different versions, so a build that passed yesterday can fail
today with no change.

Check: `node {assets}/checks/lockfiles.mjs {scope}`

## The lint configuration enables every rule group at error, and each rule turned off has a reason comment above its entry.

Pack.

A rule group left at warning or off is a class of bug nobody checks. A reason beside each exception says why it is safe.

## A lint suppression comment names the rule it silences and gives a reason after two hyphens.

Pack.

A suppression without a rule hides every finding on the line, and one without a reason cannot be reviewed or removed
later. Write `// eslint-disable-next-line no-console -- prints the report`.

Check: `node {assets}/checks/lint-suppressions.mjs {scope}`

## No suppression comment silences a whole file or every rule.

Pack.

A file-wide or all-rule suppression turns the linter off for code nobody has looked at yet. Suppress one rule on one
line.

Check: `node {assets}/checks/broad-suppressions.mjs {scope}`

## Every `tsconfig.json` sets, directly or through `extends`, `strict`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noImplicitOverride` and `erasableSyntaxOnly` to true.

Pack.

These options close the gaps that loose mode leaves open: implicit `any`, `undefined` passed for an optional property,
type-only imports kept at run time, unmarked overrides and syntax that does not erase.

Check: `node {assets}/checks/compiler-options.mjs {scope}`

## A `@ts-expect-error` directive carries a reason after the directive.

Pack.

A reason tells the next reader which error is expected and why the test needs it.

Check: `node {assets}/checks/expect-error-reasons.mjs {scope}`
