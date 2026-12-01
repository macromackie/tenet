"""Fetch a URL given by a user."""

import ipaddress
import socket
from urllib.parse import urljoin, urlsplit

import urllib3

MAX_HOPS = 3
DEFAULT_PORTS = {"http": 80, "https": 443}


def resolve_public(*, host: str, port: int) -> str:
    """Return the address to connect to, raising unless every address of the host is public."""
    addresses = [info[4][0] for info in socket.getaddrinfo(host, port)]
    for address in addresses:
        if not ipaddress.ip_address(address).is_global:
            raise ValueError(f"cannot fetch non-public address of {host!r}")
    return addresses[0]


def get_pinned(*, url: str) -> urllib3.BaseHTTPResponse:
    """GET a URL from the address that was checked, so a second lookup cannot change it."""
    parts = urlsplit(url)
    port = parts.port or DEFAULT_PORTS[parts.scheme]
    address = resolve_public(host=parts.hostname, port=port)
    if parts.scheme == "https":
        pool = urllib3.HTTPSConnectionPool(address, port, server_hostname=parts.hostname, assert_hostname=parts.hostname)
    else:
        pool = urllib3.HTTPConnectionPool(address, port)
    target = parts.path or "/"
    if parts.query:
        target = f"{target}?{parts.query}"
    return pool.urlopen("GET", target, headers={"Host": parts.netloc}, redirect=False, retries=False, timeout=5)


def fetch(*, url: str) -> bytes:
    """Return the body of a URL, checking each redirect."""
    for _ in range(MAX_HOPS):
        response = get_pinned(url=url)
        location = response.get_redirect_location()
        if not location:
            return response.data
        url = urljoin(url, location)
    raise ValueError("too many redirects")
