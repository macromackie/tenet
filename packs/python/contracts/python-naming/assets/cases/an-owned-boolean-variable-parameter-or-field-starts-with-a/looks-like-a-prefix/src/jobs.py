"""Select jobs to run."""


def select_jobs(*, names: list[str]) -> list[str]:
    """Return the names of the jobs worth running."""
    isolated = True
    return names if isolated else []
