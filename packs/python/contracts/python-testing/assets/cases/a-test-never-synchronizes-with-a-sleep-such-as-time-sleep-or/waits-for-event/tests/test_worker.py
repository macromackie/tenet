import threading


def test_worker_finishes() -> None:
    done = threading.Event()
    worker = threading.Thread(target=done.set)
    worker.start()
    assert done.wait(timeout=5)
    worker.join()
