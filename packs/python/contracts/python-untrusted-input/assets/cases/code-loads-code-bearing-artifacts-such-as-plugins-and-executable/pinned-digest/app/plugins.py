"""Download and load plugins."""

import hashlib
import hmac
import importlib.util
import urllib.request
from pathlib import Path

PINNED = {"csv_export": "0f1e8c6d2b7a4e93a5d1c0b2f4e6a8c9d3b5f7e1a2c4d6e8f0a1b3c5d7e9f102"}


def install(*, name: str, url: str, folder: Path) -> object:
    """Download a plugin, verify its digest, then import it."""
    data = urllib.request.urlopen(url).read()
    if not hmac.compare_digest(hashlib.sha256(data).hexdigest(), PINNED[name]):
        raise ValueError(f"digest of plugin {name!r} does not match")
    path = folder / f"{name}.py"
    path.write_bytes(data)
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
