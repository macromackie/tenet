## Code never coerces a string or number to a boolean with `Boolean(x)` or `!!x`.

Pack.

`Boolean(count)` and `!!name` turn `0` and `''` into `false` without saying so. Compare explicitly, such as `count > 0`
or `name !== ''`.
