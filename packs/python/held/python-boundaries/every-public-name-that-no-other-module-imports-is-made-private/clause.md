## Every public name that no other module imports is made private with a leading underscore, except names in `__all__`.

Pack.

A public name is a promise to callers. A name nobody imports keeps that promise for no one and blocks a change. Mark it
private, or list it in `__all__` when it is a deliberate export.
