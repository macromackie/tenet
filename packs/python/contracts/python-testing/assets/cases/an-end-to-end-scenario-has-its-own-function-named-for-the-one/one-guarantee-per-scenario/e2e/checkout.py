"""End-to-end checks of checkout against a local server: run with `python e2e/checkout.py`."""

from e2e.harness import Server, start_server


def check_paid_order_reaches_the_warehouse(*, server: Server) -> None:
    order = server.post("/orders", {"sku": "a", "paid": True})
    assert server.get(f"/warehouse/{order['id']}")["status"] == "queued"


def check_unpaid_order_is_held(*, server: Server) -> None:
    order = server.post("/orders", {"sku": "a", "paid": False})
    assert server.get(f"/warehouse/{order['id']}")["status"] == "held"


def main() -> None:
    server = start_server()
    try:
        check_paid_order_reaches_the_warehouse(server=server)
        check_unpaid_order_is_held(server=server)
    finally:
        server.stop()


if __name__ == "__main__":
    main()
