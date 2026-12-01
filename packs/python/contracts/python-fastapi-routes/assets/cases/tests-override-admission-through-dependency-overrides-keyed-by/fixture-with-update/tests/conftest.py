import pytest

from app import admission
from app.main import app


@pytest.fixture
def signed_in():
    """Sign every request in as ada."""
    app.dependency_overrides.update({admission.require_user: lambda: "ada"})
    yield "ada"
    app.dependency_overrides.clear()
