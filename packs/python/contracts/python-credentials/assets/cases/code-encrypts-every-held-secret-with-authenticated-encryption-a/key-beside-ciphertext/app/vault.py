import os
from dataclasses import dataclass

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


@dataclass(frozen=True)
class SecretRow:
    name: str
    key: bytes
    sealed: bytes


def store(*, name: str, plaintext: bytes, table: dict[str, SecretRow]) -> None:
    """Encrypt a secret and save it with its key."""
    key = AESGCM.generate_key(bit_length=256)
    nonce = os.urandom(12)
    table[name] = SecretRow(name=name, key=key, sealed=nonce + AESGCM(key).encrypt(nonce, plaintext, None))
