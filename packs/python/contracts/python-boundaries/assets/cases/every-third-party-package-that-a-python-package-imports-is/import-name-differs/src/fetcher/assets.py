import os
from pathlib import Path

import yaml
from PIL import Image

from fetcher.paths import ROOT


def thumbnail(*, name: str) -> tuple[int, int]:
    """Read the size of a configured image."""
    config = yaml.safe_load(Path(os.fspath(ROOT / "assets.yaml")).read_text())
    return Image.open(ROOT / config[name]).size
