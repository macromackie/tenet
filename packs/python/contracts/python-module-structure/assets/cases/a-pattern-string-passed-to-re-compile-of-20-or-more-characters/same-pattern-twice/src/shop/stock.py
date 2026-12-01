"""Stock."""

import re

SKU_PATTERN = re.compile(r"^[A-Z]{2}-\d{4}-[a-z]{3}$", re.ASCII)
