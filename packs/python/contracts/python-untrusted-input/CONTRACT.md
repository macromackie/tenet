---
name: python-untrusted-input
description: Python code never runs untrusted input as code, serves user content safely and verifies webhooks.
governs:
  - "**/*.py"
---

# Untrusted input

Input from a request, a file or a webhook is controlled by someone else. These clauses keep it from running as code,
from choosing what code runs, and from being served back in a form a browser executes.

## A webhook handler verifies the signature over the exact raw body before parsing it, and compares signatures in constant time.

Pack.

Parsing and re-serializing changes the bytes the signature covers, and an early-exit comparison leaks the signature byte
by byte. Use `hmac.compare_digest` on the raw body's digest.

## A webhook handler stores each accepted delivery before acknowledging it and deduplicates by the provider's delivery identifier.

Pack.

Providers redeliver when an acknowledgement is lost. Storing first and deduplicating by delivery id makes each event
take effect once.

## A webhook handler binds each delivery to its configured source by immutable provider identifiers, never by names or emails in the payload.

Pack.

Names and emails can be changed by whoever controls the other account, so matching on them lets one tenant's events act
on another's.

## Code never calls `eval`, `exec` or `compile` on a string, and never uses `os.system` or `subprocess` with `shell=True`.

Pack.

Text that reaches `eval` or a shell runs with the program's rights. Parse the data you expect, and pass commands as
argument lists.

Check: `node {assets}/checks/dynamic-code.mjs {scope}`

## Code never deserializes with `pickle`, `marshal`, `yaml.load` without a safe loader, or `torch.load` without `weights_only=True`.

Pack.

These formats can run code while they load, so loading a file is running it. Use JSON, `yaml.safe_load`, or
`torch.load(..., weights_only=True)`.

Check: `node {assets}/checks/unsafe-deserialize.mjs {scope}`

## Untrusted names are mapped to code through an explicit allowlist, and untrusted values are bound as query or template variables, never concatenated.

Pack.

A request field passed to `getattr` or `importlib.import_module` lets the caller pick any function. A dictionary of
allowed names picks only those.

## Code loads code-bearing artifacts such as plugins and executable model files only from sources verified by digest or signature.

Pack.

A plugin or a pickled model is code. Loading one from an unverified download runs whatever the download holds.

## Code sets the served content type from the stored bytes or a generic binary type, never from a user-supplied extension or declared type.

Pack.

An upload named `photo.png` that holds HTML is served as HTML when the type comes from the name, and runs script in the
site's origin.

## Code serves user content inline only for an allowlist of passive formats, and serves every other format as a download with `nosniff`.

Pack.

Inline HTML, SVG or PDF from a user runs in the site's origin. `Content-Disposition: attachment` and
`X-Content-Type-Options: nosniff` keep the browser from rendering it.

## Code that fetches a user-supplied URL connects only to public addresses, checking the resolved address and every redirect.

Pack.

A URL that resolves to `169.254.169.254` or `localhost` reaches internal services from inside the network. Check the
address after resolution and again after each redirect.

## Code never renders user text or Markdown as raw HTML, and never uses a user filename as a storage key or path.

Pack.

Raw HTML from a user runs script for every reader. A filename such as `../../config` escapes the folder it was meant
for.
