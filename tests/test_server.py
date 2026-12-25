import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from main import app, rooms


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    rooms.clear()


def enter(ws, action, **kw):
    assert ws.receive_json()["type"] == "hello"
    ws.send_json({"action": action, "name": "Игрок", **kw})
    session = ws.receive_json()
    assert session["type"] == "session"
    return session, ws.receive_json()


def test_join_disconnect_resume_leave(client):
    with client.websocket_connect("/ws") as a:
        session, first = enter(a, "create", size=8)
        code = session["code"]
        assert session["url"].endswith("/?room=" + code)
        assert session["qr"].startswith("data:image/png")
        assert first["players"][0]["board"]["ships"]
        with client.websocket_connect("/ws") as b:
            peer, second = enter(b, "join", code=code.lower())
            assert second["players"][0]["board"]["ships"] == []
            assert a.receive_json()["players"][1]["board"]["ships"] == []
            with client.websocket_connect("/ws") as c:
                c.receive_json()
                for data in [{"action": "join", "name": "3"}, {"action": "resume", "token": "bad"}]:
                    c.send_json({"code": code, **data})
                    assert c.receive_json()["type"] == "error"
            for player in (a, b):
                player.send_json({"action": "ready"})
                assert a.receive_json()["phase"] == b.receive_json()["phase"]
        assert a.receive_json()["online"] == [0]
        a.send_json({"action": "fire", "cell": 10})
        assert a.receive_json()["type"] == "error"
        with client.websocket_connect("/ws") as b:
            _, rejoined = enter(b, "resume", code=code, token=peer["token"])
            assert rejoined["phase"] == "battle"
            assert rejoined["players"][1]["board"] == second["players"][1]["board"]
            assert a.receive_json()["online"] == [0, 1]
            a.send_json({"action": "fire", "cell": 10})
            assert a.receive_json()["history"] == b.receive_json()["history"]
            a.send_json({"action": "leave"})
            with pytest.raises(WebSocketDisconnect) as exc:
                b.receive_json()
            assert exc.value.code == 4003
            assert code not in rooms


def test_invalid_requests(client):
    with client.websocket_connect("/ws") as ws:
        ws.receive_json()
        for size in [7, 13, 10.0, "8", [], None]:
            ws.send_json({"action": "create", "name": "", "size": size})
            assert ws.receive_json()["type"] == "error"
        assert not rooms
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect("/ws", headers={"origin": "http://other.invalid"}),
    ):
        pass
