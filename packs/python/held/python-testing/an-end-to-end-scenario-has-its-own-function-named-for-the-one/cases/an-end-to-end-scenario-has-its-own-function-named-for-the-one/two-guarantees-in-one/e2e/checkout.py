"""End-to-end checks of checkout against a local server: run with `python e2e/checkout.py`."""

from e2e.harness import Server, start_server


def check_orders(*, server: Server) -> None:
    paid = server.post("/orders", {"sku": "a", "paid": True})
    assert server.get(f"/warehouse/{paid['id']}")["status"] == "queued"
    unpaid = server.post("/orders", {"sku": "a", "paid": False})
    assert server.get(f"/warehouse/{unpaid['id']}")["status"] == "held"


def main() -> None:
    server = start_server()
    try:
        check_orders(server=server)
    finally:
        server.stop()


if __name__ == "__main__":
    main()
