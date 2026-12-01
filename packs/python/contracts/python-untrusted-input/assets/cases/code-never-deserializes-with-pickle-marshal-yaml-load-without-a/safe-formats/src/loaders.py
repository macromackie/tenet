"""Readers of stored files."""

import json

import torch
import yaml


def read_settings(*, text: str) -> dict:
    """Read settings written as JSON."""
    return json.loads(text)


def read_config(*, text: str) -> dict:
    """Read a YAML document."""
    return yaml.safe_load(text)


def read_strict_config(*, text: str) -> dict:
    """Read a YAML document with the safe loader named."""
    return yaml.load(text, Loader=yaml.SafeLoader)


def read_weights(*, path: str) -> dict:
    """Read model weights."""
    return torch.load(path, weights_only=True)
