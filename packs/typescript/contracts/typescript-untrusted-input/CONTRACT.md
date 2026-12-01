---
name: typescript-untrusted-input
description: TypeScript code never runs untrusted input as code, serves user content safely and verifies webhooks.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Untrusted input

Input from outside is data and never code. These clauses keep it out of interpreters, shells, HTML and paths, serve user
content safely and verify webhooks before believing them.

## A webhook handler verifies the signature over the exact raw body before parsing it, and compares signatures in constant time.

Pack.

A parsed and re-serialized body is not the body that was signed. A comparison that stops at the first difference leaks
the signature through timing.

## A webhook handler binds each delivery to its configured source by immutable provider identifiers, never by names or emails in the payload.

Pack.

Names and emails in a payload can be changed by the sender. Immutable provider ids cannot.

## Code never calls `eval`, `new Function` or a string-argument `setTimeout`.

Pack.

Each of these runs a string as code, and a string with input in it runs the input.

Check: `node {assets}/checks/dynamic-code.mjs {scope}`

## Code runs external commands with an argument list and no shell, never with `exec`, `execSync` or `shell: true`.

Pack.

A shell parses its command line, so a file name with `;` in it runs a second command. An argument list goes to the
program as it is.

Check: `node {assets}/checks/shell-commands.mjs {scope}`

## Untrusted names are mapped to code through an explicit allowlist, and untrusted values are bound as query or template variables, never concatenated.

Pack.

Mapping through an allowlist means only known names reach code. Bound variables keep values out of the query text.

## Code sets the served content type from the stored bytes or a generic binary type, never from a user-supplied extension or declared type.

Pack.

A user-chosen type such as `text/html` turns an upload into a page on your origin.

## Code serves user content inline only for an allowlist of passive formats, and serves every other format as a download with `nosniff`.

Pack.

An inline HTML or SVG upload runs script on your origin. A download with `nosniff` does not.

## Code never renders user text or Markdown as raw HTML, and never uses a user filename as a storage key or path.

Pack.

Raw HTML from user text runs script, and a user file name can climb out of the storage folder.

## Code never assigns user content to `innerHTML` or passes it to `dangerouslySetInnerHTML` unsanitized.

Pack.

Assigning HTML runs every script and handler in it. Render text, or sanitize with a maintained library first.
