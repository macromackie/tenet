import threading

from app.backoff import FakeClock, wait_and_retry


def test_worker_finishes() -> None:
    done = threading.Event()
    worker = threading.Thread(target=done.set)
    worker.start()
    assert done.wait(timeout=5)
    worker.join()


def test_backoff_waits_once() -> None:
    clock = FakeClock()
    wait_and_retry(clock=clock)
    assert clock.slept == [1.0]
