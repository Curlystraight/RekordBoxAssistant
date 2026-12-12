from pyrekordbox.db6.database import SPECIAL_PLAYLIST_IDS
from pyrekordbox.db6.tables import DjmdArtist, DjmdContent, DjmdPlaylist, DjmdSongPlaylist, PlaylistType
from sqlalchemy import func, select

from .library import library_connection, track_page


PLAYLIST_KINDS = {
    PlaylistType.PLAYLIST: "playlist",
    PlaylistType.FOLDER: "folder",
    PlaylistType.SMART_PLAYLIST: "smart",
}


def read_playlists():
    statement = (
        select(
            DjmdPlaylist.ID.label("id"),
            DjmdPlaylist.Name.label("name"),
            DjmdPlaylist.ParentID.label("parent_id"),
            DjmdPlaylist.Attribute.label("attribute"),
        )
        .where(DjmdPlaylist.Attribute.in_(PLAYLIST_KINDS), DjmdPlaylist.ID.not_in(SPECIAL_PLAYLIST_IDS))
        .order_by(DjmdPlaylist.Seq, DjmdPlaylist.ID)
    )
    with library_connection() as connection:
        return [
            {"id": row.id, "name": row.name, "parent_id": row.parent_id, "kind": PLAYLIST_KINDS[row.attribute]}
            for row in connection.execute(statement)
        ]


def read_playlist_tracks(playlist_id, offset, limit):
    with library_connection() as connection:
        kind = connection.scalar(
            select(DjmdPlaylist.Attribute).where(
                DjmdPlaylist.ID == playlist_id,
                DjmdPlaylist.Attribute.in_(PLAYLIST_KINDS),
                DjmdPlaylist.ID.not_in(SPECIAL_PLAYLIST_IDS),
            )
        )
        if kind != PlaylistType.PLAYLIST:
            return PLAYLIST_KINDS.get(kind), None

        membership = DjmdSongPlaylist.PlaylistID == playlist_id
        count = select(func.count()).select_from(DjmdSongPlaylist).where(membership)
        rows = (
            select(
                DjmdSongPlaylist.ID.label("entry_id"),
                DjmdSongPlaylist.ContentID.label("id"),
                DjmdContent.Title.label("title"),
                DjmdArtist.Name.label("artist"),
                DjmdContent.ID.is_not(None).label("available"),
            )
            .select_from(DjmdSongPlaylist)
            .outerjoin(DjmdSongPlaylist.Content)
            .outerjoin(DjmdContent.Artist)
            .where(membership)
            .order_by(DjmdSongPlaylist.TrackNo, DjmdSongPlaylist.ID)
        )
        return PLAYLIST_KINDS[kind], track_page(connection, count, rows, offset, limit)
