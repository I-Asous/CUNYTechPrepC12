"""Saving and listing signed-in players' finished games.

For bot games the browser only sends the moves. The server replays them to
check they're legal and works out the result itself, so a player can't save a
win they didn't earn by editing the request. Online games are played on the
server (see rooms.py), so it saves those itself when they end.
"""

from datetime import date

import chess
import chess.pgn
from sqlalchemy import delete, func, insert, select

from app import bots, db

MAX_PLIES = 1000  # far beyond any real game, just a limit on request size

# How a game ended, as shown to players and saved with the game.
TERMINATIONS = {
    chess.Termination.CHECKMATE: "checkmate",
    chess.Termination.STALEMATE: "stalemate",
    chess.Termination.INSUFFICIENT_MATERIAL: "insufficient material",
    chess.Termination.THREEFOLD_REPETITION: "threefold repetition",
    chess.Termination.FIFTY_MOVES: "the 50-move rule",
}


class GameError(ValueError):
    """The submitted game can't be saved (bad moves, not finished, ...)."""


class NotConfigured(RuntimeError):
    """DATABASE_URL isn't set."""


def require_engine():
    engine = db.get_engine()
    if engine is None:
        raise NotConfigured("Saving games isn't set up on this server (DATABASE_URL is missing).")
    return engine


def replay(moves):
    """The board after playing the UCI moves from the start. Raises GameError on a bad move."""
    board = chess.Board()
    for number, uci in enumerate(moves, start=1):
        try:
            move = chess.Move.from_uci(uci)
        except ValueError:
            raise GameError(f"Move {number} ({uci!r}) isn't a UCI move.")
        if move not in board.legal_moves:
            raise GameError(f"Move {number} ({uci}) isn't legal in that position.")
        board.push(move)
    return board


def pgn(board, white, black, result, event="Chess Coach practice game"):
    """The game on `board` as PGN text. `result` is "1-0", "0-1", "1/2-1/2" or "*"."""
    game = chess.pgn.Game.from_board(board)
    game.headers["Event"] = event
    game.headers["Site"] = "Chess Coach"
    game.headers["Date"] = date.today().strftime("%Y.%m.%d")
    game.headers["White"] = white
    game.headers["Black"] = black
    game.headers["Result"] = result
    return str(game)


def _row_to_dict(row):
    return {
        "id": row.id,
        "kind": row.kind,
        "opponent": row.opponent,
        "color": row.color,
        "result": row.result,
        "reason": row.reason,
        "plies": row.plies,
        "pgn": row.pgn,
        "played_at": row.played_at,
    }


def save_bot_game(user_id, bot_id, color, moves):
    """Replay and save a finished game against a bot. Returns the saved game."""
    bot = bots.BY_ID.get(bot_id)
    if bot is None:
        raise GameError(f"There's no bot called {bot_id!r}.")
    if len(moves) > MAX_PLIES:
        raise GameError("That game is too long to save.")

    board = replay(moves)
    outcome = board.outcome(claim_draw=True)  # also ends on threefold repetition and the 50-move rule, like the board
    if outcome is None:
        raise GameError("The game isn't over yet.")

    if outcome.winner is None:
        result = "draw"
    else:
        result = "win" if outcome.winner == (color == "w") else "loss"

    values = {
        "user_id": user_id,
        "kind": "bot",
        "opponent": bot_id,
        "color": color,
        "result": result,
        "reason": TERMINATIONS.get(outcome.termination, "draw"),
        "plies": len(moves),
        "pgn": pgn(board, "Player" if color == "w" else bot["name"],
                   bot["name"] if color == "w" else "Player", outcome.result()),
    }
    with require_engine().begin() as conn:
        row = conn.execute(insert(db.games).values(**values).returning(*db.games.c)).one()
        # The game is over, so there's nothing left to resume.
        conn.execute(delete(db.progress).where(db.progress.c.user_id == user_id))
    return _row_to_dict(row)


def save_online_game(white_id, black_id, winner, reason, plies, pgn_text):
    """Save a finished online game between two signed-in players, one row for each.

    `winner` is "w", "b" or None for a draw. Each row's `opponent` is the other
    player's Clerk user ID.
    """
    def result_for(color):
        return "draw" if winner is None else ("win" if winner == color else "loss")

    rows = [
        {"user_id": user_id, "kind": "online", "opponent": opponent, "color": color,
         "result": result_for(color), "reason": reason, "plies": plies, "pgn": pgn_text}
        for user_id, opponent, color in ((white_id, black_id, "w"), (black_id, white_id, "b"))
    ]
    with require_engine().begin() as conn:
        conn.execute(insert(db.games), rows)


def list_games(user_id, limit=20):
    """The player's most recent games against the bots, newest first."""
    query = (select(db.games).where(db.games.c.user_id == user_id, db.games.c.kind == "bot")
             .order_by(db.games.c.played_at.desc(), db.games.c.id.desc()).limit(limit))
    with require_engine().connect() as conn:
        return [_row_to_dict(row) for row in conn.execute(query)]


def count_games(user_id):
    """How many games the player has saved, or None if saving isn't set up."""
    if not db.configured():
        return None
    query = select(func.count()).select_from(db.games).where(db.games.c.user_id == user_id)
    with require_engine().connect() as conn:
        return conn.execute(query).scalar_one()


def record(user_id):
    """The player's wins, losses and draws against the bots, or None if saving isn't set up."""
    if not db.configured():
        return None
    query = (select(db.games.c.result, func.count())
             .where(db.games.c.user_id == user_id, db.games.c.kind == "bot")
             .group_by(db.games.c.result))
    totals = {"win": 0, "loss": 0, "draw": 0}
    with require_engine().connect() as conn:
        for result, count in conn.execute(query):
            totals[result] = count
    return totals
