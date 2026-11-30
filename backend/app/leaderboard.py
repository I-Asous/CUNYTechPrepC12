"""The leaderboard: signed-in players ranked by their results against the bots.

A win is worth the bot's rating divided by 100 (Grub 4, Ignis 32) and a draw
half that, so beating stronger bots counts for more than beating Grub again.
Losses cost nothing. Players without a saved game aren't listed.
"""

from collections import defaultdict

from sqlalchemy import func, select

from app import bots, db
from app.history import require_engine

DEFAULT_NAME = "Player"


def win_points(bot_id):
    bot = bots.BY_ID.get(bot_id)
    return bot["rating"] // 100 if bot else 0


def draw_points(bot_id):
    return win_points(bot_id) // 2


def clean_name(name):
    """The name trimmed to fit, with runs of spaces collapsed."""
    return " ".join(name.split())[:db.NAME_MAX].strip()


def set_name(user_id, name):
    """Store the name the player shows on the leaderboard. Returns the stored name."""
    name = clean_name(name) or DEFAULT_NAME
    with require_engine().begin() as conn:
        db.upsert(conn, db.players, user_id, {"name": name})
    return name


def top(limit=20, viewer=None):
    """The best players, best first. `viewer` (a user ID or None) gets is_you on their row."""
    games = db.games
    query = (select(games.c.user_id, games.c.opponent, games.c.result, func.count())
             .where(games.c.kind == "bot")
             .group_by(games.c.user_id, games.c.opponent, games.c.result))

    stats = defaultdict(lambda: {"points": 0, "win": 0, "loss": 0, "draw": 0, "best_win": None})
    with require_engine().connect() as conn:
        for user_id, opponent, result, count in conn.execute(query):
            player = stats[user_id]
            player[result] += count
            if result == "win":
                player["points"] += win_points(opponent) * count
                if win_points(opponent) > win_points(player["best_win"]):
                    player["best_win"] = opponent
            elif result == "draw":
                player["points"] += draw_points(opponent) * count

        # Most points first; more wins, then fewer games, break ties.
        ranked = sorted(stats.items(), key=lambda item: (
            -item[1]["points"], -item[1]["win"], sum(item[1][r] for r in ("win", "loss", "draw"))))[:limit]
        ids = [user_id for user_id, _ in ranked]
        names = dict(conn.execute(select(db.players.c.user_id, db.players.c.name)
                                  .where(db.players.c.user_id.in_(ids))).tuples().all()) if ids else {}

    entries = []
    for position, (user_id, player) in enumerate(ranked, start=1):
        # Players on the same points share a rank: 1, 2, 2, 4.
        tied = entries and entries[-1]["points"] == player["points"]
        best = bots.BY_ID.get(player["best_win"])
        entries.append({
            "rank": entries[-1]["rank"] if tied else position,
            "name": names.get(user_id, DEFAULT_NAME),
            "points": player["points"],
            "win": player["win"],
            "loss": player["loss"],
            "draw": player["draw"],
            "best_win": {"id": best["id"], "name": best["name"]} if best else None,
            "is_you": user_id == viewer,
        })
    return entries
