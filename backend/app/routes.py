"""HTTP endpoints. Each one hands its work to the coach, chatbot or bots module."""

from fastapi import APIRouter, Depends, HTTPException, Query, Response, WebSocket

from app import bots, chatbot, coach, history, leaderboard, progress, puzzles, rooms
from app.auth import current_user, optional_user
from app.schemas import (
    Bot,
    BotMoveRequest,
    BotMoveResponse,
    ChatRequest,
    ChatResponse,
    CreateRoomRequest,
    CreateRoomResponse,
    HintRequest,
    HintResponse,
    LeaderboardEntry,
    MeResponse,
    OnlineLeaderboardEntry,
    PieceHintRequest,
    PieceHintResponse,
    ProfileRequest,
    ProfileResponse,
    Progress,
    PuzzleLeaderboardEntry,
    ReviewRequest,
    ReviewResponse,
    SavedGame,
    SaveGameRequest,
    SolvedPuzzlesRequest,
    SolvedPuzzlesResponse,
)

router = APIRouter()


@router.get("/me", response_model=MeResponse)
def me(user_id: str = Depends(current_user)):
    """The signed-in player. Useful for checking that sign-in works end to end."""
    return {"user_id": user_id, "games_saved": history.count_games(user_id),
            "record": history.record(user_id)}


@router.put("/profile", response_model=ProfileResponse)
def save_profile(request: ProfileRequest, user_id: str = Depends(current_user)):
    """Set the name the player shows on the leaderboard."""
    try:
        return {"name": leaderboard.set_name(user_id, request.name)}
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))


@router.get("/leaderboard", response_model=list[LeaderboardEntry])
def get_leaderboard(limit: int = Query(20, ge=1, le=100), user_id: str | None = Depends(optional_user)):
    """The top players by points from their games against the bots. Anyone can look."""
    try:
        return leaderboard.top(limit, viewer=user_id)
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))


@router.get("/leaderboard/online", response_model=list[OnlineLeaderboardEntry])
def get_online_leaderboard(limit: int = Query(20, ge=1, le=100), user_id: str | None = Depends(optional_user)):
    """The top players by Elo rating from rated online games against each other. Anyone can look."""
    try:
        return leaderboard.top_online(limit, viewer=user_id)
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))


@router.get("/leaderboard/puzzles", response_model=list[PuzzleLeaderboardEntry])
def get_puzzle_leaderboard(limit: int = Query(20, ge=1, le=100), user_id: str | None = Depends(optional_user)):
    """The top players by points from solving puzzles. Anyone can look."""
    try:
        return leaderboard.top_puzzles(limit, viewer=user_id)
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))


@router.post("/puzzles/solved", response_model=SolvedPuzzlesResponse)
def save_solved_puzzles(request: SolvedPuzzlesRequest, user_id: str = Depends(current_user)):
    """Record puzzles the player solved, for the leaderboard. Sending one again changes nothing."""
    try:
        return {"added": puzzles.save_solved(user_id, request.puzzles)}
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))


@router.get("/progress", response_model=Progress | None)
def get_progress(user_id: str = Depends(current_user)):
    """The game the player left unfinished, or null if there isn't one."""
    try:
        return progress.get(user_id)
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))


@router.put("/progress", response_model=Progress)
def save_progress(request: Progress, user_id: str = Depends(current_user)):
    """Remember the game the player is in the middle of, replacing the last one."""
    try:
        return progress.save(user_id, request.bot, request.color, request.moves)
    except history.GameError as error:
        raise HTTPException(400, str(error))
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))


@router.delete("/progress", status_code=204)
def clear_progress(user_id: str = Depends(current_user)):
    """Forget the player's unfinished game."""
    try:
        progress.clear(user_id)
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))
    return Response(status_code=204)


@router.post("/games", response_model=SavedGame)
def save_game(request: SaveGameRequest, user_id: str = Depends(current_user)):
    """Save a finished game against a bot to the player's match history (and clear /progress)."""
    try:
        return history.save_bot_game(user_id, request.bot, request.color, request.moves)
    except history.GameError as error:
        raise HTTPException(400, str(error))
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))


@router.get("/games", response_model=list[SavedGame])
def list_games(limit: int = Query(20, ge=1, le=100), user_id: str = Depends(current_user)):
    """The player's most recent saved games, newest first."""
    try:
        return history.list_games(user_id, limit)
    except history.NotConfigured as error:
        raise HTTPException(503, str(error))


@router.post("/review", response_model=ReviewResponse)
def review(request: ReviewRequest):
    """Grade the move the player just made."""
    return coach.review_move(request.fen, request.move)


@router.post("/piece-hint", response_model=PieceHintResponse)
def piece_hint(request: PieceHintRequest):
    """Say whether the selected piece is the right one to move."""
    return coach.piece_hint(request.fen, request.square)


@router.post("/hint", response_model=HintResponse)
def hint(request: HintRequest):
    """Best move in the position and why."""
    return coach.best_move_hint(request.fen)


@router.post("/chat", response_model=ChatResponse)
def chat(request: ChatRequest):
    """Answer a free-form question about the game."""
    return {"reply": chatbot.reply(request.fen, request.history, request.message)}


@router.get("/bots", response_model=list[Bot])
def list_bots():
    """The opponents the player can choose from, weakest first."""
    return bots.list_bots()


@router.post("/bot-move", response_model=BotMoveResponse)
def bot_move(request: BotMoveRequest):
    """The chosen bot's reply in the position."""
    return {"move": bots.choose_move(request.fen, request.bot)}


@router.post("/rooms", response_model=CreateRoomResponse)
def create_room(request: CreateRoomRequest):
    """Start an online game against a friend; share the code to invite them."""
    return {"code": rooms.create_room(request.color)}


@router.websocket("/rooms/{code}/ws")
async def room_socket(websocket: WebSocket, code: str, name: str = "", player_id: str = ""):
    """Live connection to an online game: moves, chat and presence."""
    await rooms.handle_socket(websocket, code, name, player_id)
