"""Download and load plugins."""

import importlib.util
import urllib.request
from pathlib import Path


def install(*, name: str, url: str, folder: Path) -> object:
    """Download a plugin and import it."""
    path = folder / f"{name}.py"
    path.write_bytes(urllib.request.urlopen(url).read())
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
