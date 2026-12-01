"""Select jobs to run."""


def select_jobs(*, names: list[str], verbose: bool = False) -> list[str]:
    """Return the names of the jobs worth running."""
    if verbose:
        return names

    return names[:1]
