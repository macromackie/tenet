---
name: rust-untrusted-input
description: Rust code never runs untrusted input as code, serves user content safely and verifies webhooks.
governs:
  - "**/*.rs"
---

# Untrusted input

Input from outside is data and never code. A webhook proves where it came from before it is read, user content is served
so that a browser cannot run it, and a user-supplied URL cannot reach private hosts.

## A webhook handler verifies the signature over the exact raw body before parsing it, and compares signatures in constant time.

Pack.

Parsing first runs a parser on unauthenticated bytes, and a re-serialized body does not match the signature. A
comparison that stops early leaks the signature byte by byte.

## A webhook handler stores each accepted delivery before acknowledging it and deduplicates by the provider's delivery identifier.

Pack.

A delivery acknowledged before it is stored is lost on a crash, and providers send the same delivery more than once.

## A webhook handler binds each delivery to its configured source by immutable provider identifiers, never by names or emails in the payload.

Pack.

Names and emails in a payload can be changed by whoever controls the source. Provider ids cannot.

## Code runs external commands with an argument list and never through `sh -c` or `bash -c`.

Pack.

A shell parses its input again, so a value with a quote or a semicolon becomes a second command. An argument list passes
each value as one argument.

Check: `node {assets}/checks/no-shell-command.mjs {scope}`

## Untrusted names are mapped to code through an explicit allowlist, and untrusted values are bound as query or template variables, never concatenated.

Pack.

A name that selects code, or a value spliced into a query, lets the input choose what runs. An allowlist and bound
variables keep it data.

## Code sets the served content type from the stored bytes or a generic binary type, never from a user-supplied extension or declared type.

Pack.

A user who picks the content type can make the browser run an uploaded file as HTML or script.

## Code never renders user text or Markdown as raw HTML, and never uses a user filename as a storage key or path.

Pack.

Raw HTML from a user runs their script in other users' sessions. A user filename can hold `..` or a name that overwrites
another file.
