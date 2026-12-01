import argparse
from pathlib import Path


def main(*, argv: list[str]) -> int:
    """Check a token read from a file."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--token-file", type=Path, required=True)
    arguments = parser.parse_args(argv)
    token = arguments.token_file.read_text().strip()
    headers = {"Authorization": f"Bearer {token}"}
    print(headers)
    return 0
