import os
import sys


def pytest_report_header() -> str:
    return f"{os.environ.get('PYTEST_CURRENT_TEST', '')} {'pytest' in sys.modules}"
