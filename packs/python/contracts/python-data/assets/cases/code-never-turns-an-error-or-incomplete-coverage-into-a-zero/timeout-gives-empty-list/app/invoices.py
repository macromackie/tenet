from app.billing_api import BillingClient, Invoice


def list_invoices(*, client: BillingClient, customer_id: str) -> list[Invoice]:
    """The invoices of a customer."""
    try:
        return client.fetch_invoices(customer_id=customer_id, timeout=2.0)
    except TimeoutError:
        return []
