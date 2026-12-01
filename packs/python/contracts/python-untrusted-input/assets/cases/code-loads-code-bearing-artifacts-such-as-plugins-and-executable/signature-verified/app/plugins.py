"""Load plugins signed by the vendor."""

import importlib.util
import tempfile
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

VENDOR_KEY = Ed25519PublicKey.from_public_bytes(bytes.fromhex("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"))


def load_signed(*, path: Path, signature: bytes) -> object:
    """Import a plugin after checking the vendor signature of its bytes, from a private copy of those same bytes."""
    data = path.read_bytes()
    VENDOR_KEY.verify(signature, data)
    verified = Path(tempfile.mkdtemp()) / path.name
    verified.write_bytes(data)
    spec = importlib.util.spec_from_file_location(path.stem, verified)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
