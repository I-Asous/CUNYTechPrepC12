import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";

import Board, { GLYPHS } from "../components/Board.jsx";
import Confetti from "../components/Confetti.jsx";
import PromotionPicker from "../components/PromotionPicker.jsx";
import { useSignedIn } from "../auth.jsx";
import { kingInCheckSquare, toMove } from "../chessUtils.js";
import {
  LEVELS, LEVELS_PER_TIER, TIERS, finishPuzzle, goToTier, levelRating, loadProgress, nextPuzzle, saveProgress, tierOf,
} from "./path.js";
import { addSolve } from "./solves.js";
import { THEMES } from "./themes.js";

const COLOR_NAMES = { w: "White", b: "Black" };
const REPLY_DELAY_MS = 500;   // before the opponent answers a right move
const WRONG_DELAY_MS = 900;   // how long a wrong move stays on the board
const REVEAL_DELAY_MS = 800;  // between moves when showing the solution

const RIGHT_TEXTS = ["Yes! Keep going…", "That's it. What's next?", "Good. Now finish the job."];
const WRONG_TEXTS = [
  "Not that one. Look at every check and capture first.",
  "Not quite. What would they play back?",
  "Still not it. A hint might help!",
];

// A puzzle that's just been put on the board. `phase` is whose turn it is to act:
//   solve  - the player is looking for the next move
//   reply  - a right move was played; the opponent is about to answer
//   wrong  - a wrong move is on the board, about to be taken back
//   reveal - the solution is being played out
//   done   - solved or shown; waiting for "Next puzzle"
function startPuzzle(progress) {
  const puzzle = nextPuzzle(progress);
  const color = new Chess(puzzle.fen).turn();
  return {
    puzzle,
    color,
    level: progress.level,
    fen: puzzle.fen,
    step: 0,             // moves of the solution played so far
    lastMove: null,
    attempt: null,       // { fen, lastMove } of the wrong move being shown
    phase: "solve",
    result: null,        // set when done: "clean", "helped" or "revealed"
    mistakes: 0,
    hints: 0,            // hints given for the current move
    helped: false,       // any wrong move or hint so far
    messages: [{ from: "coach", text: `You're ${COLOR_NAMES[color]}. Find the best move!` }],
  };
}

const say = (play, text, from = "coach") => [...play.messages, { from, text }];

// The position after playing the solution's next move.
function playSolutionMove(play) {
  const game = new Chess(play.fen);
  const move = game.move(toMove(play.puzzle.moves.split(" ")[play.step]));
  return { fen: game.fen(), lastMove: move, step: play.step + 1 };
}

function finishMessage(result, theme, before, after) {
  if (result === "revealed") return `The idea was ${theme}. Here's another puzzle at this level when you're ready.`;
  if (result === "helped") {
    return `Solved! That was ${theme}. You had some help, so let's try one more at this level.`;
  }
  if (after.complete && !before.complete) {
    return `Solved! That was ${theme}, and that was the last level. You've finished the whole path! 👑`;
  }
  if (after.level === before.level) return `Solved! That was ${theme}.`;
  if (tierOf(after.level) !== tierOf(before.level)) {
    return `Solved! That was ${theme}. You've made it to the ${tierOf(after.level).name} tier! 🎉`;
  }
  return `Solved! That was ${theme}. On to level ${after.level}.`;
}

function statusText({ phase, result, color }) {
  if (phase === "wrong") return "✗ Not quite. Try again!";
  if (phase === "reply") return "✓ Right!";
  if (phase === "reveal") return "Here's how it goes…";
  if (phase === "done") return result === "revealed" ? "That's the solution." : "🏆 Puzzle solved!";
  return `${COLOR_NAMES[color]} to move. Find the best move!`;
}

