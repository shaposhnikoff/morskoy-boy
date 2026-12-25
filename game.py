"""Rules and player-specific views. Cells are zero-based, in row-major order."""

import random
import secrets
from dataclasses import dataclass, field

FLEETS = {
    8: (4, 3, 2, 2, 1, 1, 1),
    10: (4, 3, 3, 2, 2, 2, 1, 1, 1, 1),
    12: (4, 4, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1),
}


class InvalidMove(ValueError):
    pass


def check(condition, message):
    if not condition:
        raise InvalidMove(message)


def neighbors(ship, n):
    for cell in ship:
        y, x = divmod(cell, n)
        for row in range(max(0, y - 1), min(n, y + 2)):
            for col in range(max(0, x - 1), min(n, x + 2)):
                yield row * n + col


def line(start, length, vertical, n):
    y, x = divmod(start, n)
    if (y if vertical else x) + length > n:
        return []
    return [start + i * (n if vertical else 1) for i in range(length)]


def deploy(n):
    # Place large ships first and backtrack if the smaller ones no longer fit.
    def place(i, blocked):
        if i == len(FLEETS[n]):
            return []
        choices = list(range(2 * n * n))
        random.shuffle(choices)
        for index in choices:
            ship = line(index // 2, FLEETS[n][i], index % 2, n)
            if ship and blocked.isdisjoint(ship):
                rest = place(i + 1, blocked.union(neighbors(ship, n)))
                if rest is not None:
                    return [ship, *rest]
        return None

    return place(0, set())


@dataclass
class Captain:
    name: str
    token: str = field(default_factory=lambda: secrets.token_urlsafe(24))
    ships: list[list[int]] = field(default_factory=list)
    shots: set[int] = field(default_factory=set)  # incoming shots
    ready: bool = False
    rematch: bool = False

    def sunk(self):
        return [s for s in self.ships if self.shots.issuperset(s)]

    def excluded(self, n):
        return {c for s in self.sunk() for c in neighbors(s, n)} - self.shots

    def board(self, n, visible):
        sunk = self.sunk()
        occupied = {c for s in self.ships for c in s}
        return {
            "ships": self.ships if visible else sunk,
            "sunk": sunk,
            "hits": sorted(self.shots & occupied),
            "misses": sorted(self.shots - occupied),
            "excluded": sorted(self.excluded(n)),
            "left": len(self.ships) - len(sunk),
        }


@dataclass
class Match:
    size: int
    players: list[Captain] = field(default_factory=list)
    phase: str = "setup"
    turn: int = 0
    starter: int = 0
    history: list[dict] = field(default_factory=list)

    def add(self, name):
        check(len(self.players) < 2, "В комнате уже два игрока")
        self.players.append(Captain(name, ships=deploy(self.size)))
        return len(self.players) - 1

    def cell(self, value):
        check(type(value) is int and 0 <= value < self.size**2, "Выберите клетку на поле")
        return value

    def configure(self, player, action, data):
        if action == "ready":
            player.ready = not player.ready
            if len(self.players) == 2 and all(p.ready for p in self.players):
                self.phase = "battle"
            return
        check(not player.ready, "Сначала отмените готовность")
        if action == "shuffle":
            player.ships = deploy(self.size)
            return
        check(action in ("move", "rotate"), "Сначала расставьте флот")
        i = data.get("index")
        check(type(i) is int and 0 <= i < len(player.ships), "Выберите корабль")
        ship = player.ships[i]
        vertical = len(ship) > 1 and ship[1] - ship[0] == self.size
        if action == "rotate":
            start, vertical = ship[0], not vertical
        else:
            start = self.cell(data.get("cell"))
        new = line(start, len(ship), vertical, self.size)
        check(new, "Корабль выходит за границы поля")
        nearby = set(neighbors(new, self.size))
        check(
            all(i == j or nearby.isdisjoint(s) for j, s in enumerate(player.ships)),
            "Оставьте одну клетку между кораблями",
        )
        player.ships[i] = new

    def fire(self, who, cell):
        check(who == self.turn, "Сейчас ход соперника")
        target = self.players[1 - who]
        check(
            cell not in target.shots and cell not in target.excluded(self.size),
            "Эта клетка уже проверена",
        )
        target.shots.add(cell)
        ship = next((s for s in target.ships if cell in s), None)
        if ship:
            result = "sunk" if target.shots.issuperset(ship) else "hit"
            if len(target.sunk()) == len(target.ships):
                self.phase = "over"
        else:
            result = "miss"
            self.turn = 1 - who
        self.history.append({"who": who, "cell": cell, "result": result})

    def play(self, who, data):
        action = data.get("action")
        if self.phase == "setup":
            self.configure(self.players[who], action, data)
        elif self.phase == "battle":
            check(action == "fire", "Бой уже начался")
            self.fire(who, self.cell(data.get("cell")))
        else:
            check(action == "rematch", "Партия окончена")
            self.players[who].rematch = True
            if all(p.rematch for p in self.players):
                self.phase = "setup"
                self.turn = self.starter = 1 - self.starter
                self.history.clear()
                for p in self.players:
                    p.ready = p.rematch = False
                    p.shots.clear()
                    p.ships = deploy(self.size)

    def view(self, who):
        return {
            "size": self.size,
            "phase": self.phase,
            "turn": self.turn,
            "me": who,
            "history": self.history,
            "players": [
                {
                    "name": p.name,
                    "ready": p.ready,
                    "rematch": p.rematch,
                    "board": p.board(self.size, i == who or self.phase == "over"),
                }
                for i, p in enumerate(self.players)
            ],
        }
