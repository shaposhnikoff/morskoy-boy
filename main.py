"""Single-process LAN server. Run with uv run main.py."""

import asyncio
import os
import secrets
import socket
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass, field
from ipaddress import ip_address
from pathlib import Path
from time import monotonic
from urllib.parse import urlsplit

import segno
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

from game import FLEETS, InvalidMove, Match, check

STATIC = Path(__file__).parent / "static"
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
TTL = 30 * 60


def lan_address():
    with suppress(OSError):
        for address in socket.gethostbyname_ex(socket.gethostname())[2]:
            ip = ip_address(address)
            if ip.is_private and not ip.is_loopback and not ip.is_link_local:
                return address
    return None


LAN = lan_address()


def invitation(ws, code):
    host = ws.url.netloc
    if LAN and ws.url.hostname in ("localhost", "127.0.0.1", "::1"):
        host = LAN + (f":{ws.url.port}" if ws.url.port else "")
    scheme = "https" if ws.url.scheme == "wss" else "http"
    base = os.getenv("PUBLIC_URL", f"{scheme}://{host}").rstrip("/")
    url = f"{base}/?room={code}"
    return {"url": url, "qr": segno.make_qr(url).png_data_uri(scale=5)}


@dataclass
class Room:
    code: str
    game: Match
    sockets: dict[int, WebSocket] = field(default_factory=dict)
    updated: float = field(default_factory=monotonic)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    async def broadcast(self):
        self.updated = monotonic()
        async with self.lock:
            for i, ws in list(self.sockets.items()):
                message = self.game.view(i)
                message.update(type="state", code=self.code, online=list(self.sockets))
                with suppress(WebSocketDisconnect, RuntimeError, OSError):
                    await ws.send_json(message)


rooms: dict[str, Room] = {}


async def cleanup():
    while True:
        await asyncio.sleep(60)
        for code, room in list(rooms.items()):
            if not room.sockets and monotonic() - room.updated >= TTL:
                del rooms[code]


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(cleanup())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def enter(data):
    action = data.get("action")
    check(action in ("create", "join", "resume"), "Сначала войдите в комнату")
    if action != "create":
        code = str(data.get("code", "")).strip().upper()
        check(code in rooms, "Комната не найдена. Проверьте код")
        room = rooms[code]
        if action == "resume":
            for i, player in enumerate(room.game.players):
                if data.get("token") == player.token:
                    return room, i
            raise InvalidMove("Сессия завершена")
    name = data.get("name")
    check(
        isinstance(name, str) and len(name.strip()) <= 18 and name.isprintable(),
        "Позывной должен содержать до 18 символов",
    )
    if action == "create":
        size = data.get("size")
        check(type(size) is int and size in FLEETS, "Недоступный размер поля")
        check(len(rooms) < 256, "Слишком много комнат. Попробуйте позже")
        while True:
            code = "".join(secrets.choice(ALPHABET) for _ in range(5))
            if code not in rooms:
                break
        rooms[code] = room = Room(code, Match(size))
    return room, room.game.add(name.strip() or f"Капитан {len(room.game.players) + 1}")


@app.websocket("/ws")
async def connect(ws: WebSocket):
    origin = ws.headers.get("origin")
    if origin and urlsplit(origin).netloc != ws.headers.get("host"):
        await ws.close(code=1008)
        return
    await ws.accept()
    room = None
    try:
        await ws.send_json({"type": "hello", "fleets": FLEETS})
        while True:
            data = None
            try:
                data = await ws.receive_json()
                check(isinstance(data, dict), "Неверный запрос")
                if room is None:
                    room, who = enter(data)
                    previous = room.sockets.get(who)
                    room.sockets[who] = ws
                    if previous:
                        with suppress(RuntimeError, OSError, WebSocketDisconnect):
                            await previous.close(code=4001)
                    await ws.send_json(
                        {
                            "type": "session",
                            "token": room.game.players[who].token,
                            "code": room.code,
                            **invitation(ws, room.code),
                        }
                    )
                elif room.sockets.get(who) is not ws:
                    return
                elif data.get("action") == "leave":
                    rooms.pop(room.code, None)
                    others = list(room.sockets.values())
                    room.sockets.clear()
                    for peer in others:
                        with suppress(RuntimeError, OSError, WebSocketDisconnect):
                            await peer.close(code=4002 if peer is ws else 4003)
                    return
                else:
                    if room.game.phase == "battle":
                        check(len(room.sockets) == 2, "Ждём подключения соперника")
                    room.game.play(who, data)
                await room.broadcast()
            except (ValueError, RecursionError, KeyError) as exc:
                resume = isinstance(data, dict) and data.get("action") == "resume"
                await ws.send_json(
                    {
                        "type": "error",
                        "reset": resume and room is None,
                        "text": str(exc) if isinstance(exc, InvalidMove) else "Неверный запрос",
                    }
                )
    except (WebSocketDisconnect, OSError):
        pass
    finally:
        if room and room.sockets.get(who) is ws:
            del room.sockets[who]
            await room.broadcast()


app.mount("/", StaticFiles(directory=STATIC, html=True))

if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    print(f"На этом компьютере: http://localhost:{port}", flush=True)
    if LAN:
        print(f"В локальной сети: http://{LAN}:{port}", flush=True)
    uvicorn.run(app, host=os.getenv("HOST", "0.0.0.0"), port=port, ws_max_size=16384)
