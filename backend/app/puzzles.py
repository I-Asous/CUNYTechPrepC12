"""Signed-in players' solved puzzles, which score points on the leaderboard.

The browser reports a puzzle when the player solves it with no wrong moves or
hints. Each puzzle counts once per player, and its rating comes from our own
copy of the puzzles. The solutions ship with the site, though, so unlike bot
games the server has to take the browser's word that a puzzle was solved.
"""

import json
from functools import lru_cache

from sqlalchemy import insert, select

from app import db
from app.data.puzzle_path import OUTPUT as PUZZLES_FILE
from app.history import require_engine


@lru_cache
def _ratings():
    """{puzzle ID: rating} for every puzzle on the Puzzles tab."""
    levels = json.loads(PUZZLES_FILE.read_text())
    return {puzzle["id"]: puzzle["rating"] for level in levels for puzzle in level}


def save_solved(user_id, puzzle_ids):
    """Record the puzzles the player solved. Returns how many were new.

    Puzzles already recorded are skipped, and so are unknown ones: a browser
    can hold on to a solve from before the set of puzzles changed.
    """
    ratings = _ratings()
    solves = db.puzzle_solves
    with require_engine().begin() as conn:
        saved = set(conn.scalars(select(solves.c.puzzle_id).where(solves.c.user_id == user_id)))
        rows = [{"user_id": user_id, "puzzle_id": puzzle_id, "rating": ratings[puzzle_id]}
                for puzzle_id in dict.fromkeys(puzzle_ids) if puzzle_id in ratings and puzzle_id not in saved]
        if rows:
            conn.execute(insert(solves), rows)
    return len(rows)
