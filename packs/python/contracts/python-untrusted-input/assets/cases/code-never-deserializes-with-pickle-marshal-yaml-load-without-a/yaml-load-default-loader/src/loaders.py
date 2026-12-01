"""Readers of stored files."""

import yaml


def read_config(*, text: str) -> dict:
    """Read a YAML document."""
    return yaml.load(text)
