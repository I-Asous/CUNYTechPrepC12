import { useEffect, useState } from "react";
import Avatar from "./Avatar.jsx";
import { getMe, listGames } from "../api.js";

const RESULT_WORDS = { win: "Won", loss: "Lost", draw: "Drew" };
const SHOWN = 10;

const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

function shortDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// A link that downloads the game as a .pgn file, for opening in other chess apps.
function pgnHref(pgn) {
  return `data:application/x-chess-pgn;charset=utf-8,${encodeURIComponent(pgn)}`;
}

// The signed-in player's record against the bots and their latest games.
// `version` changes whenever a game is saved, to reload the list.
export default function MatchHistory({ bots, version }) {
  const [data, setData] = useState(null);  // { record, games }, or { unavailable: true }

  useEffect(() => {
    let cancelled = false;
    Promise.all([getMe(), listGames(SHOWN)])
      .then(([me, games]) => { if (!cancelled) setData({ record: me.record, games }); })
      .catch(() => { if (!cancelled) setData({ unavailable: true }); });
    return () => { cancelled = true; };
  }, [version]);

  const botName = (id) => bots.find((bot) => bot.id === id)?.name.split(" ")[0] ?? id;

  let body;
  if (!data) {
    body = <p className="empty">Fetching your scorebook…</p>;
  } else if (data.unavailable || !data.record) {
    body = <p className="empty">Your games can't be saved right now.</p>;
  } else if (data.games.length === 0) {
    body = <p className="empty">Beat a bot (or lose to one) and the game lands here.</p>;
  } else {
    const { win, loss, draw } = data.record;
    body = (
      <>
        <p className="record-line">
          {plural(win, "win")} · {plural(loss, "loss", "losses")} · {plural(draw, "draw")}
        </p>
        <ul className="saved-games">
          {data.games.map((game) => (
            <li key={game.id}>
              <Avatar id={game.opponent} />
              <span className="saved-game-text">
                <strong className={`result ${game.result}`}>{RESULT_WORDS[game.result]}</strong>
                {" vs "}{botName(game.opponent)}
                <span className="saved-game-detail">
                  {game.reason} · {plural(Math.ceil(game.plies / 2), "move")} · {shortDate(game.played_at)}
                </span>
              </span>
              <a href={pgnHref(game.pgn)} download={`chess-coach-${game.id}.pgn`}
                 title="Download this game as PGN">PGN</a>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <section className="panel match-history">
      <h2>Your games</h2>
      {body}
    </section>
  );
}
