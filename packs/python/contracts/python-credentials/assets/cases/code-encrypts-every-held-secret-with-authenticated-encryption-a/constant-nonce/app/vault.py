from cryptography.hazmat.primitives.ciphers.aead import AESGCM

NONCE = bytes(12)


def seal(*, key: bytes, plaintext: bytes) -> bytes:
    """Encrypt a secret."""
    return AESGCM(key).encrypt(NONCE, plaintext, None)
