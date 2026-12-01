## A lookup that code fills at run time is a `Map`, never an object assigned through a non-literal key.

Pack.

An object used as a map inherits keys such as `constructor`, and a key from input can shadow them. A `Map` holds exactly
the keys put in it.
