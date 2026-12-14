import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";

import Avatar from "./components/Avatar.jsx";
import Board from "./components/Board.jsx";
import BotPicker from "./components/BotPicker.jsx";
import CoachChat from "./components/CoachChat.jsx";
import Confetti from "./components/Confetti.jsx";
import Leaderboard from "./components/Leaderboard.jsx";
import MatchHistory from "./components/MatchHistory.jsx";
import MoveHistory from "./components/MoveHistory.jsx";
import OnlineGame from "./components/OnlineGame.jsx";
import PromotionPicker from "./components/PromotionPicker.jsx";
import ThemeToggle from "./components/ThemeToggle.jsx";
import {
  askCoach, bestMoveHint, botMove, clearProgress, createRoom, getProgress, listBots, pieceHint, reviewMove,
  saveGame, saveProgress,
} from "./api.js";
import { AccountButton, useSignedIn } from "./auth.jsx";
import { kingInCheckSquare, toMove } from "./chessUtils.js";
import { syncSolves } from "./puzzles/solves.js";

// Three.js is big, so the 3D page only loads when someone opens it.
const Chess3D = lazy(() => import("./chess3d/Chess3D.jsx"));
// Same for the puzzles, which bring their own set of positions.
const Puzzles = lazy(() => import("./puzzles/Puzzles.jsx"));

// Which page we're on lives in the address bar, so links can be shared and
// the back button works: ?room=ABC123 for an online game, ?mode=3d for 3D
// chess, ?mode=puzzles for puzzles, ?mode=leaderboard for the leaderboard.
const PAGES = ["3d", "puzzles", "leaderboard"];

function pageFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const room = params.get("room")?.toUpperCase();
  if (room) return { mode: "room", room };
  const mode = params.get("mode");
  return { mode: PAGES.includes(mode) ? mode : "classic", room: null };
}

const MODES = [
  { mode: "classic", label: "Classic" },
  { mode: "3d", label: "3D chess" },
  { mode: "puzzles", label: "Puzzles" },
];

const WELCOME = {
  id: 0,
  from: "coach",
  text: "Hi! I'm Rook, your coach. Make a move and I'll tell you how it went. Pick up a " +
        "piece and I'll tell you if it's the right one. Stuck? Press Hint!",
};
const OFFLINE_TEXT = "I'm napping right now (I can't reach the coaching server), so no feedback " +
                     "for the moment. Keep playing and I'll wake up when it's back.";

const COLOR_NAMES = { w: "White", b: "Black" };
const BOT_MIN_DELAY_MS = 500;  // so instant bot replies don't look like a glitch

function startMessage(opponent) {
  if (!opponent) return "New game! You're playing both sides. 🎲";
  const { bot, color } = opponent;
  return `${bot.name} (~${bot.rating}) wants to play! You're ${COLOR_NAMES[color]}. Good luck!`;
}

function resumeMessage(opponent, plies) {
  const against = opponent ? `your game against ${opponent.bot.name}` : "your game";
  return `Welcome back! 📌 I've set up ${against} where you left off, on move ${Math.floor(plies / 2) + 1}.`;
}

function gameStatus(game, opponent) {
  const mover = COLOR_NAMES[game.turn()];
  const playerMoves = opponent && game.turn() === opponent.color;
  if (game.isCheckmate()) {
    if (!opponent) return `🏆 Checkmate! ${COLOR_NAMES[game.turn() === "w" ? "b" : "w"]} wins!`;
    return playerMoves ? `🫣 Checkmate. ${opponent.bot.name} wins this one.` : "🏆 Checkmate! You win!";
  }
  if (game.isStalemate()) return "🤝 Stalemate. It's a draw!";
  if (game.isInsufficientMaterial()) return "🤝 Draw: nobody has enough pieces left to checkmate.";
  if (game.isThreefoldRepetition()) return "🔁 Draw by threefold repetition.";
  if (game.isDraw()) return "😴 Draw by the 50-move rule.";
  if (game.inCheck()) return playerMoves ? "⚡ You're in check!" : `⚡ ${mover} is in check!`;
  if (!opponent) return `${mover} to move.`;
  return playerMoves ? "Your move!" : `${opponent.bot.name}'s turn.`;
}

function playerWon(game, opponent) {
  return game.isCheckmate() && (!opponent || game.turn() !== opponent.color);
}

