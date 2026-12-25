"""Stellt den Claude-Dienst nach, um OpenJarvis ohne Schlüssel und ohne Kosten zu prüfen.

Antwortet langsam, damit Blockaden auffallen. Bietet die Anfrage das Werkzeug `wetter` an, wird es einmal gerufen.
Start: uvicorn claude:app --port 8899
"""
import asyncio
import json

from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse

app = FastAPI()


@app.post("/v1/messages")
async def messages(anfrage: Request):
    b = await anfrage.json()
    letzte = b["messages"][-1]["content"]
    fertig = isinstance(letzte, list) and any(x.get("type") == "tool_result" for x in letzte)
    ruft = not fertig and any(w.get("name") == "wetter" for w in b.get("tools", []))

    async def strom():
        def e(art, **k):
            return f"event: {art}\ndata: {json.dumps({'type': art, **k})}\n\n"

        yield e("message_start", message={"id": "msg_1", "type": "message", "role": "assistant", "model": b["model"], "content": [],
                                          "stop_reason": None, "stop_sequence": None, "usage": {"input_tokens": 5, "output_tokens": 1}})
        if ruft:
            block, art, stuecke = {"type": "tool_use", "id": "toolu_1", "name": "wetter", "input": {}}, "input_json_delta", ['{"ort": ', '"Köln"}']
        else:
            block, art, stuecke = {"type": "text", "text": ""}, "text_delta", ["Schön ", "in Köln", ", Sir."]
        yield e("content_block_start", index=0, content_block=block)
        for s in stuecke:
            await asyncio.sleep(0.5)
            yield e("content_block_delta", index=0, delta={"type": art, "partial_json" if ruft else "text": s})
        yield e("content_block_stop", index=0)
        yield e("message_delta", delta={"stop_reason": "tool_use" if ruft else "end_turn", "stop_sequence": None}, usage={"output_tokens": 9})
        yield e("message_stop")

    return StreamingResponse(strom(), media_type="text/event-stream")
