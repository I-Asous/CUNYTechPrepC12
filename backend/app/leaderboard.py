"""The leaderboards: signed-in players ranked by their results.

Against the bots, a win is worth the bot's rating divided by 100 (Grub 4,
Ignis 32) and a draw half that, so beating stronger bots counts for more than
beating Grub again. Losses cost nothing.

Against other players, everyone has an Elo rating that starts at 1200 and moves
after every rated online game: beating someone rated above you gains more than
beating someone below, and losing costs points.

On puzzles, each one solved with no wrong moves or hints is worth its rating
divided by 100 (4 for the easiest, 27 for the hardest), once per player.

Players without a saved game or solve of that kind aren't listed.
"""

from collections import defaultdict

from sqlalchemy import func, select

from app import bots, db
from app.history import require_engine

DEFAULT_NAME = "Player"

START_RATING = 1200
K_FACTOR = 32  # the most a single game can move a rating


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


def _names(conn, ids):
    if not ids:
        return {}
    return dict(conn.execute(select(db.players.c.user_id, db.players.c.name)
                             .where(db.players.c.user_id.in_(ids))).tuples().all())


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
        names = _names(conn, [user_id for user_id, _ in ranked])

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


def expected_score(rating, opponent_rating):
    """The share of the points Elo expects a player to take (1 a win, 0.5 a draw)."""
    return 1 / (1 + 10 ** ((opponent_rating - rating) / 400))


def top_online(limit=20, viewer=None):
    """The best players against other people by Elo rating, best first. `viewer` gets is_you."""
    games = db.games
    # Each online game is saved once per player; White's row stands for the game.
    query = (select(games.c.user_id, games.c.opponent, games.c.result)
             .where(games.c.kind == "online", games.c.color == "w")
             .order_by(games.c.played_at, games.c.id))

    ratings = defaultdict(lambda: START_RATING)
    stats = defaultdict(lambda: {"win": 0, "loss": 0, "draw": 0})
    with require_engine().connect() as conn:
        # Replay every game in order, so each one is rated against the
        # opponent's rating at the time.
        for white, black, result in conn.execute(query):
            score = {"win": 1, "draw": 0.5, "loss": 0}[result]
            change = K_FACTOR * (score - expected_score(ratings[white], ratings[black]))
            ratings[white] += change
            ratings[black] -= change
            stats[white][result] += 1
            stats[black][{"win": "loss", "loss": "win", "draw": "draw"}[result]] += 1

        # Highest rating first; more wins, then fewer games, break ties.
        ranked = sorted(stats, key=lambda user_id: (
            -round(ratings[user_id]), -stats[user_id]["win"], sum(stats[user_id].values())))[:limit]
        names = _names(conn, ranked)

    entries = []
    for position, user_id in enumerate(ranked, start=1):
        rating = round(ratings[user_id])
        tied = entries and entries[-1]["rating"] == rating  # same rating, same rank
        entries.append({
            "rank": entries[-1]["rank"] if tied else position,
            "name": names.get(user_id, DEFAULT_NAME),
            "rating": rating,
            **stats[user_id],
            "is_you": user_id == viewer,
        })
    return entries


def top_puzzles(limit=20, viewer=None):
    """The best puzzle solvers by points, best first. `viewer` gets is_you on their row."""
    solves = db.puzzle_solves
    points = func.sum(solves.c.rating // 100).label("points")
    hardest = func.max(solves.c.rating).label("hardest")
    # Most points first; a harder best puzzle, then fewer puzzles, break ties.
    query = (select(solves.c.user_id, points, func.count().label("solved"), hardest)
             .group_by(solves.c.user_id)
             .order_by(points.desc(), hardest.desc(), func.count(), solves.c.user_id)
             .limit(limit))
    with require_engine().connect() as conn:
        rows = conn.execute(query).all()
        names = _names(conn, [row.user_id for row in rows])

    entries = []
    for position, row in enumerate(rows, start=1):
        tied = entries and entries[-1]["points"] == row.points  # same points, same rank
        entries.append({
            "rank": entries[-1]["rank"] if tied else position,
            "name": names.get(row.user_id, DEFAULT_NAME),
            "points": row.points,
            "solved": row.solved,
            "hardest": row.hardest,
            "is_you": row.user_id == viewer,
        })
    return entries
