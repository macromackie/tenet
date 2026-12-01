import os

from app.vault import seal


def store_secret(*, plaintext: bytes, table: dict[str, bytes]) -> None:
    """Keep the sealed secret in the table; the key never enters it."""
    key = bytes.fromhex(os.environ["VAULT_KEY_HEX"])
    table["api-token"] = seal(key=key, plaintext=plaintext)