export default function App() {
  const [page, setPage] = useState(pageFromUrl);
  const signedIn = useSignedIn();

  // On sign-in, send any solved puzzles that haven't reached the leaderboard yet.
  useEffect(() => {
    if (signedIn) syncSolves();
  }, [signedIn]);

  useEffect(() => {
    const sync = () => setPage(pageFromUrl());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  function goTo(mode, room = null) {
    const query = room ? `?room=${room}` : PAGES.includes(mode) ? `?mode=${mode}` : window.location.pathname;
    window.history.pushState(null, "", query);
    setPage({ mode: room ? "room" : mode, room });
  }

  // The title is the home link: back to the landing page (a bot game). A plain
  // click switches pages without reloading; Cmd/Ctrl-click still opens a new tab.
  function goHome(event) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (page.mode !== "classic") goTo("classic");
  }

  // A frame on one grid: the header's cells sit over the columns below, the
  // game types run down a rail on the left, and the right rail ends with the
  // leaderboard. (On narrow screens the right rail is hidden, so the left
  // rail, which becomes a bar across the top, gets a leaderboard button too.)
  return (
    <div className="app">
      <header>
        <span className="corner" aria-hidden="true" />
        <div className="masthead">
          <h1 className="logo">
            <a href="/" title="Home" onClick={goHome}>Chess Coach</a>
          </h1>
        </div>
        <p className="statement">
          Chess Coach is a place to play, practice and learn chess: against bots, against a friend
          or in three dimensions, with a coach who explains every move.
        </p>
        <p className="credit">Built at CUNY Tech Prep, Cohort 12.</p>
        <div className="corner theme-corner">
          <ThemeToggle />
          <AccountButton />
        </div>
      </header>

      <nav className="rail rail-left" aria-label="Game type">
        {MODES.map(({ mode, label }) => (
          <button key={mode} type="button" aria-current={page.mode === mode ? "page" : undefined}
                  className={page.mode === mode || (mode === "classic" && page.mode === "room") ? "active" : undefined}
                  onClick={() => goTo(mode)}>
            <span>{label}</span>
          </button>
        ))}
        <button type="button" className={`narrow-only${page.mode === "leaderboard" ? " active" : ""}`}
                aria-current={page.mode === "leaderboard" ? "page" : undefined} onClick={() => goTo("leaderboard")}>
          <span>Leaderboard</span>
        </button>
      </nav>

      {page.mode === "room" && <OnlineGame key={page.room} code={page.room} onLeave={() => goTo("classic")} />}
      {page.mode === "classic" && <BotGame onCreateRoom={(code) => goTo("room", code)} />}
      {page.mode === "leaderboard" && <Leaderboard />}
      {page.mode === "3d" && (
        <Suspense fallback={<main className="loading-3d">Building the cube…</main>}>
          <Chess3D />
        </Suspense>
      )}
      {page.mode === "puzzles" && (
        <Suspense fallback={<main className="loading-3d">Setting up the puzzles…</main>}>
          <Puzzles />
        </Suspense>
      )}

      <div className="rail rail-right">
        <span aria-hidden="true">play</span>
        <span aria-hidden="true">practice</span>
        <span aria-hidden="true">learn</span>
        <button type="button" className={page.mode === "leaderboard" ? "active" : undefined}
                aria-current={page.mode === "leaderboard" ? "page" : undefined} onClick={() => goTo("leaderboard")}>
          <span>leaderboard</span>
        </button>
      </div>
    </div>
  );
}

// Playing alone: against a bot or both sides, with Coach Rook's feedback.
function BotGame({ onCreateRoom }) {
  const [game] = useState(() => new Chess());
  const [fen, setFen] = useState(() => game.fen());   // bumps a re-render after every change to `game`
  const [selected, setSelected] = useState(null);
  const [flipped, setFlipped] = useState(false);
  const [pendingPromotion, setPendingPromotion] = useState(null);  // { from, to }
  const [reviews, setReviews] = useState({});       // "ply|fen after the move" -> review
  const [messages, setMessages] = useState([WELCOME]);
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bots, setBots] = useState([]);
  const [opponent, setOpponent] = useState(null);   // { bot, color: the player's color } or null for free play
  const [gameId, setGameId] = useState(0);          // bumped on every new game, so stale bot replies are dropped
  const [botThinking, setBotThinking] = useState(false);
  const nextId = useRef(1);
  const offlineNotified = useRef(false);
  const botRequested = useRef(null);  // "gameId|fen" the bot was last asked to move in
  const savedGameId = useRef(null);   // gameId of the last game sent to the match history
  const signedIn = useSignedIn();
  // Signed-in players' unfinished games are kept on the server. Syncing starts
  // only once their saved game has been loaded, so the empty board on page
  // load doesn't overwrite it.
  const syncReady = useRef(false);
  const [syncTick, setSyncTick] = useState(0);  // bumped when syncing starts, to send the current game
  const [historyVersion, setHistoryVersion] = useState(0);  // bumped when a game is saved, to refresh the list

  const playerToMove = !opponent || game.turn() === opponent.color;
  const lanMoves = () => game.history({ verbose: true }).map((move) => move.lan);

  // When a game against a bot ends, save it to the signed-in player's match
  // history (saveGame does nothing for guests), which also clears their saved
  // progress. Each game is saved once, so undoing past the end and finishing
  // again doesn't add a second entry; that, or a finished free-play game,
  // just clears the saved progress.
  useEffect(() => {
    if (!game.isGameOver()) return;
    if (opponent && savedGameId.current !== gameId) {
      savedGameId.current = gameId;
      saveGame(opponent.bot.id, opponent.color, lanMoves())
        .then((saved) => {
          if (!saved) return;
          addMessage({ from: "coach", kind: "saved", text: "📒 Saved to your match history." });
          setHistoryVersion((version) => version + 1);
        })
        .catch((error) => console.warn("Couldn't save the game:", error));
    } else if (syncReady.current) {
      clearProgress().catch((error) => console.warn("Couldn't clear your saved game:", error));
    }
  }, [fen, gameId, opponent]);

  // On sign-in, pick up the game the player left unfinished, unless they've
  // already started playing here. Waits for the bots so the opponent can be set up.
  useEffect(() => {
    if (!signedIn) {
      syncReady.current = false;
      return;
    }
    if (syncReady.current || bots.length === 0) return;
    let cancelled = false;
    getProgress()
      .then((saved) => {
        if (cancelled) return;
        if (saved?.moves.length && game.history().length === 0) resume(saved);
        syncReady.current = true;
        setSyncTick((tick) => tick + 1);
      })
      .catch((error) => console.warn("Couldn't load your saved game:", error));
    return () => { cancelled = true; };
  }, [signedIn, bots]);

  // After every change to an unfinished game, save it so the player can come
  // back to it. Saves are queued in order and coalesced (see api.js).
  useEffect(() => {
    if (!signedIn || !syncReady.current || game.isGameOver()) return;
    saveProgress(opponent?.bot.id ?? "", opponent?.color ?? "w", lanMoves())
      .catch((error) => console.warn("Couldn't save your game:", error));
  }, [fen, gameId, opponent, signedIn, syncTick]);

  useEffect(() => {
    listBots().then((list) => { setBots(list); setOnline(true); }).catch(() => {});
  }, []);

  // When it's the bot's turn, ask it for a move and play it.
  useEffect(() => {
    if (!opponent || playerToMove || game.isGameOver() || pendingPromotion) return;
    const key = `${gameId}|${fen}`;
    if (botRequested.current === key) return;
    botRequested.current = key;

    setBotThinking(true);
    const delay = new Promise((resolve) => setTimeout(resolve, BOT_MIN_DELAY_MS));
    Promise.all([callCoach(botMove(fen, opponent.bot.id)), delay]).then(([reply]) => {
      if (botRequested.current !== key) return;  // new game or undo while waiting
      setBotThinking(false);
      if (!reply || game.fen() !== fen) return;
      const uci = reply.move;
      game.move(toMove(uci));
      setFen(game.fen());
    });
  }, [fen, gameId, opponent, playerToMove, pendingPromotion]);

  const history = useMemo(() => game.history({ verbose: true }), [game, fen]);
  const lastMove = history.at(-1) ?? null;

  const targets = useMemo(() => {
    const map = new Map();
    if (selected) {
      for (const move of game.moves({ square: selected, verbose: true })) {
        map.set(move.to, { capture: Boolean(move.captured), promotion: Boolean(move.promotion) });
      }
    }
    return map;
  }, [game, fen, selected]);

  function addMessage(message) {
    const entry = { ...message, id: nextId.current++ };
    setMessages((current) => {
      // Piece hints replace the previous one instead of piling up.
      if (entry.kind === "piece" && current.at(-1)?.kind === "piece") {
        return [...current.slice(0, -1), entry];
      }
      return [...current, entry];
    });
  }

  // Runs a backend request, tracks whether the coach is reachable, and
  // returns null if the request failed.
  async function callCoach(request) {
    try {
      const result = await request;
      setOnline(true);
      offlineNotified.current = false;
      return result;
    } catch {
      setOnline(false);
      if (!offlineNotified.current) {
        offlineNotified.current = true;
        addMessage({ from: "coach", kind: "offline", text: OFFLINE_TEXT });
      }
      return null;
    }
  }

  async function playMove(from, to, promotion) {
    const fenBefore = game.fen();
    const move = game.move({ from, to, promotion });
    const ply = game.history().length - 1;
    setFen(game.fen());
    setSelected(null);

    const review = await callCoach(reviewMove(fenBefore, move.lan));
    if (!review) return;
    setReviews((current) => ({ ...current, [`${ply}|${move.after}`]: review }));
    // Skip if the move was undone while we waited (a bot reply on top of it is fine).
    if (game.history({ verbose: true })[ply]?.after === move.after) {
      addMessage({ from: "coach", kind: "review", quality: review.quality, text: review.message });
    }
  }

  async function selectPiece(square) {
    setSelected(square);
    const fenAtRequest = game.fen();
    const hint = await callCoach(pieceHint(fenAtRequest, square));
    if (hint && game.fen() === fenAtRequest) {
      addMessage({ from: "coach", kind: "piece", text: hint.message });
    }
  }

  function handleSquareClick(square) {
    if (game.isGameOver() || !playerToMove) return;
    const piece = game.get(square);

    if (piece && piece.color === game.turn()) {
      if (square === selected) setSelected(null);
      else selectPiece(square);
      return;
    }

    const target = targets.get(square);
    if (selected && target) {
      if (target.promotion) setPendingPromotion({ from: selected, to: square });
      else playMove(selected, square);
    }
    setSelected(null);
  }

  function undo() {
    if (!game.undo()) return;
    // Against a bot, take back the bot's reply too, so it's the player's turn again.
    if (opponent && game.turn() !== opponent.color && game.history().length > 0) game.undo();
    botRequested.current = null;
    setBotThinking(false);
    setFen(game.fen());
    setSelected(null);
    setPendingPromotion(null);
  }

  function newGame(nextOpponent = opponent, message = startMessage(nextOpponent)) {
    game.reset();
    botRequested.current = null;
    setGameId((id) => id + 1);
    setOpponent(nextOpponent);
    setFlipped(nextOpponent?.color === "b");
    setBotThinking(false);
    setFen(game.fen());
    setSelected(null);
    setPendingPromotion(null);
    setReviews({});
    setMessages([WELCOME, { id: nextId.current++, from: "coach", text: message }]);
  }

  // Set up a saved game ({ bot, color, moves }) from the server.
  function resume(saved) {
    const bot = bots.find((b) => b.id === saved.bot);
    if (saved.bot && !bot) return;  // that bot no longer exists
    const resumed = bot ? { bot, color: saved.color } : null;
    newGame(resumed, resumeMessage(resumed, saved.moves.length));
    try {
      for (const uci of saved.moves) game.move(toMove(uci));
    } catch {
      game.reset();  // the server checks the moves, so this shouldn't happen
    }
    setFen(game.fen());
  }

  async function startGame(botId, colorChoice) {
    if (botId === "friend") {
      const created = await callCoach(createRoom(colorChoice));
      if (created) onCreateRoom(created.code);
      return;
    }
    const bot = bots.find((b) => b.id === botId);
    if (!bot) return newGame(null);
    const color = colorChoice === "random" ? (Math.random() < 0.5 ? "w" : "b") : colorChoice;
    newGame({ bot, color });
  }

  async function requestHint() {
    const hint = await callCoach(bestMoveHint(game.fen()));
    if (hint) addMessage({ from: "coach", kind: "hint", text: hint.message });
  }

  async function sendMessage(text) {
    addMessage({ from: "user", text });
    setBusy(true);
    const answer = await callCoach(askCoach(game.fen(), game.history(), text));
    setBusy(false);
    if (answer) addMessage({ from: "coach", kind: "chat", text: answer.reply });
  }

  const reviewFor = (ply) => history[ply] && reviews[`${ply}|${history[ply].after}`];

  // Three columns: picking a rival and the moves on the left, the board in
  // the middle as the main focus, and Coach Rook on the right.
  return (
    <>
      <main>
        <div className="side-column setup-column">
          <BotPicker bots={bots} opponent={opponent} onStart={startGame} />
          <MoveHistory history={history} reviewFor={reviewFor} />
          {signedIn && <MatchHistory bots={bots} version={historyVersion} />}
        </div>

        <div className="board-column">
          <Board board={game.board()} flipped={flipped} selected={selected} targets={targets}
                 lastMove={lastMove} checkSquare={kingInCheckSquare(game)} onSquareClick={handleSquareClick} />
          <div className="controls">
            <p className="status">
              {gameStatus(game, opponent)}
              {botThinking && (
                <span className="thinking"> <Avatar id={opponent.bot.id} /> is thinking<span className="dots"><span>.</span><span>.</span><span>.</span></span></span>
              )}
            </p>
            <div className="buttons">
              <button onClick={undo} disabled={history.length === 0}>Undo</button>
              <button onClick={() => setFlipped((f) => !f)}>Flip board</button>
              <button onClick={() => newGame()}>New game</button>
            </div>
          </div>
        </div>

        <div className="side-column">
          <CoachChat messages={messages} online={online} busy={busy} onSend={sendMessage} onHint={requestHint} />
        </div>
      </main>

      {playerWon(game, opponent) && <Confetti key={gameId} />}

      {pendingPromotion && (
        <PromotionPicker color={game.turn()}
                         onPick={(type) => { playMove(pendingPromotion.from, pendingPromotion.to, type); setPendingPromotion(null); }}
                         onCancel={() => setPendingPromotion(null)} />
      )}
    </>
  );
}
