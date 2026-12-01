---
name: rust-access-control
description: Rust servers authorize every request from current grants and keep sessions safe.
governs:
  - "**/*.rs"
---

# Access control

A server decides who may do what on every request, from grants it holds now. Access that a client claims, or that a
login once gave, is not access. These clauses are settled by reading, because a script cannot follow a request to its
authorization check.

## Every request handler authorizes the principal on the server against current grants, and a login or caller-supplied flag grants nothing.

Pack.

A flag in the request, or the fact that a user logged in once, says nothing about what they may do now. Load the
principal's grants on the server and check the action against them in every handler.

## Access scope is applied in the query before lookup, search, counting and pagination, never by filtering loaded results.

Pack.

Filtering after the load leaks counts and page sizes, and a bug in the filter leaks rows. Put the scope in the `WHERE`
clause, so a row the principal may not see is never read.

## A missing credential yields 401, an unknown or hidden resource yields one identical 404, and 403 is used only for a visible resource.

Pack.

A 403 for a resource the caller cannot see tells them it exists. Answer a hidden resource exactly like a missing one,
and keep 403 for a resource the caller can see but may not change.

## A response specific to one principal is never stored in a cache shared across principals.

Pack.

A shared cache keyed only by URL serves one user's data to the next. Mark such a response `private`, or key the cache by
principal.
