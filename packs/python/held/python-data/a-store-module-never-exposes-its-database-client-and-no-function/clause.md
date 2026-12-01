## A store module never exposes its database client, and no function runs SQL text that its caller supplies.

Pack.

A store that hands out its connection, or runs whatever text it is given, no longer owns its tables. Callers then depend
on the schema directly.
