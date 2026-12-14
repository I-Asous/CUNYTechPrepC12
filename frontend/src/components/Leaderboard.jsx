import { useEffect, useState } from "react";
import Avatar from "./Avatar.jsx";
import { getLeaderboard, getOnlineLeaderboard, getPuzzleLeaderboard } from "../api.js";
import { useSignedIn } from "../auth.jsx";
import { syncSolves } from "../puzzles/solves.js";

const MEDALS = { 1: "🥇", 2: "🥈", 3: "🥉" };

const RECORD_COLUMN = {
  title: "W–L–D", hint: "Wins, losses and draws", num: true,
  cell: (entry) => `${entry.win}–${entry.loss}–${entry.draw}`,
};

// The three boards: points from games against the bots, Elo ratings from rated
// online games between signed-in players, and points from solving puzzles.
// Each lists its own columns, after the rank and the player's name.
const BOARDS = {
  bots: {
    label: "vs bots",
    load: getLeaderboard,
    rule: "Every win against a bot scores its rating ÷ 100: Grub is worth 4, Ignis the Dragon 32. "
      + "A draw scores half. Losses cost nothing, so aim high.",
    empty: "Nobody's on the board yet. Sign in and beat a bot to claim first place!",
    join: "Beat a bot to climb onto the board.",
    columns: [
      { title: "Points", num: true, cell: (entry) => <strong>{entry.points}</strong> },
      RECORD_COLUMN,
      {
        title: "Best win",
        cell: (entry) => (entry.best_win ? (
          <span className="best-win"><Avatar id={entry.best_win.id} />{entry.best_win.name.split(" ")[0]}</span>
        ) : "—"),
      },
    ],
  },
  players: {
    label: "vs players",
    load: getOnlineLeaderboard,
    rule: "Everyone starts at a 1200 rating. Rated online games move it up or down: beating a "
      + "higher-rated player gains more, and losses cost points. A game is rated when both "
      + "players are signed in.",
    empty: "No rated games yet. Sign in, invite a friend who's signed in too, and play!",
    join: "Play a rated online game to get on the board.",
    columns: [
      { title: "Rating", num: true, cell: (entry) => <strong>{entry.rating}</strong> },
      RECORD_COLUMN,
    ],
  },
  puzzles: {
    label: "puzzles",
    // Send the player's latest solves first, so they're counted.
    load: () => syncSolves().then(() => getPuzzleLeaderboard()),
    rule: "Every puzzle you solve with no wrong moves or hints scores its rating ÷ 100: the easiest "
      + "are worth 4, the hardest 27. Each puzzle counts once.",
    empty: "Nobody's solved a puzzle yet. Sign in and solve one to claim first place!",
    join: "Solve a puzzle without help to get on the board.",
    columns: [
      { title: "Points", num: true, cell: (entry) => <strong>{entry.points}</strong> },
      { title: "Solved", num: true, cell: (entry) => entry.solved },
      { title: "Hardest", hint: "Rating of the hardest puzzle solved", num: true, cell: (entry) => entry.hardest },
    ],
  },
};

// The leaderboard page. Anyone can look; signing in gets you on it.
export default function Leaderboard() {
  const signedIn = useSignedIn();
  const [boardId, setBoardId] = useState("bots");
  const [entries, setEntries] = useState(null);  // null while loading, "unavailable" on error
  const board = BOARDS[boardId];

  // Reload on switching boards, and on sign-in or sign-out so the player's own row is marked.
  useEffect(() => {
    let cancelled = false;
    setEntries(null);
    board.load()
      .then((list) => { if (!cancelled) setEntries(list); })
      .catch(() => { if (!cancelled) setEntries("unavailable"); });
    return () => { cancelled = true; };
  }, [board, signedIn]);

  let body;
  if (entries === null) {
    body = <p className="empty">Tallying the scores…</p>;
  } else if (entries === "unavailable") {
    body = <p className="empty">The leaderboard isn't available right now.</p>;
  } else if (entries.length === 0) {
    body = <p className="empty">{board.empty}</p>;
  } else {
    body = (
      <div className="leaderboard-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col" className="rank">#</th>
              <th scope="col">Player</th>
              {board.columns.map(({ title, hint, num }) => (
                <th key={title} scope="col" className={num ? "num" : undefined} title={hint}>{title}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, index) => (
              <tr key={index} className={entry.is_you ? "you" : undefined}>
                <td className="rank">{MEDALS[entry.rank] ?? entry.rank}</td>
                <td>{entry.name}{entry.is_you && <span className="you-tag"> (you)</span>}</td>
                {board.columns.map(({ title, num, cell }) => (
                  <td key={title} className={num ? "num" : undefined}>{cell(entry)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const onBoard = Array.isArray(entries) && entries.some((entry) => entry.is_you);
  return (
    <main className="leaderboard-page">
      <section className="panel leaderboard">
        <div className="panel-header">
          <h2>Leaderboard</h2>
          <div className="board-switch" role="group" aria-label="Which leaderboard">
            {Object.entries(BOARDS).map(([id, { label }]) => (
              <button key={id} type="button" aria-pressed={id === boardId}
                      className={id === boardId ? "chosen" : undefined} onClick={() => setBoardId(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="leaderboard-rule">{board.rule}</p>
        {body}
        {Array.isArray(entries) && !onBoard && (
          <p className="leaderboard-cta">
            {signedIn ? board.join : "Sign in (top right) to get on the board."}
          </p>
        )}
      </section>
    </main>
  );
}
