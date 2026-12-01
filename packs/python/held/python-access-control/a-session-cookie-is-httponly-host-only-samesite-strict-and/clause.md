## A session cookie is HttpOnly, host-only, `SameSite=Strict` and `Secure` outside loopback development, and carries no token in plain form.

Pack.

A cookie that scripts can read, that a sibling host receives, or that travels over plain HTTP hands the session to the
first page or network that sees it. Store an opaque session id or a sealed value, never the bearer token itself.
