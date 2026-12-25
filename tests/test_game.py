from itertools import pairwise

import pytest

from game import FLEETS, InvalidMove, Match, deploy, neighbors


@pytest.mark.parametrize("n", FLEETS)
def test_deployment(n):
    for _ in range(30):
        ships = deploy(n)
        assert tuple(map(len, ships)) == FLEETS[n]
        blocked = set()
        for ship in ships:
            assert all(0 <= c < n * n for c in ship)
            assert blocked.isdisjoint(ship)
            assert len({c % n for c in ship}) == 1 or len({c // n for c in ship}) == 1
            assert all(b - a == ship[1] - ship[0] in (1, n) for a, b in pairwise(ship))
            blocked.update(neighbors(ship, n))


@pytest.fixture
def match():
    game = Match(10)
    game.add("Север")
    game.add("Юг")
    return game


def test_edit_fleet(match):
    p = match.players[0]
    p.ships = [[0, 1, 2], [66, 67]]
    match.play(0, {"action": "rotate", "index": 0})
    assert p.ships[0] == [0, 10, 20]
    match.play(0, {"action": "move", "index": 0, "cell": 12})
    for cell in [55, 35, 86, 66, -1, 100, False, "2"]:
        with pytest.raises(InvalidMove):
            match.play(0, {"action": "move", "index": 0, "cell": cell})
    assert p.ships[0] == [12, 22, 32]
    match.play(0, {"action": "ready"})
    with pytest.raises(InvalidMove):
        match.play(0, {"action": "shuffle"})
    match.play(0, {"action": "ready"})
    match.play(0, {"action": "shuffle"})
    assert len(p.ships) == 10


def test_turns_and_visibility(match):
    match.players[1].ships = [[1, 2], [99]]
    match.play(0, {"action": "ready"})
    with pytest.raises(InvalidMove):
        match.play(0, {"action": "fire", "cell": 1})
    match.play(1, {"action": "ready"})
    with pytest.raises(InvalidMove):
        match.play(1, {"action": "fire", "cell": 1})
    match.play(0, {"action": "fire", "cell": 1})
    view = match.view(0)["players"][1]
    assert view["board"]["hits"] == [1]
    assert view["board"]["ships"] == []
    assert "token" not in view
    with pytest.raises(InvalidMove):
        match.play(0, {"action": "fire", "cell": 1})
    match.play(0, {"action": "fire", "cell": 2})
    assert match.view(0)["players"][1]["board"]["ships"] == [[1, 2]]
    for invalid in (0, 13, True, None, 100, -1, 5.5):
        with pytest.raises(InvalidMove):
            match.play(0, {"action": "fire", "cell": invalid})
    match.play(0, {"action": "fire", "cell": 90})
    assert match.turn == 1
    assert len(match.history) == 3


@pytest.mark.parametrize("n", FLEETS)
def test_victory_and_rematch(n):
    game = Match(n)
    for i in (0, 1):
        game.add(str(i))
        game.play(i, {"action": "ready"})
    for ship in game.players[1].ships:
        for cell in ship:
            game.play(0, {"action": "fire", "cell": cell})
    assert game.phase == "over" and game.turn == 0
    assert game.view(1)["players"][0]["board"]["ships"] == game.players[0].ships
    with pytest.raises(InvalidMove):
        game.play(0, {"action": "fire", "cell": 0})
    game.play(0, {"action": "rematch"})
    assert game.phase == "over"
    game.play(1, {"action": "rematch"})
    assert game.phase == "setup" and game.turn == 1
    assert not game.history
    assert all(not p.shots and not p.ready and not p.rematch for p in game.players)
