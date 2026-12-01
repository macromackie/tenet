from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes


def seal(*, key: bytes, block: bytes) -> bytes:
    """Encrypt one 16-byte block of a secret."""
    encryptor = Cipher(algorithms.AES(key), modes.ECB()).encryptor()
    return encryptor.update(block) + encryptor.finalize()
