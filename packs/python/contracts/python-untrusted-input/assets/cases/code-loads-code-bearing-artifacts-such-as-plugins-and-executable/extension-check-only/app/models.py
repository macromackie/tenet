"""Load models that users upload."""

from pathlib import Path

import joblib


def load_uploaded_model(*, path: Path) -> object:
    """Load a model saved by a user."""
    if path.suffix != ".joblib":
        raise ValueError(f"cannot load model file {path.name!r}")
    return joblib.load(path)
