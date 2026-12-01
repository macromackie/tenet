"""Readers of stored files."""

import torch


def read_checkpoint(*, path: str) -> dict:
    """Read a training checkpoint."""
    return torch.load(path, map_location="cpu")
