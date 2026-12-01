## A package lists its supported entry points in the `exports` map of its `package.json`.

Pack.

The `exports` map is the package's public surface: Node and bundlers refuse every path it leaves out. Listing the entry
points makes the boundary a fact instead of a convention.
