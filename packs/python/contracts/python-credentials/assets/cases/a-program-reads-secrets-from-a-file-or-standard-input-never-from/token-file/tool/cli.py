import argparse
from pathlib import Path


def main(*, argv: list[str]) -> int:
    """Check a token read from a file."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--token-file", type=Path, required=True)
    arguments = parser.parse_args(argv)
    token = arguments.token_file.read_text().strip()
    print(f"loaded a token of {len(token)} characters")
    return 0
