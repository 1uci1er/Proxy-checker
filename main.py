from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from typing import List, Optional
import asyncio

from proxy_checker import check_proxies, ProxyType

app = FastAPI(title="Proxy Checker")
app.mount("/static", StaticFiles(directory="static"), name="static")


@app.get("/")
async def index():
    return FileResponse("static/index.html")


class CheckConfig(BaseModel):
    proxies: List[str]
    protocol: str = "http"          # http | socks4 | socks5
    concurrency: int = 100
    timeout: float = 10.0


TYPE_MAP = {
    "http": ProxyType.HTTP,
    "socks4": ProxyType.SOCKS4,
    "socks5": ProxyType.SOCKS5,
}


@app.websocket("/ws/check")
async def ws_check(websocket: WebSocket):
    await websocket.accept()
    try:
        raw = await websocket.receive_json()
        config = CheckConfig(**raw)
        ptype = TYPE_MAP.get(config.protocol.lower(), ProxyType.HTTP)

        await websocket.send_json({
            "type": "started",
            "total": len(config.proxies),
            "protocol": config.protocol,
        })

        checked = 0
        working = 0

        async for result in check_proxies(
            config.proxies,
            ptype,
            concurrency=config.concurrency,
            timeout=config.timeout,
        ):
            checked += 1
            if result.is_alive:
                working += 1

            # Use getattr so the stream never crashes on a missing field
            await websocket.send_json({
                "type": "result",
                "address": getattr(result, "address", ""),
                "is_alive": bool(getattr(result, "is_alive", False)),
                "latency_ms": getattr(result, "latency_ms", None),
                "country": getattr(result, "country", "") or "",
                "country_code": getattr(result, "country_code", "") or "",
                "anonymity": getattr(result, "anonymity", "") or "",
                "protocol": ptype.name,
                "checked": checked,
                "working": working,
            })

        await websocket.send_json({
            "type": "done",
            "checked": checked,
            "working": working,
        })

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        try:
            await websocket.send_json({"type": "error", "message": str(exc)})
        except Exception:
            pass
