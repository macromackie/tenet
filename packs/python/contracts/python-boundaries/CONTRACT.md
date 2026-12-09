---
name: python-boundaries
description: Python packages import declared dependencies, read the environment in one settings module and inject clients.
governs:
  - "**/*.py"
  - "**/pyproject.toml"
---

# Boundaries

A package that reads its own environment, reaches into a sibling's private modules or builds its own clients cannot be
tested or moved alone. Keep every package explicit, composable, and hermetic, converging on one canonical path for
configuration, dependencies, and injected clients so people and agents see every external input at the boundary. These
clauses keep configuration, dependencies and clients flowing in from one place.

## Code reads `os.environ`, `os.getenv` and `sys.argv` only in a settings module.

Pack.

A value read deep in the code is an input no caller can see or set in a test. A settings module is a file whose name or
folder is `settings`, and the entry point passes what it decodes inward.

Check: `node {assets}/checks/environment-reads.mjs {scope}`

## A settings module decodes each environment value once and returns one typed settings object that other code receives as an input.

Pack.

Each extra read of the environment is another place where a missing or malformed value is found late and differently.
Decode once at start-up into a model, so a bad value fails before any work starts.

## A package imports another package only through its declared dependency and public module, never through its private modules.

Pack.

A private module is free to change, so an import of it couples two packages without either one saying so. Import what
the other package exports, and declare it as a dependency.

## A production client is constructed at the composition root, never inside a route, service or job and never at import time.

Pack.

A client built inside the code that uses it cannot be replaced in a test, and one built at import time opens connections
before configuration is read. Build clients once at start-up and pass them in.

## A consumer annotates a client with an abstract type, an `abc.ABC` or `typing.Protocol`, rather than the production class.

Pack.

Annotating with the production class ties the consumer to one implementation and its imports. An abstract type names
exactly the operations the consumer needs, so a test or a second provider can supply them.

## A consumer never branches on which client implementation it received, such as with `isinstance`.

Pack.

A branch on the implementation undoes the abstraction: every new implementation must then be taught to each consumer.
Put the difference behind a method of the abstract type.

## Tests substitute a client by injecting an implementation of its abstract type, never by patching with `unittest.mock.patch`.

Pack.

Patching replaces a name by its import path, so a moved import silently stops the patch from applying and the test
reaches the real client. An injected fake breaks loudly when the interface changes.

Check: `node {assets}/checks/no-mock-patch.mjs {scope}`

## Test fixtures never appear in production code or builds.

Pack.

Fixtures carry fake users, keys and shortcuts. Imported by production code, they ship and can be reached at run time.

Check: `node {assets}/checks/no-test-fixtures.mjs {scope}`

## Every third-party package that a Python package imports is declared in its own `pyproject.toml`.

Pack.

An import that works only because a sibling package pulled the dependency in breaks when that sibling drops it, or when
the package is installed alone.

Check: `node {assets}/checks/undeclared-dependencies.mjs {scope}`
