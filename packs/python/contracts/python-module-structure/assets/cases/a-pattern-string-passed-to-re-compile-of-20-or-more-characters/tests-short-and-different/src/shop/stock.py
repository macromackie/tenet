"""Stock."""

import re

CODE = re.compile(r"^[A-Z]{2}-\d{4}$")
LOCATION = re.compile(r"^[A-Z]{2}-\d{4}-[a-z]{4}$")
