## A session cookie is HttpOnly, host-only, `SameSite=Strict` and `Secure` outside loopback development, and carries no token in plain form.

Pack.

A cookie that scripts can read, that other hosts receive, or that cross-site requests carry hands the session to an
attacker. Store an opaque session id in it and keep the token on the server.
