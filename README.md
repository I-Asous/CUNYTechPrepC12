# CUNYTechPrepC12

A chess game built with Python and Pygame for CUNY Tech Prep, Cohort 12.

## Project Goal

We're building a chess coach: a bot that finds the best move in any position and gives the player feedback on their own moves. After each move, the coach will:

- **Recommend the best move** for the current position.
- **Suggest a better piece to move** when moving a different piece would have improved the player's position more.
- **Flag mistakes** when a piece was moved to a weak or losing square.
- **Explain why** in plain language, for example "this leaves your knight undefended" or "this gives up control of the center."

The bot's decisions and explanations will draw on chess datasets such as game databases, opening theory, and annotated positions.

> **Status:** The website and the coach work. The coach grades moves with Stockfish, explains them with rule-based descriptions and the datasets below, and answers chat questions by keyword matching (no AI model calls yet).

## Group Members

| Name                    | Role          |
| ----------------------- | ------------- |
| Argurjana (Ari) Olloni  | Group Manager |
| Ludwin Tenezaca         | Member        |
| Islam Asous             | Member        |
| Maisha Tasnim Chowdhury | Member        |

## Tech Stack

**Frontend** (`frontend/`)

| Tool                                          | Used for                                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------------------- |
| [React](https://react.dev/) 19                 | The website's UI                                                                       |
| [Vite](https://vite.dev/) 8                    | Dev server and build; forwards `/api` requests (including WebSockets) to the backend |
| [chess.js](https://github.com/jhlywa/chess.js) | Move rules for the classic board in the browser                                        |
| [Three.js](https://threejs.org/) 0.186         | The rotatable 3D board                                                                 |
| Web Workers                                   | Run the 3D chess bot off the main thread                                               |
| Google Fonts (Inter Tight)                    | Typography                                                                             |

**Backend** (`backend/`)

| Tool                                                     | Used for                                                            |
| -------------------------------------------------------- | ------------------------------------------------------------------- |
| Python 3 + [FastAPI](https://fastapi.tiangolo.com/)       | The coaching API and online game rooms                              |
| [Uvicorn](https://www.uvicorn.org/)                       | Runs the API server, including WebSockets for online games and chat |
| [python-chess](https://python-chess.readthedocs.io/)      | Move rules, board analysis and talking to Stockfish                 |
| [Stockfish](https://stockfishchess.org/)                  | Chess engine behind move grading, hints and the classic bots        |
| SQLite                                                   | Local copy of the chess datasets                                    |
| [zstandard](https://github.com/indygreg/python-zstandard) | Reading the compressed Lichess data files                           |

**Data:** the Lichess [opening names](https://github.com/lichess-org/chess-openings), [puzzle database](https://database.lichess.org/#puzzles), [evaluations database](https://database.lichess.org/#evals) and [masters explorer API](https://lichess.org/api#tag/Opening-Explorer). See [Datasets](#datasets).

**Original prototype** (`chess/`): Python with [Pygame](https://www.pygame.org/).

## Getting Started

### Requirements

- Python 3
- [Pygame](https://www.pygame.org/)

```bash
pip install pygame
```

### Running the Game

```bash
cd chess
python3 gui.py
```

### Running the Website

Requires [Node.js](https://nodejs.org/) 20 or newer.

```bash
cd frontend
npm install
npm run dev
```

Then open http://localhost:5173. The coach panel calls the backend on port 8000. If the backend isn't running, the coach shows as offline, but the board and move history still work.

### Running the Backend

Requires [Stockfish](https://stockfishchess.org/download/) (on macOS: `brew install stockfish`). If it isn't on your PATH, set `STOCKFISH_PATH` to its location.

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m app.data.build        # downloads and loads the datasets (see below)
uvicorn app.main:app --reload --port 8000
```

### Accounts and Match History (optional)

Players can sign in with [Clerk](https://clerk.com/) to save their progress: an unfinished game is kept so they can pick it up after a reload or on another device, and finished games against bots go to their match history, with their win/loss/draw record. Guests can still play everything; their games just aren't saved. Without the settings below, the site runs with no sign-in button.

1. Create an application in the Clerk dashboard. From **API keys**, copy the publishable key and the JWKS URL.
2. Create a free Postgres database on [Neon](https://neon.com/) and copy its connection string.
3. Copy `frontend/.env.example` to `frontend/.env.local` and `backend/.env.example` to `backend/.env`, then fill them in. Both files are gitignored. Never commit the database connection string.
4. Start the backend with the settings loaded:

   ```bash
   uvicorn app.main:app --reload --port 8000 --env-file .env
   ```

| Variable                     | Used by  | What it is                                                         |
| ---------------------------- | -------- | ------------------------------------------------------------------ |
| `VITE_CLERK_PUBLISHABLE_KEY` | frontend | Clerk publishable key. Turns on the sign-in button.                |
| `CLERK_JWKS_URL`             | backend  | Clerk's public keys, used to check sign-in tokens                  |
| `CLERK_AUTHORIZED_PARTIES`   | backend  | Comma-separated site URLs allowed to send tokens (optional)        |
| `DATABASE_URL`               | backend  | Postgres connection string. Secret.                                |

When a signed-in player's game against a bot ends, the frontend sends its moves to `POST /api/games`. The server replays them, works out the result itself, and saves the game with its PGN. `GET /api/games` lists the player's recent games, and `GET /api/me` shows who is signed in and their record.

While a signed-in player is in the middle of a game (against a bot or in free play), the frontend sends it to `PUT /api/progress` after every move. The server replays the moves and keeps one unfinished game per player. On the next visit, `GET /api/progress` hands it back and the board is set up where they left off. Saving a finished game clears it, and `DELETE /api/progress` clears it for free-play games. Tables are created on first use, so an existing database picks up new tables without a migration.

The **leaderboard** (the last label on the right rail, or `?mode=leaderboard`) ranks signed-in players by points from their bot games: a win is worth the bot's rating ÷ 100 (Grub 4, Ignis 32), a draw half that, and losses cost nothing. Anyone can view it at `GET /api/leaderboard`. Its **puzzles** board (`GET /api/leaderboard/puzzles`) scores [puzzles](#puzzles) instead: each one solved with no wrong moves or hints is worth its rating ÷ 100, once per player. Players appear under their Clerk username, or first name and last initial, which the frontend sends to `PUT /api/profile` on sign-in. Email addresses are never stored or shown.

## Deployment

The site runs on [Render](https://render.com/)'s free plan as a single web service. The [Dockerfile](Dockerfile) builds the frontend, installs Stockfish and the backend, and starts uvicorn. FastAPI serves the API under `/api` and the built frontend for everything else, so the site and the API share one URL.

Render deploys from `main` using [render.yaml](render.yaml), and every merge to `main` redeploys the site. To set it up again from scratch, open render.com, choose **New → Blueprint**, and pick this repo.

Sign-in and saving games need the four variables from [Accounts and Match History](#accounts-and-match-history-optional), set under the service's **Environment** tab. Set `CLERK_AUTHORIZED_PARTIES` to the site's `onrender.com` URL. Render passes `VITE_CLERK_PUBLISHABLE_KEY` to the Docker build, which bakes it into the frontend, so changing it needs a redeploy. Clerk's production keys need a domain you own, so the `onrender.com` site uses the development keys.

To try the production build locally:

```bash
docker build -t chess-coach .
docker run -p 8000:8000 chess-coach
```

Then open http://localhost:8000.

Limits of the free plan:

- **Sleep:** the service goes to sleep after 15 minutes without visitors, and the next visit takes about a minute to wake it.
- **No datasets:** the 1 GB dataset database isn't deployed, so the deployed coach skips opening names, puzzle tactics and masters statistics. Move grading, hints, bots and chat still work.
- **Restarts end online games:** online games are kept in memory, so they're lost whenever Render restarts or redeploys the service.

## Practice Bots

Pick an opponent and a color in the Opponent panel, then press Start game. The coach reviews your moves, not the bot's. Undo takes back your last move and the bot's reply.

| Bot                  | Rating (rough) | How it plays                                                                 |
| -------------------- | -------------- | ---------------------------------------------------------------------------- |
| Grub the Goblin      | ~400           | Random moves, grabs captures                                                 |
| Pip the Squire       | ~800           | Picks from Stockfish's top 8 moves, often not the best                       |
| Barnaby the Bard     | ~1100          | Picks from Stockfish's top 5, usually a good one                             |
| Elowen the Elf       | ~1500          | Stockfish limited to 1500 Elo                                                |
| Ambrose the Monk     | ~1800          | Follows opening theory from the openings dataset, then Stockfish at 1800 Elo |
| Morwen the Sorceress | ~2200          | Stockfish limited to 2200 Elo                                                |
| Ignis the Dragon     | ~3200          | Stockfish at full strength                                                   |

Bots are defined in `backend/app/bots.py`, and their portraits are drawn in `frontend/src/components/Avatar.jsx`, keyed by bot id. Stockfish can't play below about 1320 Elo, so the weakest bots choose randomly among its top moves instead.

## 3D Chess

The **🧊 3D Chess** tab has two three-dimensional variants, played against a bot in a rotatable 3D view (drag to spin, scroll to zoom). The "How to play" panel explains how each piece moves.

| Variant    | Board   | About                                                                                                              |
| ---------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| Raumschach | 5×5×5 | The classic space chess by Ferdinand Maack (1907). Adds the Unicorn, which moves through the corners of the cubes. |
| Skyscraper | 8×8×3 | Our own variant: the normal chess army on three stacked boards, White on the bottom and Black on the top.          |

Raumschach's pawn rules have several historical versions. We use the commonly played one: pawns move one step forward or one level toward the enemy, capture one step diagonally in those directions, and promote on the far corner row (E5 for White, A1 for Black). Neither variant has castling or en passant.

Stockfish only plays normal chess, so the 3D variants have their own rules engine and bot in `frontend/src/chess3d/`. The bot searches a few moves ahead in a Web Worker so the page stays smooth. There are three levels: Flick the Fairy (easy), Zephyr the Genie (medium) and Nefer the Sphinx (hard). Coach Rook doesn't cover 3D games.

## Puzzles

The **Puzzles** tab (`?mode=puzzles`) is a path of 60 levels in six tiers, from Pawn (rated 400+) to King (2400+). Each level's puzzles are rated 40 points higher than the last level's.

- Solving a puzzle with no wrong moves or hints moves you up a level. If you needed help, you get another puzzle at the same level.
- **Hint** first describes the idea, then picks up the piece to move. **Show solution** plays the answer out.
- Any checkmate counts as right, even if it isn't the one in the solution.
- Strong players can skip ahead by picking a higher tier.

Levels and streaks are saved in the browser (not to your account), so guests keep theirs too, but they don't follow you to another device.

Puzzles solved without help also go to the puzzles leaderboard, through `POST /api/puzzles/solved`. Until the server has them they wait in the browser, so a guest's solves count once they sign in. The server scores each puzzle by its own copy of the ratings, but the solutions ship with the site, so it can't check that a puzzle was really solved.

The 1,500 puzzles come from the Lichess puzzle database and ship with the site in `frontend/src/puzzles/puzzles.json`, so the tab works without the backend or the datasets. To pick a fresh set after rebuilding the datasets, run `python -m app.data.puzzle_path` in `backend/`.

## Playing a Friend Online

Pick the **Friend** card, choose your color and press Let's play. You get a link (and a short code) to send to a friend. When they open it and enter a name, the game starts. Moves and chat sync live over a WebSocket, and anyone else who opens the link can watch and chat.

- The server checks every move, so the game can't be cheated by editing the page.
- Refreshing the page reconnects you to your seat.
- After the game, either player can start a rematch with colors swapped.
- Coach Rook sits out games against people, so there are no hints mid-game.
- Games live in the backend's memory, so they disappear when it restarts. There are no accounts yet; players just pick a display name.

## Datasets

The coach's feedback draws on these sources. `python -m app.data.build` loads them into `backend/data/chess_data.sqlite`, which is about 1 GB and isn't committed.

| Dataset     | Source                                                                     | What the coach uses it for                                                           |
| ----------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Openings    | [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) | Naming the opening and telling when a player leaves known theory                     |
| Puzzles     | [Lichess puzzle database](https://database.lichess.org/#puzzles)            | Spotting tactics (forks, pins, hanging pieces) and explaining them in plain language |
| Evaluations | [Lichess evaluations database](https://database.lichess.org/#evals)         | Precomputed Stockfish analysis for common early-game positions                       |
| Masters     | [Lichess masters explorer](https://lichess.org/api#tag/Opening-Explorer)    | How often strong players chose each move                                             |

The full puzzle and evaluation files are large, so the build keeps a subset: puzzles with at least 80 popularity and 1,000 plays, and evaluations for positions with 26 or more pieces taken from the first 5 million records. `python -m app.data.build --help` lists the options for keeping more.

## Controls

| Input                        | Action         |
| ---------------------------- | -------------- |
| Click a piece, then a square | Move the piece |
| `U`                        | Undo           |
| `R`                        | Reset          |
| `F`                        | Flip board     |

## Project Structure

```
chess/
├── board.py   # Board state and move logic
└── gui.py     # Pygame interface
backend/
└── app/
    ├── main.py, routes.py, schemas.py  # FastAPI app and endpoints
    ├── auth.py                         # checks Clerk sign-in tokens
    ├── db.py, history.py               # saved games: the database and saving/listing them
    ├── progress.py                     # each player's unfinished game, to resume later
    ├── leaderboard.py                  # ranking players: against bots, online and on puzzles
    ├── puzzles.py                      # saves solved puzzles for the leaderboard
    ├── coach.py                        # grades moves, piece hints, best-move hints
    ├── chatbot.py                      # answers chat questions by topic
    ├── bots.py                         # practice opponents
    ├── rooms.py                        # online games between people, with chat
    ├── explain.py                      # plain-language reasons a move is good or bad
    ├── engine.py                       # Stockfish wrapper
    └── data/                           # one module per dataset, plus build.py to load them
                                        # and puzzle_path.py to export the Puzzles tab's set
frontend/      # React website
└── src/
    ├── App.jsx                     # bot games, and switching to an online game
    ├── api.js                      # calls to the backend
    ├── auth.jsx                    # Clerk sign-in and the account button
    ├── useRoom.js                  # live connection to an online game
    ├── chessUtils.js               # small helpers shared by both kinds of game
    ├── chess3d/
    │   ├── variants.js             # 3D boards, setups and rules text
    │   ├── engine.js               # 3D move rules, check and game end
    │   ├── bot.js, bot.worker.js   # the 3D bot, run off the main thread
    │   ├── Board3D.jsx             # Three.js view
    │   └── Chess3D.jsx             # the 3D chess page
    ├── puzzles/
    │   ├── puzzles.json            # the puzzles, grouped by level
    │   ├── path.js                 # levels, tiers and saved progress
    │   ├── themes.js               # names and hints for each tactic
    │   ├── solves.js               # sends solved puzzles to the leaderboard
    │   └── Puzzles.jsx             # the puzzles page
    └── components/
        ├── Board.jsx               # clickable board
        ├── PromotionPicker.jsx     # choose a piece when a pawn promotes
        ├── CoachChat.jsx           # coach messages, chat box, Hint button
        ├── MoveHistory.jsx         # numbered list of the game's moves
        ├── MatchHistory.jsx        # signed-in players' record and recent games
        ├── Leaderboard.jsx         # the leaderboard page
        ├── BotPicker.jsx           # choose an opponent and color
        ├── OnlineGame.jsx          # a game against a friend
        ├── GameChat.jsx            # chat between players
        └── InvitePanel.jsx         # invite link and who's in the game
Dockerfile     # production build: frontend + backend + Stockfish in one container
render.yaml    # Render deployment settings
```
