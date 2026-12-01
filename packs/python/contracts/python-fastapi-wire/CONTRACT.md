---
name: python-fastapi-wire
description: FastAPI routes declare response models, operation IDs and one failure mapping.
governs:
  - "**/*.py"
---

# FastAPI wire format

What a FastAPI route sends and accepts is a contract with every client generated from its schema. These clauses keep
that schema declared, stable and free of storage objects and secrets.

## Every FastAPI route declares a response model through its return annotation or `response_model`.

Pack.

Without a response model, the schema says nothing about the body and FastAPI sends whatever the function returns. A
route with `status_code=204` has no body and is exempt.

Check: `node {assets}/checks/response-model.mjs {scope}`

## Every FastAPI route has a stable operation ID, set on the route or by `generate_unique_id_function`.

Pack.

Generated clients name their methods after operation IDs. FastAPI's default ID includes the path and method, so a path
change renames the client method.

Check: `node {assets}/checks/operation-id.mjs {scope}`

## A request model whose shape is closed forbids unexpected fields.

Pack.

A model that ignores unknown fields accepts a misspelled field as if it were absent. `model_config =
ConfigDict(extra="forbid")` turns the typo into a 422.

## A route never returns a storage object, an ORM object or an untyped dictionary as its response.

Pack.

A storage object sends every column, including ones added later, and couples the wire to the schema. Convert it to a
response model.

## A function that converts storage objects into a response model never queries, commits, calls clients or generates secrets.

Pack.

A conversion with side effects runs once per item, inside loops nobody expects to query. Keep it a pure mapping.

## A minted secret appears only in the response model of its minting route.

Pack.

A secret field on a shared model is one `return` away from leaking on every read route.

## Each domain failure maps to one HTTP status and one detail shape, in exactly one layer.

Pack.

When routes and services both translate errors, the same failure answers differently on different routes. Map domain
errors in one handler.

## Code catches an integrity error only around the write that can raise it, maps only the named constraint, and re-raises other causes.

Pack.

A broad `except IntegrityError` reports every constraint as the one the author expected, such as a foreign key failure
as a duplicate name.
