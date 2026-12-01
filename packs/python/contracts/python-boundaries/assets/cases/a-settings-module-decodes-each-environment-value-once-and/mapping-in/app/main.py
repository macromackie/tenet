import os

from app.server import start
from app.settings import Settings


def main() -> str:
    """Decode once and hand the settings inward."""
    return start(settings=Settings.decode(environment=os.environ))
