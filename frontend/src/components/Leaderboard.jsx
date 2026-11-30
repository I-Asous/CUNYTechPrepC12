import { useEffect, useState } from "react";
import Avatar from "./Avatar.jsx";
import { getLeaderboard, getOnlineLeaderboard } from "../api.js";
import { useSignedIn } from "../auth.jsx";

const MEDALS = { 1: "🥇", 2: "🥈", 3: "🥉" };

// The two boards: points from games against the bots, and Elo ratings from
// rated online games between signed-in players.
const BOARDS = {
  bots: {
    label: "vs bots",
    load: getLeaderboard,
    rule: "Every win against a bot scores its rating ÷ 100: Grub is worth 4, Ignis the Dragon 32. "
      + "A draw scores half. Losses cost nothing, so aim high.",
    empty: "Nobody's on the board yet. Sign in and beat a bot to claim first place!",
    join: "Beat a bot to climb onto the board.",
  },
  players: {
    label: "vs players",
    load: getOnlineLeaderboard,
    rule: "Everyone starts at a 1200 rating. Rated online games move it up or down: beating a "
      + "higher-rated player gains more, and losses cost points. A game is rated when both "
      + "players are signed in.",
    empty: "No rated games yet. Sign in, invite a friend who's signed in too, and play!",
    join: "Play a rated online game to get on the board.",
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
              <th scope="col" className="num">{boardId === "bots" ? "Points" : "Rating"}</th>
              <th scope="col" className="num" title="Wins, losses and draws">W–L–D</th>
              {boardId === "bots" && <th scope="col">Best win</th>}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, index) => (
              <tr key={index} className={entry.is_you ? "you" : undefined}>
                <td className="rank">{MEDALS[entry.rank] ?? entry.rank}</td>
                <td>{entry.name}{entry.is_you && <span className="you-tag"> (you)</span>}</td>
                <td className="num"><strong>{boardId === "bots" ? entry.points : entry.rating}</strong></td>
                <td className="num">{entry.win}–{entry.loss}–{entry.draw}</td>
                {boardId === "bots" && (
                  <td>
                    {entry.best_win ? (
                      <span className="best-win"><Avatar id={entry.best_win.id} />{entry.best_win.name.split(" ")[0]}</span>
                    ) : "—"}
                  </td>
                )}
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
