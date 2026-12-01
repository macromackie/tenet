"""Parse the arguments of the layout check."""

import argparse


# jscpd:ignore-start -- duplication -- Each standalone checker carries its own argument parser.
def parse_arguments(*, argv: list[str]) -> argparse.Namespace:
    """Return the parsed arguments."""
    parser = argparse.ArgumentParser()
    parser.add_argument("paths", nargs="*")

    return parser.parse_args(argv)
# jscpd:ignore-end
