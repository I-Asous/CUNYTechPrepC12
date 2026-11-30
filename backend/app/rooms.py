"""Online games between two people, with a chat both of them (and anyone
watching) can use mid-game.

Rooms live in memory, so games in progress disappear when the server restarts.
Each game is a room with a short code. Players connect over a WebSocket;
the first two people in a room get the two colors, anyone after that can
watch and chat. Every change is broadcast to everyone in the room as the
full room state, which keeps clients simple and makes reconnecting trivial.

Each person has a secret `id`, made up by their browser and sent on every
connection so a refresh (or a second connection from the same tab) reclaims
the same seat, and a public `pid` used to tell whose chat message is whose.

Signed-in players also send their Clerk session token once connected
({"type": "auth", "token": ...}; never in the URL, which ends up in logs).
When both seats belong to two different signed-in players the game is rated:
it's saved for both of them when it ends and counts for the online
leaderboard. Games against guests, or against yourself in a second tab, aren't.
"""

import asyncio
import json
import logging
import re
import secrets
import time

import chess
from fastapi import HTTPException, WebSocket, WebSocketDisconnect

from app import db, history
from app.history import TERMINATIONS
from app.auth import user_from_token

log = logging.getLogger(__name__)

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O or 1/I/L mix-ups
CODE_LENGTH = 6
MAX_NAME = 24
MAX_TEXT = 500
MAX_CHAT = 200
IDLE_SECONDS = 6 * 60 * 60  # empty rooms older than this are cleaned up

PLAYER_ID = re.compile(r"^[A-Za-z0-9_-]{16,64}$")

COLOR_NAMES = {"w": "White", "b": "Black"}

ROOMS = {}


def _clean_name(name):
    name = " ".join((name or "").split())[:MAX_NAME]
    return name or "Guest"


class Room:
    def __init__(self, code, creator_color):
        self.code = code
        self.creator_color = creator_color
        self.board = chess.Board()
        self.seats = {}          # "w"/"b" -> player
        self.watchers = {}       # id -> player, for people without a seat
        self.connections = {}    # WebSocket -> player
        self.chat = []
        self.next_message_id = 1
        self.result = None       # {"winner": "w"/"b"/None, "reason": ...}
        self.to_save = None      # a finished rated game waiting to be saved (see finish)
        self.touched = time.monotonic()

    # ----- People -----

    def join(self, websocket, name, player_id):
        """Seat the person (or reclaim their seat) and return their player record."""
        name = _clean_name(name)
        if not PLAYER_ID.match(player_id or ""):
            player_id = secrets.token_urlsafe(16)
        player = next((p for p in self.seats.values() if p["id"] == player_id), None) or self.watchers.get(player_id)
        if player:
            player["name"] = name
        else:
            free = [c for c in (self.creator_color, "b" if self.creator_color == "w" else "w") if c not in self.seats]
            player = {"id": player_id, "pid": secrets.token_hex(4), "name": name,
                      "color": free[0] if free else None, "user_id": None}
            if player["color"]:
                self.seats[player["color"]] = player
                self.system(f"{name} joined as {COLOR_NAMES[player['color']]}.")
            else:
                self.watchers[player_id] = player
                self.system(f"{name} is watching.")
        self.connections[websocket] = player
        self.touched = time.monotonic()
        return player

    def leave(self, websocket):
        self.connections.pop(websocket, None)
        self.touched = time.monotonic()

    def online(self, player):
        return any(p is player for p in self.connections.values())

    def sign_in(self, player, user_id):
        """Link the person to their account. Returns an error string or None."""
        if player["user_id"] == user_id:
            return None
        # Swapping accounts mid-game would let a player pass a loss to another account.
        if player["user_id"] and player["color"] and self.board.move_stack and not self.result:
            return "You can't switch accounts in the middle of a game."
        player["user_id"] = user_id
        return None

    def rated(self):
        """True if the game counts for the online leaderboard."""
        white, black = self.seats.get("w"), self.seats.get("b")
        return bool(white and black and white["user_id"] and black["user_id"]
                    and white["user_id"] != black["user_id"] and db.configured())

    # ----- Chat -----

    def _add_chat(self, entry):
        self.chat.append({"id": self.next_message_id, "at": time.time(), **entry})
        self.next_message_id += 1
        del self.chat[:-MAX_CHAT]

    def system(self, text):
        self._add_chat({"system": True, "text": text})

    def say(self, player, text):
        text = text.strip()[:MAX_TEXT]
        if not text:
            return "Message is empty."
        self._add_chat({"system": False, "text": text, "name": player["name"],
                        "pid": player["pid"], "color": player["color"]})
        return None

    # ----- Game -----

    def finish(self, winner, reason):
        """End the game; a rated one is queued in `to_save` for handle_socket to store."""
        self.result = {"winner": winner, "reason": reason}
        if not self.rated():
            return
        white, black = self.seats["w"], self.seats["b"]
        score = {"w": "1-0", "b": "0-1", None: "1/2-1/2"}[winner]
        self.to_save = {
            "white_id": white["user_id"], "black_id": black["user_id"], "winner": winner, "reason": reason,
            "plies": len(self.board.move_stack),
            "pgn_text": history.pgn(self.board, white["name"], black["name"], score, event="Chess Coach online game"),
        }

    def move(self, player, uci):
        if not player["color"]:
            return "You're watching this game."
        if self.result:
            return "The game is over."
        if len(self.seats) < 2:
            return "Wait for your opponent to join."
        color = "w" if self.board.turn == chess.WHITE else "b"
        if player["color"] != color:
            return "It's not your turn."
        try:
            move = chess.Move.from_uci(uci)
        except ValueError:
            return "That's not a move."
        if move not in self.board.legal_moves:
            return "That move isn't legal."
        self.board.push(move)

        outcome = self.board.outcome(claim_draw=True)
        if outcome:
            winner = None if outcome.winner is None else ("w" if outcome.winner == chess.WHITE else "b")
            self.finish(winner, TERMINATIONS.get(outcome.termination, "draw"))
            if winner:
                self.system(f"{self.seats[winner]['name']} wins by {self.result['reason']}!")
            else:
                self.system(f"Draw by {self.result['reason']}.")
        return None

    def resign(self, player):
        if self.result or not player["color"] or len(self.seats) < 2:
            return "You can't resign right now."
        winner = "b" if player["color"] == "w" else "w"
        self.finish(winner, "resignation")
        self.system(f"{player['name']} resigned. {self.seats[winner]['name']} wins!")
        return None

    def rematch(self, player):
        if not self.result or not player["color"]:
            return "You can only ask for a rematch when the game is over."
        # Swap colors so each player gets a turn with White.
        self.seats = {("b" if color == "w" else "w"): p for color, p in self.seats.items()}
        for color, p in self.seats.items():
            p["color"] = color
        self.board.reset()
        self.result = None
        self.system(f"{player['name']} started a rematch. Colors swapped!")
        return None

    def handle(self, player, message):
        """Apply a message from a player; returns an error string or None."""
        kind = message.get("type")
        if kind == "chat":
            return self.say(player, str(message.get("text", "")))
        if kind == "move":
            return self.move(player, str(message.get("uci", "")))
        if kind == "resign":
            return self.resign(player)
        if kind == "rematch":
            return self.rematch(player)
        return "Unknown message."

    # ----- Broadcasting -----

    def state_for(self, player):
        return {
            "type": "state",
            "code": self.code,
            "fen": self.board.fen(),
            "moves": [m.uci() for m in self.board.move_stack],
            "players": {color: {"name": p["name"], "pid": p["pid"], "online": self.online(p)}
                        for color, p in self.seats.items()},
            "watchers": len({p["id"] for p in self.connections.values() if not p["color"]}),
            "chat": self.chat,
            "result": self.result,
            "rated": self.rated(),
            "you": {"id": player["id"], "pid": player["pid"], "name": player["name"], "color": player["color"]},
        }

    async def broadcast(self):
        for websocket, player in list(self.connections.items()):
            try:
                await websocket.send_json(self.state_for(player))
            except Exception:
                self.leave(websocket)