// Puzzles that get harder as you solve them. They ship with the site (see
// puzzles.json), so this page works without the backend.
export default function Puzzles() {
  const [progress, setProgress] = useState(loadProgress);
  const [play, setPlay] = useState(() => startPuzzle(progress));
  const [selected, setSelected] = useState(null);
  const [pendingPromotion, setPendingPromotion] = useState(null);  // { from, to }
  const [celebrate, setCelebrate] = useState(false);               // finished a tier
  const messagesRef = useRef(null);
  const signedIn = useSignedIn();

  const { puzzle, phase } = play;
  const solution = puzzle.moves.split(" ");
  const position = play.attempt ?? play;
  const game = useMemo(() => new Chess(position.fen), [position.fen]);

  const targets = useMemo(() => {
    const map = new Map();
    if (selected) {
      for (const move of game.moves({ square: selected, verbose: true })) {
        map.set(move.to, { capture: Boolean(move.captured), promotion: Boolean(move.promotion) });
      }
    }
    return map;
  }, [game, selected]);

  useEffect(() => {
    const list = messagesRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [play.messages.length]);

  function updateProgress(next) {
    setProgress(next);
    saveProgress(next);
  }

  // `changes` is what the last move changed in `play`.
  function finish(changes, result) {
    const after = finishPuzzle(progress, puzzle, result);
    const { name } = THEMES[puzzle.theme];
    const last = { ...play, ...changes };
    setPlay({ ...last, phase: "done", result, messages: say(last, finishMessage(result, name, progress, after)) });
    setCelebrate(tierOf(after.level) !== tierOf(progress.level) || after.complete !== progress.complete);
    updateProgress(after);
    if (result === "clean") addSolve(puzzle.id);
  }

  // The moves that happen by themselves: the opponent's replies, taking back a
  // wrong move, and playing out the solution.
  useEffect(() => {
    const delay = { reply: REPLY_DELAY_MS, wrong: WRONG_DELAY_MS, reveal: REVEAL_DELAY_MS }[phase];
    if (!delay) return;
    const timer = setTimeout(() => {
      if (phase === "wrong") return setPlay({ ...play, attempt: null, phase: "solve" });
      const next = playSolutionMove(play);
      if (next.step === solution.length) finish(next, "revealed");
      else setPlay({ ...play, ...next, phase: phase === "reply" ? "solve" : "reveal" });
    }, delay);
    return () => clearTimeout(timer);
  }, [play]);  // eslint-disable-line react-hooks/exhaustive-deps

  function tryMove(from, to, promotion) {
    const attempt = new Chess(play.fen);
    const move = attempt.move({ from, to, promotion });
    const messages = say(play, move.san, "user");

    // Any checkmate is right, even if it's not the one in the solution.
    if (attempt.isCheckmate() || move.lan === solution[play.step]) {
      const next = { fen: attempt.fen(), lastMove: move, step: play.step + 1, messages };
      if (attempt.isCheckmate() || next.step === solution.length) {
        finish(next, play.helped ? "helped" : "clean");
      } else {
        const text = RIGHT_TEXTS[(next.step >> 1) % RIGHT_TEXTS.length];
        setPlay({ ...play, ...next, hints: 0, phase: "reply", messages: say({ messages }, text) });
      }
      return;
    }

    const text = WRONG_TEXTS[Math.min(play.mistakes, WRONG_TEXTS.length - 1)];
    setPlay({
      ...play, phase: "wrong", attempt: { fen: attempt.fen(), lastMove: move },
      mistakes: play.mistakes + 1, helped: true, messages: say({ messages }, text),
    });
    if (progress.streak) updateProgress({ ...progress, streak: 0 });
  }

  function handleSquareClick(square) {
    if (phase !== "solve") return;
    const piece = game.get(square);
    if (piece && piece.color === play.color) return setSelected(square === selected ? null : square);
    const target = targets.get(square);
    if (target?.promotion) setPendingPromotion({ from: selected, to: square });
    else if (target) tryMove(selected, square);
    setSelected(null);
  }

  // First the idea, then the piece to move (picked up for the player).
  function hint() {
    const from = solution[play.step].slice(0, 2);
    const giveIdea = play.hints === 0 && play.step === 0;
    if (!giveIdea) setSelected(from);
    setPlay({
      ...play, hints: play.hints + 1, helped: true,
      messages: say(play, giveIdea ? `💡 ${THEMES[puzzle.theme].hint}` : `💡 Try moving the piece on ${from}.`),
    });
    if (progress.streak) updateProgress({ ...progress, streak: 0 });
  }

  function reveal() {
    setSelected(null);
    setPlay({ ...play, phase: "reveal", helped: true, messages: say(play, "No problem, let's look at it together.") });
    if (progress.streak) updateProgress({ ...progress, streak: 0 });
  }

  function start(nextProgress) {
    setSelected(null);
    setPendingPromotion(null);
    setCelebrate(false);
    setPlay(startPuzzle(nextProgress));
  }

  function pickTier(tier) {
    if (tier === tierOf(progress.level)) return;
    const next = goToTier(progress, tier);
    updateProgress(next);
    start(next);
  }

  const tier = tierOf(progress.level);
  const mark = phase === "wrong" ? " wrong" : phase === "reply" || (phase === "done" && play.result !== "revealed") ? " right" : "";

  return (
    <>
      <main className="puzzles">
        <div className="side-column setup-column">
          <section className="panel setup">
            <div className="panel-header">
              <h2>Puzzle path</h2>
            </div>

            <h3 className="setup-label" id="puzzle-tier">Tier</h3>
            <div className="bot-cards wrap" role="radiogroup" aria-labelledby="puzzle-tier">
              {TIERS.map((t) => (
                <button key={t.name} type="button" role="radio" aria-checked={t === tier}
                        aria-label={`${t.name}, rated ${levelRating(t.firstLevel)} and up`}
                        className={`bot-card tier-card${t === tier ? " chosen" : ""}`} onClick={() => pickTier(t)}>
                  <span className="tier-piece" aria-hidden="true">{GLYPHS[t.piece]}{"︎"}</span>
                  <span className="bot-name">{t.name}</span>
                  <span className="bot-rating">{levelRating(t.firstLevel)}+</span>
                </button>
              ))}
            </div>

            <h3 className="setup-label">Level {progress.level} of {LEVELS}</h3>
            <div className="level-steps" aria-hidden="true">
              {Array.from({ length: LEVELS_PER_TIER }, (_, i) => {
                const level = tier.firstLevel + i;
                const done = level < progress.level || (level === LEVELS && progress.complete);
                return <span key={level} className={done ? "done" : level === progress.level ? "now" : undefined} />;
              })}
            </div>
            <p className="setup-description">
              Solve a puzzle with no wrong moves or hints to go up a level. Each level is harder than
              the last. Too easy? Skip ahead to a higher tier.
            </p>
          </section>

          <section className="panel">
            <h2>Your record</h2>
            <dl className="puzzle-stats">
              <div><dt>Streak</dt><dd>{progress.streak}</dd></div>
              <div><dt>Best streak</dt><dd>{progress.bestStreak}</dd></div>
              <div><dt>Solved</dt><dd>{progress.solved}</dd></div>
              <div><dt>Top level</dt><dd>{progress.furthest}</dd></div>
            </dl>
            <p className="setup-description">
              {signedIn
                ? "Every puzzle you solve without help scores points on the leaderboard."
                : "Sign in (top right) to put the puzzles you solve without help on the leaderboard."}
            </p>
          </section>
        </div>

        <div className={`board-column${mark}`}>
          <Board board={game.board()} flipped={play.color === "b"} selected={selected} targets={targets}
                 lastMove={position.lastMove} checkSquare={kingInCheckSquare(game)} onSquareClick={handleSquareClick} />
          <div className="controls">
            <p className="status" role="status">{statusText(play)}</p>
            <div className="buttons">
              {phase === "done" ? (
                <button className="primary" onClick={() => start(progress)}>Next puzzle →</button>
              ) : (
                <>
                  <button onClick={hint} disabled={phase !== "solve" || play.hints >= (play.step === 0 ? 2 : 1)}>Hint</button>
                  <button onClick={reveal} disabled={phase !== "solve"}>Show solution</button>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="side-column">
          <section className="panel coach">
            <div className="panel-header">
              <h2>Coach Rook</h2>
              <span className="puzzle-rating">Level {play.level} · rated {puzzle.rating}</span>
            </div>
            <div className="messages" ref={messagesRef} aria-live="polite">
              {play.messages.map((message, i) => (
                <div key={i} className={`message ${message.from}`}>{message.text}</div>
              ))}
            </div>
            {phase === "done" && (
              <p className="puzzle-source">
                <a href={`https://lichess.org/training/${puzzle.id}`} target="_blank" rel="noreferrer">
                  See this puzzle on Lichess
                </a>
              </p>
            )}
          </section>
        </div>
      </main>

      {celebrate && <Confetti key={progress.level} />}

      {pendingPromotion && (
        <PromotionPicker color={play.color}
                         onPick={(type) => { tryMove(pendingPromotion.from, pendingPromotion.to, type); setPendingPromotion(null); }}
                         onCancel={() => setPendingPromotion(null)} />
      )}
    </>
  );
}
