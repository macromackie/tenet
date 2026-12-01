import asyncio
from asyncio import sleep as pause


async def test_queue_delivers() -> None:
    queue: asyncio.Queue[int] = asyncio.Queue()
    asyncio.get_running_loop().call_soon(queue.put_nowait, 1)
    await pause(0.1)
    assert queue.qsize() == 1
