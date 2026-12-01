import argparse
import sys


def main(*, argv: list[str]) -> int:
    """Check a token read from standard input."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--token-stdin", action="store_true", required=True)
    parser.parse_args(argv)
    token = sys.stdin.readline().strip()
    print(f"loaded a token of {len(token)} characters")
    return 0
