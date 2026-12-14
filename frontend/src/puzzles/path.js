// The puzzle path: 60 levels in six tiers, each level rated a little higher
// than the last. Solving a puzzle cleanly (no wrong moves, no help) moves you
// up a level. Progress is kept in this browser, so it works for guests too.

import levels from "./puzzles.json";

export const LEVELS = levels.length;
export const LEVELS_PER_TIER = 10;

// Keep these in step with backend/app/data/puzzle_path.py, which picks the puzzles.
const FIRST_RATING = 400;
const RATING_STEP = 40;

export const TIERS = [
  { name: "Pawn", piece: "p" },
  { name: "Knight", piece: "n" },
  { name: "Bishop", piece: "b" },
  { name: "Rook", piece: "r" },
  { name: "Queen", piece: "q" },
  { name: "King", piece: "k" },
].map((tier, index) => ({ ...tier, index, firstLevel: index * LEVELS_PER_TIER + 1 }));

export const levelRating = (level) => FIRST_RATING + RATING_STEP * (level - 1);
export const tierOf = (level) => TIERS[Math.floor((level - 1) / LEVELS_PER_TIER)];

const STORAGE_KEY = "chess-coach-puzzles";

const NEW_PROGRESS = {
  level: 1,         // the level being played
  furthest: 1,      // the highest level reached
  complete: false,  // whether the last level has been cleared
  solved: 0,
  streak: 0,        // clean solves in a row
  bestStreak: 0,
  seen: [],         // ids of finished puzzles, oldest first
};

const isLevel = (value) => Number.isInteger(value) && value >= 1 && value <= LEVELS;

export function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && isLevel(saved.level) && isLevel(saved.furthest) && Array.isArray(saved.seen)) {
      return { ...NEW_PROGRESS, ...saved };
    }
  } catch { /* private mode, or not our data */ }
  return NEW_PROGRESS;
}

export function saveProgress(progress) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch { /* private mode */ }
}

// The next puzzle at the player's level: one they haven't finished yet, or
// failing that, the one they finished longest ago.
export function nextPuzzle({ level, seen }) {
  const puzzles = levels[level - 1];
  const lastSeen = (puzzle) => seen.indexOf(puzzle.id);  // -1 if never
  return puzzles.reduce((best, puzzle) => (lastSeen(puzzle) < lastSeen(best) ? puzzle : best));
}

// Progress after finishing a puzzle: "clean", "helped" (solved, but with a
// wrong move or a hint) or "revealed" (the solution was shown).
export function finishPuzzle(progress, puzzle, result) {
  const next = { ...progress, seen: [...progress.seen.filter((id) => id !== puzzle.id), puzzle.id] };
  if (result !== "revealed") next.solved += 1;
  if (result === "clean") {
    next.streak += 1;
    next.bestStreak = Math.max(next.bestStreak, next.streak);
    if (next.level === LEVELS) next.complete = true;
    else next.level += 1;
    next.furthest = Math.max(next.furthest, next.level);
  }
  return next;
}

// Jump to a tier: back to where the player got to if that's the furthest one
// they've reached, otherwise to its first level.
export function goToTier(progress, tier) {
  const level = tierOf(progress.furthest) === tier ? progress.furthest : tier.firstLevel;
  return { ...progress, level, furthest: Math.max(progress.furthest, level) };
}