def create_room(color):
    """Make a new room; the creator (first to connect) plays `color`."""
    if color not in ("w", "b", "random"):
        raise HTTPException(status_code=400, detail="Color must be w, b or random")
    if color == "random":
        color = secrets.choice("wb")

    now = time.monotonic()
    for code in [c for c, r in ROOMS.items() if not r.connections and now - r.touched > IDLE_SECONDS]:
        del ROOMS[code]

    code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    while code in ROOMS:
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    ROOMS[code] = Room(code, color)
    return code


async def authenticate(room, player, token):
    """Check a session token sent over the socket. Returns an error string or None."""
    try:
        # Blocking (it may fetch Clerk's keys), so off the event loop.
        user_id = await asyncio.to_thread(user_from_token, str(token or ""))
    except HTTPException:
        return "Couldn't check your sign-in, so this game won't count for the leaderboard."
    return room.sign_in(player, user_id)


async def save_finished(room):
    """Store the room's just-finished rated game, if there is one."""
    game, room.to_save = room.to_save, None
    if not game:
        return
    try:
        await asyncio.to_thread(history.save_online_game, **game)
    except Exception:
        log.exception("Couldn't save online game in room %s", room.code)
        room.system("This game couldn't be saved to the leaderboard.")


async def handle_socket(websocket: WebSocket, code, name, player_id):
    """Run one person's connection to a room until they disconnect."""
    await websocket.accept()
    room = ROOMS.get(code.upper())
    if not room:
        await websocket.send_json({"type": "error", "fatal": True,
                                   "text": "There's no game with that code. It may have expired."})
        await websocket.close()
        return

    player = room.join(websocket, name, player_id)
    await room.broadcast()
    try:
        while True:
            try:
                message = json.loads(await websocket.receive_text())
            except ValueError:
                message = {}
            if not isinstance(message, dict):
                error = "Unknown message."
            elif message.get("type") == "auth":
                error = await authenticate(room, player, message.get("token"))
            else:
                error = room.handle(player, message)
            await save_finished(room)
            if error:
                await websocket.send_json({"type": "error", "text": error})
            else:
                room.touched = time.monotonic()
                await room.broadcast()
    except WebSocketDisconnect:
        pass
    finally:
        room.leave(websocket)
        await room.broadcast()
