## Access scope is applied in the query before lookup, search, counting and pagination, never by filtering loaded results.

Pack.

Filtering after the query leaks counts, page sizes and timings of records the caller may not see, and is easy to forget
on one path. Put the scope in the `WHERE` clause.
