"""Relay one connection."""

import asyncio


class Relay:
    """A relay that serves each client on its own connection."""

    async def handle(  # ruff: ignore[too-many-positional-arguments]  # asyncio.start_server passes two positional streams
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        """Echo one line back to the client."""
        writer.write(await reader.readline())
        await writer.drain()
