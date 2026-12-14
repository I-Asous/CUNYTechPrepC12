// Clean solves on their way to the leaderboard. They wait in this browser until
// the server has them, so none are lost if it's asleep or unreachable, and the
// ones a guest collects count once they sign in.

import { isSignedIn, saveSolvedPuzzles } from "../api.js";

const STORAGE_KEY = "chess-coach-unsaved-solves";

function load() {
  try {
    const ids = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];  // private mode, or not our data
  }
}

function store(ids) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(ids)); } catch { /* private mode */ }
}

// Record a clean solve and send it if the player is signed in.
export function addSolve(puzzleId) {
  store([...new Set([...load(), puzzleId])]);
  return syncSolves();
}

// Send every waiting solve, one call at a time. Does nothing for guests, and
// never rejects: solves that couldn't be sent wait for the next try.
let syncing = Promise.resolve();
export function syncSolves() {
  syncing = syncing.then(send);
  return syncing;
}

async function send() {
  const ids = load();
  if (!isSignedIn() || ids.length === 0) return;
  try {
    await saveSolvedPuzzles(ids);
    store(load().filter((id) => !ids.includes(id)));  // keep any added meanwhile
  } catch (error) {
    console.warn("Couldn't save your solved puzzles:", error);
  }
}
