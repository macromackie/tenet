---
name: python-access-control
description: Python servers authorize every request from current grants and keep sessions safe.
governs:
  - "**/*.py"
---

# Access control

A request is trusted only as far as the server checks it. These clauses keep every decision about who may see or change
a resource on the server, at the moment of the request, and keep a session from being stolen or replayed.

## A login, logout or session request is accepted only as `POST` with an exact same-origin `Origin` header.

Pack.

A `GET` login or logout can be fired by any image tag on another site. Comparing the whole `Origin` value with the app's
own origin stops cross-site requests that a cookie alone would let through.

## Every request handler authorizes the principal on the server against current grants, and a login or caller-supplied flag grants nothing.

Pack.

Being signed in says who someone is, not what they may do, and a field such as `is_admin` in the request is the caller's
claim. Look up the grant on the server for this principal and this resource on every request.

## Access scope is applied in the query before lookup, search, counting and pagination, never by filtering loaded results.

Pack.

Filtering after the load leaks through counts, page sizes and timing, and a forgotten filter leaks the rows themselves.
Put the owner or visibility condition in the `WHERE` clause that finds the rows.

## A missing credential yields 401, an unknown or hidden resource yields one identical 404, and 403 is used only for a visible resource.

Pack.

When a hidden resource answers 403 and a missing one answers 404, a caller can probe which ids exist. Return the same
404 body for both, and keep 403 for a resource the caller may see but not change.

## A response specific to one principal is never stored in a cache shared across principals.

Pack.

A shared cache keyed only by URL serves one user's data to the next. Mark such responses `Cache-Control: private` or
`no-store`, and key any server cache by the principal.
