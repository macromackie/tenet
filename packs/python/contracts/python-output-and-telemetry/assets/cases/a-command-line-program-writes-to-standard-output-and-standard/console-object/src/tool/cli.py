"""The command line of the tool."""

from tool.output import result, status


def main(*, names: list[str]) -> None:
    """Greet each name."""
    for name in names:
        status.print(f"greeting {name}")
        result.print(f"hello {name}")
