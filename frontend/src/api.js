// Calls to the coaching backend. If it isn't running, every call fails and
// the UI shows the coach as offline.
//
// Positions are sent as FEN strings and moves in UCI notation ("e2e4", "e7e8q").
//
// While someone is signed in, every call carries their Clerk session token
// (see auth.jsx). Tokens only last about a minute, so a fresh one is fetched
// for each call; Clerk caches and refreshes it.

let getToken = null;

// Called by auth.jsx: Clerk's getToken while signed in, null otherwise.
export function setTokenGetter(fn) {
  getToken = fn;
}

export function isSignedIn() {
  return getToken !== null;
}

// A fresh session token while signed in, or null.
export async function sessionToken() {
  if (!getToken) return null;
  try {
    return (await getToken()) || null;
  } catch {
    return null;  // Clerk couldn't refresh the session; carry on as a guest
  }
}

async function authHeaders() {
  const token = await sessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request(path, options = {}) {
  const headers = { ...options.headers, ...(await authHeaders()) };
  const response = await fetch(`/api${path}`, { ...options, headers });
  if (!response.ok) {
    throw new Error(`${path} failed with status ${response.status}`);
  }
  return response.status === 204 ? null : response.json();
}

function put(path, body) {
  return request(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// Saving and loading the player's game goes through one queue, one call at a
// time, so the server sees them in the order they were made: an older save
// can't land after a newer one, and loading waits for the saves before it.
// A queued progress save that hasn't started yet is replaced by a newer one.
const queue = [];
let draining = false;

function enqueue(run, coalesce = false) {
  return new Promise((resolve, reject) => {
    const job = { run, coalesce, resolve, reject };
    const last = queue.at(-1);
    if (coalesce && last?.coalesce) {
      queue[queue.length - 1] = job;
      last.resolve(null);  // superseded; nothing was sent
    } else {
      queue.push(job);
    }
    if (!draining) drain();
  });
}

async function drain() {
  draining = true;
  while (queue.length) {
    const job = queue.shift();
    try { job.resolve(await job.run()); } catch (error) { job.reject(error); }
  }
  draining = false;
}

function post(path, body) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// Opponents to practice against, weakest first: [{ id, name, rating, description }]
export function listBots() {
  return request("/bots");
}

// The bot's reply in the position: { move }
export function botMove(fen, bot) {
  return post("/bot-move", { fen, bot });
}

// Start an online game against a friend. `color` is the creator's: "w", "b" or "random". { code }
export function createRoom(color) {
  return post("/rooms", { color });
}

// WebSocket URL for an online game (see useRoom.js for the messages). The
// session token isn't in it (URLs end up in server logs); useRoom sends it
// over the socket instead.
export function roomSocketUrl(code, name, playerId) {
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  const params = new URLSearchParams({ name, player_id: playerId ?? "" });
  return `${protocol}://${window.location.host}/api/rooms/${code}/ws?${params}`;
}

// Grade a move: { quality: "best" | "good" | "inaccuracy" | "mistake" | "blunder", message }
export function reviewMove(fen, move) {
  return post("/review", { fen, move });
}

// Is the piece on `square` the right one to move? { is_best, message }
export function pieceHint(fen, square) {
  return post("/piece-hint", { fen, square });
}

// Best move in the position and why: { best, message }
export function bestMoveHint(fen) {
  return post("/hint", { fen });
}

// Free-form question to the coach: { reply }
export function askCoach(fen, history, message) {
  return post("/chat", { fen, history, message });
}

// The signed-in player: { user_id, games_saved, record: { win, loss, draw } }
// (games_saved and record are null if the server can't save games).
export function getMe() {
  return request("/me");
}

// Save a finished bot game to the player's match history. The server replays
// the moves and works out the result itself, and forgets the player's saved
// progress. Resolves to the saved game, or null for guests (nothing is sent).
export function saveGame(bot, color, moves) {
  if (!isSignedIn()) return Promise.resolve(null);
  return enqueue(() => post("/games", { bot, color, moves }));
}

// The game the signed-in player left unfinished: { bot, color, moves } (bot is
// "" for free play, moves are UCI), or null if there isn't one.
export function getProgress() {
  return enqueue(() => request("/progress"));
}

// Remember the game the signed-in player is in the middle of. `bot` is "" for
// free play; `moves` is every move so far, in UCI.
export function saveProgress(bot, color, moves) {
  return enqueue(() => put("/progress", { bot, color, moves }), true);
}

// Forget the signed-in player's unfinished game.
export function clearProgress() {
  return enqueue(() => request("/progress", { method: "DELETE" }));
}

// The player's recent saved games, newest first:
// [{ id, opponent, color, result, reason, plies, pgn, played_at }]
export function listGames(limit = 20) {
  return request(`/games?limit=${limit}`);
}

// Set the name the signed-in player shows on the leaderboard: { name }
export function saveProfileName(name) {
  return put("/profile", { name });
}

// The top players by points from their games against the bots, best first:
// [{ rank, name, points, win, loss, draw, best_win: { id, name } | null, is_you }]
// Anyone can look; is_you marks the signed-in player's own row.
export function getLeaderboard(limit = 20) {
  return request(`/leaderboard?limit=${limit}`);
}

// The top players by Elo rating from rated online games, best first:
// [{ rank, name, rating, win, loss, draw, is_you }]
export function getOnlineLeaderboard(limit = 20) {
  return request(`/leaderboard/online?limit=${limit}`);
}

// The top puzzle solvers by points, best first:
// [{ rank, name, points, solved, hardest, is_you }]
export function getPuzzleLeaderboard(limit = 20) {
  return request(`/leaderboard/puzzles?limit=${limit}`);
}

// Record puzzles (Lichess IDs) the signed-in player solved with no wrong moves
// or hints. Sending one again changes nothing. (See puzzles/solves.js.)
export function saveSolvedPuzzles(puzzles) {
  return post("/puzzles/solved", { puzzles });
}
