import threading

LEDGER_LOCK = threading.Lock()


def append_entry(*, ledger: list[str], entry: str) -> None:
    """Append one entry under the ledger lock."""
    LEDGER_LOCK.acquire()
    ledger.append(entry.strip().upper())
    LEDGER_LOCK.release()
