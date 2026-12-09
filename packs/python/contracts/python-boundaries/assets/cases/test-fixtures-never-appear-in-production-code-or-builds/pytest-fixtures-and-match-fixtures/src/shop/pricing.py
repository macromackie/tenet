from shop.fixtures import Fixture


def ticket_title(*, fixture: Fixture) -> str:
    """Name the ticket for a match."""
    return f"{fixture.home} v {fixture.away}"
