---
name: rust-credentials
description: Rust code stores keys as hashes, encrypts held secrets and handles credentials safely.
governs:
  - "**/*.rs"
---

# Credentials

A credential is worth stealing, so code keeps as little of it as it can, for as short a time as it can. These clauses
are settled by reading, because whether a value is a secret depends on what it is.

## Code stores only a hash of each issued API key, with its owner, scope and expiry, and returns the secret once in the issuance response.

Pack.

A database leak then exposes no usable key. The owner, scope and expiry let code check a key without the secret itself.

## Code generates keys and tokens from a cryptographically secure random source.

Pack.

A predictable generator lets an attacker guess the next token. Use the operating system's secure random source, such as
`OsRng` or `getrandom`.

## Code rejects an expired, revoked or invalid key as unauthenticated, and rechecks the owner's current eligibility on every authentication.

Pack.

A key whose owner has lost access must stop working at once, not when it expires.

## A program writes credential files readable only by their owner and replaces them atomically.

Pack.

Other users must not read the file, and a crash in the middle of a write must not leave half a credential. Write to a
temporary file with mode `0600` and rename it.

## A program sends a stored credential only to the origin that issued it, only over TLS, and rejects redirects on authenticated requests.

Pack.

A redirect or a plain connection can send the credential to a party that never issued it.

## Code encrypts every held secret with authenticated encryption, a fresh nonce per encryption, and keys kept outside the database that holds the ciphertext.

Pack.

Authenticated encryption detects tampering, a reused nonce breaks the cipher, and a key stored beside its ciphertext
protects nothing.

## Code never logs a secret value, and refers to secret-holding records by identifier in logs and errors.

Pack.

Logs are copied, kept for a long time and read by many people. An identifier lets someone find the record without seeing
the secret.
