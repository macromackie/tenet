"""End-to-end checks of checkout against a local server: run with `python e2e/checkout.py`."""

from e2e.harness import start_server


def main() -> None:
    server = start_server()
    try:
        paid = server.post("/orders", {"sku": "a", "paid": True})
        assert server.get(f"/warehouse/{paid['id']}")["status"] == "queued"
        unpaid = server.post("/orders", {"sku": "a", "paid": False})
        assert server.get(f"/warehouse/{unpaid['id']}")["status"] == "held"
    finally:
        server.stop()


if __name__ == "__main__":
    main()
