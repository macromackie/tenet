"""Fetch a URL given by a user."""

import ipaddress
import socket
from urllib.parse import urlparse

import requests


def fetch(*, url: str) -> bytes:
    """Return the body of a URL."""
    host = urlparse(url).hostname
    for info in socket.getaddrinfo(host, None):
        if not ipaddress.ip_address(info[4][0]).is_global:
            raise ValueError(f"cannot fetch non-public address of {host!r}")
    return requests.get(url, allow_redirects=True, timeout=5).content
