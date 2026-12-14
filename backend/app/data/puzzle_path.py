"""Exports the puzzles for the website's Puzzles tab.

    python -m app.data.puzzle_path

The full dataset is too big to deploy, so this picks a small set from it and
writes frontend/src/puzzles/puzzles.json, which is committed. The set is a list
of levels, each a slightly harder rating band than the one before. The pick is
the same every time for the same dataset. Run app.data.build first.
"""

import hashlib
import json
from collections import Counter
from pathlib import Path

from app.data.store import query

OUTPUT = Path(__file__).resolve().parents[3] / "frontend" / "src" / "puzzles" / "puzzles.json"

# Keep these in step with frontend/src/puzzles/path.js.
LEVELS = 60
FIRST_RATING = 400
RATING_STEP = 40

PER_LEVEL = 25
MAX_PER_THEME = 5     # per level, so a level isn't all one tactic (unless there's nothing else)
MIN_POPULARITY = 90

# A puzzle usually has several themes. The first of these it has is the one the
# player gets a hint about, so the most telling ones come first.
THEMES = [
    "smotheredMate", "backRankMate", "mateIn1", "mateIn2", "mateIn3", "underPromotion", "doubleCheck",
    "zugzwang", "interference", "intermezzo", "xRayAttack", "skewer", "discoveredAttack", "trappedPiece",
    "capturingDefender", "clearance", "deflection", "attraction", "fork", "pin", "quietMove",
    "promotion", "hangingPiece", "sacrifice",
]


def main_theme(themes):
    return next((theme for theme in THEMES if theme in themes), None)


def pick_level(rating):
    """PER_LEVEL puzzles rated from `rating` up to the start of the next level."""
    rows = query("SELECT id, fen, solution, rating, themes FROM puzzles "
                 "WHERE rating >= ? AND rating < ? AND popularity >= ?",
                 (rating, rating + RATING_STEP, MIN_POPULARITY))
    # Shuffled by a hash of the id: no bias, and the same order on every run.
    rows.sort(key=lambda row: hashlib.md5(row[0].encode()).hexdigest())

    picked, spare, counts = [], [], Counter()
    for puzzle_id, fen, solution, puzzle_rating, themes in rows:
        theme = main_theme(themes.split())
        if not theme:
            continue
        puzzle = {"id": puzzle_id, "fen": fen, "moves": solution, "rating": puzzle_rating, "theme": theme}
        if counts[theme] < MAX_PER_THEME:
            counts[theme] += 1
            picked.append(puzzle)
            if len(picked) == PER_LEVEL:
                return picked
        else:
            spare.append(puzzle)
    picked += spare[:PER_LEVEL - len(picked)]
    if len(picked) < PER_LEVEL:
        raise SystemExit(f"Only {len(picked)} puzzles rated {rating}+. Has app.data.build been run?")
    return picked


def main():
    levels = [pick_level(FIRST_RATING + RATING_STEP * i) for i in range(LEVELS)]
    # One puzzle per line, so diffs stay readable.
    body = ",\n".join(
        "[\n" + ",\n".join(json.dumps(puzzle, separators=(",", ":")) for puzzle in level) + "\n]" for level in levels)
    OUTPUT.write_text(f"[\n{body}\n]\n")
    print(f"Wrote {LEVELS * PER_LEVEL} puzzles to {OUTPUT}")


if __name__ == "__main__":
    main()
