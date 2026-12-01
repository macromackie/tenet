---
name: python-credentials
description: Python code stores keys as hashes, encrypts held secrets and handles credentials safely.
governs:
  - "**/*.py"
---

# Credentials

A credential is worth exactly what it unlocks, so every copy of it is a risk. These clauses keep keys stored as hashes,
held secrets encrypted, and secret values out of arguments, files others can read, and logs.

## Code stores only a hash of each issued API key, with its owner, scope and expiry, and returns the secret once in the issuance response.

Pack.

A stored key is a live credential for anyone who reads the database or a backup. A hash lets the server check a key
without being able to show it.

## Code generates keys and tokens from a cryptographically secure random source.

Pack.

`random` is predictable from a few outputs, so a token from it can be guessed. Use `secrets.token_urlsafe` or
`os.urandom`.

## A program reads secrets from a file or standard input, never from a literal command-line argument, and never prints a token or request header.

Pack.

Command-line arguments are visible to every user of the machine and kept in shell history. Printed tokens end up in
terminal scrollback and CI logs.

## A program writes credential files readable only by their owner and replaces them atomically.

Pack.

A credential file with the default mode is readable by other users. Write to a temporary file with mode `0o600` and
rename it, so no reader sees a half-written file.

## A program sends a stored credential only to the origin that issued it, only over TLS, and rejects redirects on authenticated requests.

Pack.

A redirect or a configurable URL can carry the credential to another host. Bind each credential to its origin and refuse
to follow redirects while it is attached.

## Code encrypts every held secret with authenticated encryption, a fresh nonce per encryption, and keys kept outside the database that holds the ciphertext.

Pack.

Unauthenticated encryption lets an attacker change ciphertext unnoticed, a reused nonce leaks plaintext, and a key next
to its ciphertext protects nothing. Use AES-GCM or ChaCha20-Poly1305 with a random nonce.

## Code never logs a secret value, and refers to secret-holding records by identifier in logs and errors.

Pack.

Logs are copied to more systems and people than the database. Name the record by its id so an incident can be traced
without leaking the secret.

## Code never uses the ECB cipher mode or `hashlib.md5`/`sha1` to protect a secret.

Pack.

ECB shows patterns in the plaintext, and MD5 and SHA-1 are broken for collision resistance and too fast for passwords.
Use an authenticated mode, and `hashlib.sha256` or a password hash such as `scrypt`.

Check: `node {assets}/checks/weak-crypto.mjs {scope}`

## A secret wrapper type such as a redacted value is unwrapped only at the call that uses the secret.

Pack.

A wrapper such as pydantic's `SecretStr` keeps the value out of logs and reprs. Unwrapping it early hands the plain
value to code that may print it.
