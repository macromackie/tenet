import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def seal(*, key: bytes, plaintext: bytes) -> bytes:
    """Encrypt a secret; the nonce travels in front of the ciphertext."""
    nonce = os.urandom(12)
    return nonce + AESGCM(key).encrypt(nonce, plaintext, None)


def open_sealed(*, key: bytes, sealed: bytes) -> bytes:
    """Decrypt and authenticate a sealed secret."""
    return AESGCM(key).decrypt(sealed[:12], sealed[12:], None)
