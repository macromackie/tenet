"""Helpers that run text sent by callers."""


def calculate(*, formula: str) -> float:
    """Return the value of a formula such as 2 * 3."""
    return eval(formula)


def run_script(*, script: str) -> None:
    """Run a script."""
    exec(script, {})
