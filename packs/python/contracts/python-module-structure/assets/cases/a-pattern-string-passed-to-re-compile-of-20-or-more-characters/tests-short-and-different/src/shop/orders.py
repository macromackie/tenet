"""Orders."""

import re

SKU = re.compile(r"^[A-Z]{2}-\d{4}-[a-z]{3}$")
CODE = re.compile(r"^[A-Z]{2}-\d{4}$")
