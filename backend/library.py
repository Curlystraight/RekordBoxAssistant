from contextlib import contextmanager
from os import getenv
from pathlib import Path

from pyrekordbox import get_config
from pyrekordbox.db6.database import BLOB
from pyrekordbox.db6.tables import DjmdArtist, DjmdContent
from pyrekordbox.utils import deobfuscate, get_rekordbox_pid
from sqlalchemy import URL, create_engine, func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.pool import NullPool
from sqlcipher3 import dbapi2


class LibraryUnavailable(Exception):
    pass


def library_path():
    path = getenv("REKORDBOX_DB_PATH")
    if not path:
        try:
            for version in ("rekordbox7", "rekordbox6"):
                path = get_config(version).get("db_path")
                if path:
                    break
        except (OSError, ValueError, KeyError, AssertionError):
            path = None

    if not path or not Path(path).is_file():
        raise LibraryUnavailable(
            "Rekordbox database not found. Set REKORDBOX_DB_PATH to its master.db file."
        )
    return Path(path).resolve()


def require_offline_library(path):
    # Immutable connections skip locking and recovery, so read only a settled library.
    if get_rekordbox_pid():
        raise LibraryUnavailable("Close Rekordbox before reading its library.")
    for suffix in ("-wal", "-journal"):
        try:
            journal_size = path.with_name(path.name + suffix).stat().st_size
        except FileNotFoundError:
            continue
        if journal_size:
            raise LibraryUnavailable(
                "Rekordbox has pending database journal data. Open and close Rekordbox "
                "normally, then retry."
            )


def read_only_engine(path):
    # Use the unlock mechanism from the pinned pyrekordbox version with SQLite URI flags.
    url = URL.create(
        "sqlite+pysqlcipher",
        password=deobfuscate(BLOB),
        database=path.as_uri(),
        query={"uri": "true", "mode": "ro", "immutable": "1"},
    )
    return create_engine(url, module=dbapi2, poolclass=NullPool, hide_parameters=True)


@contextmanager
def library_connection():
    try:
        path = library_path()
        require_offline_library(path)
        engine = read_only_engine(path)
        try:
            with engine.connect() as connection:
                connection.exec_driver_sql("PRAGMA query_only = ON")
                yield connection
        finally:
            engine.dispose()
        require_offline_library(path)
    except (OSError, SQLAlchemyError) as exc:
        raise LibraryUnavailable("Unable to read the Rekordbox database.") from exc


def read_library():
    tracks = read_tracks(limit=10)
    return {"total_tracks": tracks["total_tracks"], "sample_tracks": tracks["tracks"]}


def read_tracks(search="", offset=0, limit=25):
    rows = select(
        DjmdContent.ID.label("id"),
        DjmdContent.Title.label("title"),
        DjmdArtist.Name.label("artist"),
    ).outerjoin(DjmdContent.Artist)
    count = select(func.count()).select_from(DjmdContent)
    if search:
        matches = or_(
            DjmdContent.Title.icontains(search, autoescape=True),
            DjmdArtist.Name.icontains(search, autoescape=True),
        )
        rows = rows.where(matches)
        count = count.outerjoin(DjmdContent.Artist).where(matches)

    with library_connection() as connection:
        return track_page(connection, count, rows.order_by(DjmdContent.ID), offset, limit)


def track_page(connection, count, rows, offset, limit):
    total_tracks = connection.scalar(count)
    tracks = connection.execute(rows.offset(offset).limit(limit)).mappings()
    return {"total_tracks": total_tracks, "tracks": [dict(track) for track in tracks]}
