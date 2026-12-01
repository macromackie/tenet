import hashlib

REJECTED = frozenset({"ecb", "md5", "sha1"})
ALGORITHM = "sha256"


def key_digest(*, key: str) -> str:
    """Digest an API key; md5, sha1 and the ECB mode are never used."""
    md5_forbidden = ALGORITHM in REJECTED
    if md5_forbidden:
        raise ValueError("weak algorithm")
    # hashlib.new("sha256") is the same digest as hashlib.sha256
    return hashlib.new(ALGORITHM, key.encode()).hexdigest()
