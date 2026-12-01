"""Readers of stored files. They never call pickle.loads."""

import json

import torch as t
import yaml as y


class StrictLoader(y.CSafeLoader):
    """A safe loader of this project."""


def load(*, path: str) -> dict:
    """Read a JSON file; this is not pickle.load."""
    with open(path) as handle:
        return json.load(handle)


def read_config(*, text: str) -> dict:
    """Read a YAML document."""
    return y.load(text, StrictLoader)


def read_weights(*, path: str) -> dict:
    """Read model weights."""
    return t.load(path, map_location="cpu", weights_only=True)
