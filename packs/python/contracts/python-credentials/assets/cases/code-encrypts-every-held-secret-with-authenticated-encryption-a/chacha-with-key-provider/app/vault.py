import secrets
from typing import Protocol

from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305


class KeyProvider(Protocol):
    def data_key(self) -> bytes: ...


def seal(*, keys: KeyProvider, plaintext: bytes, table: dict[str, bytes], name: str) -> None:
    """Encrypt a secret into the table; only the ciphertext is stored."""
    nonce = secrets.token_bytes(12)
    table[name] = nonce + ChaCha20Poly1305(keys.data_key()).encrypt(nonce, plaintext, name.encode())
