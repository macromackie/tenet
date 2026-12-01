---
name: python-fastapi-routes
description: FastAPI resources follow one folder layout and declare route admission as shared named dependencies.
governs:
  - "**/*.py"
---

# FastAPI routes

A resource that always has the same files, and routes whose admission is declared in one place, let a reader find any
route's rules without searching. These clauses fix the layout of a FastAPI resource folder and how its routes are
admitted and tested.

## A FastAPI resource folder holds only the modules `router.py`, `schemas.py`, `queries.py` and `service.py`.

Pack.

A fixed set of modules tells a reader where each kind of code lives. A resource folder is a folder that holds a
`router.py`; `__init__.py` is allowed beside them.

Check: `node {assets}/checks/resource-modules.mjs {scope}`

## A `router.py` module never imports a database session type and never builds a database statement.

Pack.

A router translates HTTP to calls and back. Statements in it mix the wire with the schema, so neither can change alone.

Check: `node {assets}/checks/router-database.mjs {scope}`

## A `queries.py` function never creates, commits or closes a database session.

Pack.

A query function that manages its session cannot be combined with another in one transaction. The caller owns the
session and its commit.

Check: `node {assets}/checks/query-sessions.mjs {scope}`

## A resource module never imports from a sibling resource folder or from another resource's `router.py` for shared names.

Pack.

Imports between resources tie them together, so one cannot change or move alone. Move what two resources share into a
shared module.

## A route with a static path segment is registered before a parameterized route that would match it.

Pack.

FastAPI matches routes in registration order, so `/items/{item_id}` registered first swallows `/items/export`. Register
the static path first.

## Each router is mounted once with `include_router`, and tags are declared only on the parent router.

Pack.

A router mounted twice serves every route at two paths. Tags declared at several levels add up and scatter the generated
docs.

## Every route declares its admission as a named dependency imported from one shared admission-policy module.

Pack.

One module that lists the admission rules lets a reviewer check every route's access in one file. An inline check in a
handler is easy to forget on the next route.

## A query, update or delete statement applies the owner or visibility scope itself, and code never loads an unscoped row to compare its owner afterwards.

Pack.

Loading first and comparing later leaks existence through timing and errors, and the comparison is skipped the first
time someone forgets it. Put the scope in the statement.

## Tests override admission through `dependency_overrides` keyed by the shared dependency, never by patching modules.

Pack.

`dependency_overrides` replaces exactly the dependency the routes use, and fails when that dependency changes. A patch
by import path can stop applying without notice.
