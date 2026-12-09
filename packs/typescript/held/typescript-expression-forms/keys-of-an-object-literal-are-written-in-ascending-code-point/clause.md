## Keys of an object literal are written in ascending code point order, with spread elements splitting the groups.

Pack.

Sorted keys have one place for each new key, so two people adding keys do not collide, and a reader finds a key without
scanning.

Check: `node {assets}/checks/object-key-order.mjs {scope}`
