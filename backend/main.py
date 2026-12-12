
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .library import LibraryUnavailable, read_library, read_tracks
from .overlaps import read_playlist_overlap, read_ranked_overlaps
from .playlists import read_playlist_tracks, read_playlists

app = FastAPI(title="Rekordbox Assistant")


class OverlapFilter(BaseModel):
    excluded_ids: set[Annotated[str, Field(min_length=1, max_length=255)]] = Field(default_factory=set)


@app.exception_handler(LibraryUnavailable)
async def library_unavailable(request, exc):
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.get("/")
def health_check():
    return {"status": "Backend is running"}


@app.get("/library")
def get_library():
    return read_library()


@app.get("/library/tracks")
def get_tracks(
    q: Annotated[str, Query(max_length=200)] = "",
    offset: Annotated[int, Query(ge=0, le=2**31 - 1)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
):
    return read_tracks(search=q.strip(), offset=offset, limit=limit)


@app.get("/library/playlists")
def get_playlists():
    return {"playlists": read_playlists()}


@app.get("/library/playlists/{playlist_id}/tracks")
def get_playlist_tracks(
    playlist_id: str,
    offset: Annotated[int, Query(ge=0, le=2**31 - 1)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
):
    kind, page = read_playlist_tracks(playlist_id, offset, limit)
    if kind is None:
        raise HTTPException(status_code=404, detail="Playlist not found.")
    if kind != "playlist":
        raise HTTPException(status_code=422, detail="Track browsing is available for regular playlists.")
    return page


@app.get("/library/playlist-overlap")
def compare_playlists(
    left_id: Annotated[str, Query(min_length=1, max_length=255)],
    right_id: Annotated[str, Query(min_length=1, max_length=255)],
    offset: Annotated[int, Query(ge=0, le=2**31 - 1)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
):
    if left_id == right_id:
        raise HTTPException(status_code=422, detail="Choose two different playlists.")
    result = read_playlist_overlap(left_id, right_id, offset, limit)
    if result is None:
        raise HTTPException(status_code=422, detail="Choose two existing playlists with supported membership rules.")
    return result


@app.get("/library/playlist-overlaps")
def rank_playlists(
    sort: Literal["shared", "mutual", "containment"] = "shared",
    exact_only: bool = False,
    offset: Annotated[int, Query(ge=0, le=2**31 - 1)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
):
    return read_ranked_overlaps(sort, exact_only, offset, limit)


@app.post("/library/playlist-overlaps")
def rank_filtered_playlists(
    filters: OverlapFilter,
    sort: Literal["shared", "mutual", "containment"] = "shared",
    exact_only: bool = False,
    offset: Annotated[int, Query(ge=0, le=2**31 - 1)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
):
    return read_ranked_overlaps(sort, exact_only, offset, limit, excluded_ids=filters.excluded_ids)
