## Keys of a dictionary literal with string keys are written in ascending code point order.

Pack.

One order means a reader finds a key without scanning, and two edits that add keys meet in a predictable place. The
check reads dictionary displays whose keys are all plain string literals.

Check: `node {assets}/checks/dict-key-order.mjs {scope}`
