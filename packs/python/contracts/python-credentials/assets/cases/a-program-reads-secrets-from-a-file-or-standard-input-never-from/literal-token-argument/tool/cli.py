import argparse


def main(*, argv: list[str]) -> int:
    """Check a token given on the command line."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--token", required=True)
    arguments = parser.parse_args(argv)
    print(f"loaded a token of {len(arguments.token)} characters")
    return 0
