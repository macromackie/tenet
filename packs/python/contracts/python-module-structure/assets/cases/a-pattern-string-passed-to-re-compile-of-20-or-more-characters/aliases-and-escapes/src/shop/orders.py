"""Orders."""

import re as regex

SKU = regex.compile(r"^[A-Z]{2}-\d{4}-[a-z]{3}$")
