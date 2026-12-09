## The fields of a struct and the variants of an enum are declared in ascending code point order.

Pack.

A fixed order makes a field easy to find and a merge easy to resolve, and it ends arguments about where a new field
goes.

Check: `node {assets}/checks/sorted-members.mjs {scope}`
