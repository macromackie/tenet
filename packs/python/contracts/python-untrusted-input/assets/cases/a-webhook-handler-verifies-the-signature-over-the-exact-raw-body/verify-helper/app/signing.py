"""Signature check of webhook deliveries."""

import hashlib
import hmac


def is_valid(*, body: bytes, header: str, secret: bytes) -> bool:
    """Tell whether the header is the signature of the body."""
    computed = hmac.new(secret, body, hashlib.sha256).digest()
    return hmac.compare_digest(computed, bytes.fromhex(header))
