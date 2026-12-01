import uuid

IMPORT_NAMESPACE = uuid.UUID("6ba7b810-9dad-11d1-80b4-00c04fd430c8")


def new_order_id() -> uuid.UUID:
    """The id of an order a customer just placed."""
    return uuid.uuid4()


def imported_order_id(*, external_id: str) -> uuid.UUID:
    """The id of an order imported from the legacy system; a second import gives the same id."""
    return uuid.uuid5(IMPORT_NAMESPACE, external_id)
