import threading
import time


def test_worker_finishes() -> None:
    results = []
    worker = threading.Thread(target=lambda: results.append(1))
    worker.start()
    time.sleep(0.5)
    assert results == [1]
