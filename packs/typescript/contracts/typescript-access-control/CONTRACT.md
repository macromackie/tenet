---
name: typescript-access-control
description: TypeScript servers authorize every request from current grants and keep sessions safe.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Access control

A server decides who may do what on every request, from grants it holds now. These clauses keep that decision on the
server, in the query and in the status code, so that a client, a cache or a stale login cannot widen access.

## Code never stores a token in `localStorage` or `sessionStorage`.

Pack.

Script in the page can read browser storage, so one injected script steals every token kept there. Keep the session in
an `HttpOnly` cookie instead.

Check: `node {assets}/checks/web-storage-token.mjs {scope}`

## A session cookie is HttpOnly, host-only, `SameSite=Strict` and `Secure` outside loopback development, and carries no token in plain form.

Pack.

Each flag closes one way to steal or replay the cookie: script access, a sibling host, a cross-site request or plain
HTTP. A token in the cookie must be an opaque reference, so a copied cookie value reveals nothing.

## A login, logout or session request is accepted only as `POST` with an exact same-origin `Origin` header.

Pack.

A `GET` can be triggered by an image tag on any site, and a missing or loose origin check lets another site log a user
in or out. Compare the `Origin` header with the exact expected origin.

## Every request handler authorizes the principal on the server against current grants, and a login or caller-supplied flag grants nothing.

Pack.

A client can send any flag it likes, and a grant revoked after login must stop working at once. Each handler asks the
server's grant store about this principal and this action.

## A missing credential yields 401, an unknown or hidden resource yields one identical 404, and 403 is used only for a visible resource.

Pack.

A distinct answer for a hidden record tells a caller that it exists. Return the same 404 for unknown and hidden, and
keep 403 for a record the caller can already see but may not change.

## A response specific to one principal is never stored in a cache shared across principals.

Pack.

A shared cache that keys only by URL serves one user's page to the next user. Mark such responses `Cache-Control:
private` or `no-store`, and key any server cache by the principal.
