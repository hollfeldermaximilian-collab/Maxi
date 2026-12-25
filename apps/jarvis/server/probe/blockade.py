"""Misst, wie lange OpenJarvis beim Warten auf Claude den ganzen Server anhält (braucht claude.py auf Port 8899)."""
import asyncio
import os
import time

os.environ.update(ANTHROPIC_API_KEY="probe", ANTHROPIC_BASE_URL="http://127.0.0.1:8899")
from openjarvis.core.types import Message, Role  # noqa: E402
from openjarvis.engine.cloud import CloudEngine  # noqa: E402


async def main():
    luecken = []

    async def puls():
        zuletzt = time.perf_counter()
        while True:
            await asyncio.sleep(0.02)
            jetzt = time.perf_counter()
            luecken.append(jetzt - zuletzt)
            zuletzt = jetzt

    p = asyncio.create_task(puls())
    await asyncio.sleep(0.1)
    motor = CloudEngine()  # lädt die Anthropic-Bibliothek; im Betrieb geschieht das beim Start, zählt hier also nicht
    await asyncio.sleep(0.1)
    for durchgang in ("erster Aufruf", "danach"):
        luecken.clear()
        async for _ in motor.stream([Message(Role.USER, "hi")], model="claude-opus-5-6", max_tokens=100):
            await asyncio.sleep(0)
        await asyncio.sleep(0.05)  # damit der Puls eine Blockade am Ende noch bemerkt
        print(f"Längste Blockade, {durchgang}: {max(luecken) * 1000:.0f} ms")
    p.cancel()


asyncio.run(main())
