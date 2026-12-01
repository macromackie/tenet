---
name: typescript-credentials
description: TypeScript code stores keys as hashes, encrypts held secrets and handles credentials safely.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Credentials

A credential is only as safe as its weakest copy. These clauses keep issued keys hashed, held secrets encrypted, and
every secret out of logs, arguments and the wrong hosts.

## Code stores only a hash of each issued API key, with its owner, scope and expiry, and returns the secret once in the issuance response.

Pack.

A stored secret can be read by anyone with database access or a backup. Store a hash, and show the secret only in the
response that issues it.

## Code generates keys and tokens from a cryptographically secure random source.

Pack.

`Math.random` is predictable, so a token made from it can be guessed. Use `crypto.randomBytes` or `crypto.randomUUID`.

## A program reads secrets from a file or standard input, never from a literal command-line argument, and never prints a token or request header.

Pack.

Command-line arguments show up in process lists and shell history, and printed tokens show up in logs and screenshots.
Read secrets from a file or standard input, and print nothing secret.

## A program writes credential files readable only by their owner and replaces them atomically.

Pack.

A credential file that others can read is a shared credential. Write it with mode `0600` to a temporary file and rename
it into place, so a crash never leaves half a file.

## A program sends a stored credential only to the origin that issued it, only over TLS, and rejects redirects on authenticated requests.

Pack.

A credential sent to another host, over plain HTTP or after a redirect, is a credential given away. Pin the origin and
refuse redirects on requests that carry it.

## Code encrypts every held secret with authenticated encryption, a fresh nonce per encryption, and keys kept outside the database that holds the ciphertext.

Pack.

Authenticated encryption detects tampering, a fresh nonce keeps two ciphertexts from leaking each other, and a key kept
elsewhere means a copied database alone reveals nothing.

## Code never logs a secret value, and refers to secret-holding records by identifier in logs and errors.

Pack.

Logs are copied, shipped and kept far longer than secrets should live. Log the record's identifier and never its secret
value.

## Code never uses the ECB cipher mode or the deprecated `createCipher` and `createDecipher`.

Pack.

ECB encrypts equal blocks to equal ciphertext, and `createCipher` derives its key and nonce weakly. Use `createCipheriv`
with an authenticated mode such as `aes-256-gcm`.

Check: `node {assets}/checks/weak-ciphers.mjs {scope}`

## A secret wrapper type such as a redacted value is unwrapped only at the call that uses the secret.

Pack.

Each unwrap is a place where the secret can leak into a log or an error. Unwrap at the one call that needs the value.
