"""Request and response shapes for the API.

These mirror what frontend/src/api.js sends and expects back.
Positions are FEN strings and moves are UCI ("e2e4", "e7e8q").
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

MoveQuality = Literal["best", "good", "inaccuracy", "mistake", "blunder"]


class ReviewRequest(BaseModel):
    fen: str   # position before the move
    move: str  # UCI


class ReviewResponse(BaseModel):
    quality: MoveQuality
    message: str


class PieceHintRequest(BaseModel):
    fen: str
    square: str  # e.g. "g1"


class PieceHintResponse(BaseModel):
    is_best: bool
    message: str


class HintRequest(BaseModel):
    fen: str


class HintResponse(BaseModel):
    best: str  # UCI
    message: str


class ChatRequest(BaseModel):
    fen: str
    history: list[str]  # the game's moves so far, in SAN ("e4", "Nf3")
    message: str


class ChatResponse(BaseModel):
    reply: str


class Bot(BaseModel):
    id: str
    name: str
    rating: int  # rough estimate
    description: str


class BotMoveRequest(BaseModel):
    fen: str
    bot: str  # Bot.id


class BotMoveResponse(BaseModel):
    move: str  # UCI


class CreateRoomRequest(BaseModel):
    color: Literal["w", "b", "random"] = "random"  # the creator's color


class CreateRoomResponse(BaseModel):
    code: str


class Record(BaseModel):
    win: int
    loss: int
    draw: int


class MeResponse(BaseModel):
    user_id: str             # Clerk user ID
    games_saved: int | None  # None if saving games isn't set up on the server
    record: Record | None    # results against the bots; None like games_saved


class Progress(BaseModel):
    """An unfinished game the player can come back to."""
    bot: str = ""                     # Bot.id, or "" for free play
    color: Literal["w", "b"] = "w"    # the player's color
    moves: list[str] = Field(default_factory=list, max_length=1000)  # every move so far, in UCI


class SaveGameRequest(BaseModel):
    bot: str                   # Bot.id
    color: Literal["w", "b"]   # the player's color
    moves: list[str] = Field(max_length=1000)  # every move of the game from the start, in UCI


class SavedGame(BaseModel):
    id: int
    kind: Literal["bot"]
    opponent: str                            # Bot.id
    color: Literal["w", "b"]                 # the player's color
    result: Literal["win", "loss", "draw"]   # from the player's side
    reason: str                              # "checkmate", "stalemate", ...
    plies: int                               # half-moves played
    pgn: str
    played_at: datetime


class ProfileRequest(BaseModel):
    name: str = Field(max_length=200)  # trimmed to 40 characters on the server


class ProfileResponse(BaseModel):
    name: str  # as stored and shown on the leaderboard


class BestWin(BaseModel):
    id: str    # Bot.id
    name: str


class LeaderboardEntry(BaseModel):
    rank: int              # players on the same points share a rank
    name: str
    points: int            # a win is worth the bot's rating / 100, a draw half that
    win: int
    loss: int
    draw: int
    best_win: BestWin | None  # the strongest bot they've beaten
    is_you: bool           # the signed-in caller's own row


class OnlineLeaderboardEntry(BaseModel):
    rank: int              # players on the same rating share a rank
    name: str
    rating: int            # Elo, starting at 1200
    win: int
    loss: int
    draw: int
    is_you: bool           # the signed-in caller's own row


class PuzzleLeaderboardEntry(BaseModel):
    rank: int              # players on the same points share a rank
    name: str
    points: int            # each solved puzzle is worth its rating / 100
    solved: int            # puzzles solved with no wrong moves or hints
    hardest: int           # rating of the hardest one
    is_you: bool           # the signed-in caller's own row


class SolvedPuzzlesRequest(BaseModel):
    puzzles: list[str] = Field(max_length=5000)  # IDs of puzzles solved with no wrong moves or hints


class SolvedPuzzlesResponse(BaseModel):
    added: int  # how many weren't already recorded
