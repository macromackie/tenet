## A secret wrapper type such as a redacted value is unwrapped only at the call that uses the secret.

Pack.

The wrapper keeps the secret out of `Debug` output and logs. Unwrapping it early spreads the plain value through code
that does not need it.
