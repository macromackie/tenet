## A constant or field that must match a declared type is annotated, and `satisfies` is used only where later code reads the narrower type.

Pack.

An annotation checks the value where it is written. `satisfies` keeps the narrower literal type, which only pays off
when later code reads it.
