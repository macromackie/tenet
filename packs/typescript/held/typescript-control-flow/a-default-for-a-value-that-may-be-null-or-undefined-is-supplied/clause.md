## A default for a value that may be `null` or `undefined` is supplied with `??`, never `||`, outside a condition.

Pack.

`||` replaces `0`, `''` and `false` as well as a missing value, which is rarely what the default meant. `??` replaces
only `null` and `undefined`.
