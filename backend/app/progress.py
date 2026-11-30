"""The game a signed-in player is in the middle of, so they can pick it up later.

Each player has at most one. The browser sends the whole game (opponent,
color and every move so far) after each change, and the server replays the
moves so only legal, unfinished games are stored. When a bot game ends, it's
saved to the match history (see history.py), which also clears this.
"""

from sqlalchemy import delete, select

from app import bots, db
from app.history import MAX_PLIES, GameError, replay, require_engine

FREE_PLAY = ""  # opponent ID for free play: the player moves both sides


def get(user_id):
    """The player's unfinished game as {bot, color, moves}, or None."""
    query = select(db.progress).where(db.progress.c.user_id == user_id)
    with require_engine().connect() as conn:
        row = conn.execute(query).one_or_none()
    if row is None:
        return None
    return {"bot": row.opponent, "color": row.color, "moves": row.moves.split()}


def save(user_id, bot_id, color, moves):
    """Store the player's unfinished game, replacing the one stored before."""
    if bot_id != FREE_PLAY and bot_id not in bots.BY_ID:
        raise GameError(f"There's no bot called {bot_id!r}.")
    if len(moves) > MAX_PLIES:
        raise GameError("That game is too long to save.")
    if replay(moves).outcome(claim_draw=True) is not None:
        raise GameError("That game is over. Finished games go to the match history instead.")

    values = {"opponent": bot_id, "color": color, "moves": " ".join(moves)}
    with require_engine().begin() as conn:
        db.upsert(conn, db.progress, user_id, values)
    return {"bot": bot_id, "color": color, "moves": moves}


def clear(user_id):
    """Forget the player's unfinished game, if they have one."""
    with require_engine().begin() as conn:
        conn.execute(delete(db.progress).where(db.progress.c.user_id == user_id))
