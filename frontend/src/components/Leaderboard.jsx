import { useEffect, useState } from "react";
import Avatar from "./Avatar.jsx";
import { getLeaderboard } from "../api.js";
import { useSignedIn } from "../auth.jsx";

const MEDALS = { 1: "🥇", 2: "🥈", 3: "🥉" };

// The leaderboard page: signed-in players ranked by points from their games
// against the bots. Anyone can look; signing in gets you on it.
export default function Leaderboard() {
  const signedIn = useSignedIn();
  const [entries, setEntries] = useState(null);  // null while loading, "unavailable" on error

  // Reload on sign-in or sign-out, so the player's own row is marked.
  useEffect(() => {
    let cancelled = false;
    getLeaderboard()
      .then((list) => { if (!cancelled) setEntries(list); })
      .catch(() => { if (!cancelled) setEntries("unavailable"); });
    return () => { cancelled = true; };
  }, [signedIn]);

  let body;
  if (entries === null) {
    body = <p className="empty">Tallying the scores…</p>;
  } else if (entries === "unavailable") {
    body = <p className="empty">The leaderboard isn't available right now.</p>;
  } else if (entries.length === 0) {
    body = <p className="empty">Nobody's on the board yet. Sign in and beat a bot to claim first place!</p>;
  } else {
    body = (
      <div className="leaderboard-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col" className="rank">#</th>
              <th scope="col">Player</th>
              <th scope="col" className="num">Points</th>
              <th scope="col" className="num" title="Wins, losses and draws">W–L–D</th>
              <th scope="col">Best win</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, index) => (
              <tr key={index} className={entry.is_you ? "you" : undefined}>
                <td className="rank">{MEDALS[entry.rank] ?? entry.rank}</td>
                <td>{entry.name}{entry.is_you && <span className="you-tag"> (you)</span>}</td>
                <td className="num"><strong>{entry.points}</strong></td>
                <td className="num">{entry.win}–{entry.loss}–{entry.draw}</td>
                <td>
                  {entry.best_win ? (
                    <span className="best-win"><Avatar id={entry.best_win.id} />{entry.best_win.name.split(" ")[0]}</span>
                  ) : "—"}
                </td>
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
        </div>
        <p className="leaderboard-rule">
          Every win against a bot scores its rating ÷ 100: Grub is worth 4, Ignis the Dragon 32.
          A draw scores half. Losses cost nothing, so aim high.
        </p>
        {body}
        {Array.isArray(entries) && !onBoard && (
          <p className="leaderboard-cta">
            {signedIn ? "Beat a bot to climb onto the board." : "Sign in (top right) to get on the board."}
          </p>
        )}
      </section>
    </main>
  );
}
