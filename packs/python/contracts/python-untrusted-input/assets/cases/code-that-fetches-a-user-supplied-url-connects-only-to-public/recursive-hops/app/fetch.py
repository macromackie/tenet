"""Fetch a URL given by a user."""

import ipaddress
import socket
from urllib.parse import urljoin, urlsplit, urlunsplit

import urllib3

DEFAULT_PORTS = {"http": 80, "https": 443}


def checked_address(*, host: str, port: int) -> str:
    """Return the first address of the host once every one of them is public."""
    infos = socket.getaddrinfo(host, port)
    if any(not ipaddress.ip_address(info[4][0]).is_global for info in infos):
        raise ValueError(f"cannot fetch non-public address of {host!r}")
    return infos[0][4][0]


def hop(*, url: str, hops_left: int) -> bytes:
    """Fetch one hop from its checked address, then follow a redirect with one hop fewer."""
    if hops_left == 0:
        raise ValueError("too many redirects")
    parts = urlsplit(url)
    port = parts.port or DEFAULT_PORTS[parts.scheme]
    address = checked_address(host=parts.hostname, port=port)
    pool = urllib3.HTTPConnectionPool(address, port)
    if parts.scheme == "https":
        pool = urllib3.HTTPSConnectionPool(address, port, server_hostname=parts.hostname, assert_hostname=parts.hostname)
    target = urlunsplit(("", "", parts.path or "/", parts.query, ""))
    response = pool.urlopen("GET", target, headers={"Host": parts.netloc}, redirect=False, retries=False, timeout=5)
    location = response.get_redirect_location()
    if not location:
        return response.data
    return hop(url=urljoin(url, location), hops_left=hops_left - 1)


def fetch(*, url: str) -> bytes:
    """Return the body of a URL."""
    return hop(url=url, hops_left=3)
