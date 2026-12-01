"""The command line of the tool."""

from tool import output


def main(*, names: list[str]) -> None:
    """Greet each name."""
    for name in names:
        output.result(text=f"hello {name}")
    print(f"greeted {len(names)} names")
