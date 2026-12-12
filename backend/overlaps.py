import json
from collections import Counter, defaultdict
from itertools import combinations
from xml.etree.ElementTree import ParseError

from pyrekordbox.db6.database import SPECIAL_PLAYLIST_IDS
from pyrekordbox.db6.smartlist import LogicalOperator, Operator, Property, SmartList, right_bitshift
from pyrekordbox.db6.tables import DjmdArtist, DjmdContent, DjmdPlaylist, DjmdSongMyTag, DjmdSongPlaylist, PlaylistType
from sqlalchemy import func, select

from .library import library_connection


def tag_rules(source):
    smart = SmartList()
    try:
        smart.parse(source)
        if not smart.conditions or smart.logical_operator not in (LogicalOperator.ALL, LogicalOperator.ANY):
            return None
        if any(
            rule.property != Property.MYTAG or rule.operator != Operator.CONTAINS
            for rule in smart.conditions
        ):
            return None
        tags = [int(rule.value_left) for rule in smart.conditions]
    except (ParseError, TypeError, ValueError, KeyError):
        return None
    return smart.logical_operator, [str(right_bitshift(tag) if tag < 0 else tag) for tag in tags]


def playlist_memberships(connection, ids=None, excluded_ids=()):
    playlists = select(DjmdPlaylist.ID, DjmdPlaylist.Attribute, DjmdPlaylist.SmartList).where(
        DjmdPlaylist.ID.not_in(SPECIAL_PLAYLIST_IDS),
        DjmdPlaylist.Attribute.in_((PlaylistType.PLAYLIST, PlaylistType.SMART_PLAYLIST)),
    )
    if ids is not None:
        playlists = playlists.where(DjmdPlaylist.ID.in_(ids))

    members = {}
    supported_rules = {}
    unsupported = 0
    for playlist_id, kind, source in connection.execute(playlists):
        if playlist_id in excluded_ids:
            continue
        if kind == PlaylistType.PLAYLIST:
            members[playlist_id] = set()
        else:
            rules = tag_rules(source)
            if rules is None:
                unsupported += 1
            else:
                supported_rules[playlist_id] = rules

    if members:
        entries = (
            select(DjmdSongPlaylist.PlaylistID, DjmdSongPlaylist.ContentID)
            .join(DjmdSongPlaylist.Content)
            .where(DjmdSongPlaylist.PlaylistID.in_(members))
        )
        for playlist_id, track_id in connection.execute(entries):
            members[playlist_id].add(track_id)

    if supported_rules:
        tag_ids = {tag for _, tags in supported_rules.values() for tag in tags}
        tracks_by_tag = {tag: set() for tag in tag_ids}
        tagged = (
            select(DjmdSongMyTag.MyTagID, DjmdSongMyTag.ContentID)
            .join(DjmdSongMyTag.Content)
            .where(DjmdSongMyTag.MyTagID.in_(tag_ids))
        )
        for tag, track_id in connection.execute(tagged):
            tracks_by_tag[tag].add(track_id)

        for playlist_id, (logic, tags) in supported_rules.items():
            groups = [tracks_by_tag[tag] for tag in tags]
            combine = set.intersection if logic == LogicalOperator.ALL else set.union
            members[playlist_id] = combine(*groups)

    return members, unsupported


def read_playlist_overlap(left_id, right_id, offset, limit):
    with library_connection() as connection:
        members, _ = playlist_memberships(connection, (left_id, right_id))
        if len(members) != 2:
            return None

        left = members[left_id]
        right = members[right_id]
        shared = left & right
        tracks = []
        if shared:
            # A single JSON parameter keeps large playlists below SQLite's bind limit.
            shared_ids = func.json_each(json.dumps(list(shared))).table_valued("value")
            rows = (
                select(DjmdContent.ID.label("id"), DjmdContent.Title.label("title"), DjmdArtist.Name.label("artist"))
                .join(shared_ids, shared_ids.c.value == DjmdContent.ID)
                .outerjoin(DjmdContent.Artist)
                .order_by(DjmdContent.Title.collate("NOCASE"), DjmdContent.ID)
                .offset(offset)
                .limit(limit)
            )
            tracks = [dict(row) for row in connection.execute(rows).mappings()]

        return {
            "total_tracks": len(shared),
            "left_only": len(left) - len(shared),
            "right_only": len(right) - len(shared),
            "tracks": tracks,
        }


def read_ranked_overlaps(sort, exact_only, offset, limit, excluded_ids=()):
    with library_connection() as connection:
        members, unsupported = playlist_memberships(connection, excluded_ids=excluded_ids)

    playlists_by_track = defaultdict(list)
    for playlist_id in sorted(members):
        for track_id in members[playlist_id]:
            playlists_by_track[track_id].append(playlist_id)
    shared_counts = Counter(pair for playlists in playlists_by_track.values() for pair in combinations(playlists, 2))

    rows = []
    for (left, right), shared in shared_counts.items():
        left_total, right_total = len(members[left]), len(members[right])
        exact = shared == left_total == right_total
        if not exact_only or exact:
            rows.append({
                "left_id": left,
                "right_id": right,
                "shared": shared,
                "left_total": left_total,
                "right_total": right_total,
                "left_fraction": shared / left_total,
                "right_fraction": shared / right_total,
                "exact": exact,
            })

    def sort_key(row):
        coverage = row["left_fraction"], row["right_fraction"]
        metrics = {"shared": row["shared"], "mutual": min(coverage), "containment": max(coverage)}
        return -metrics[sort], -row["shared"], -min(coverage), row["left_id"], row["right_id"]

    rows.sort(key=sort_key)
    return {
        "playlist_count": len(members),
        "unsupported_smart_count": unsupported,
        "total_pairs": len(rows),
        "pairs": rows[offset:offset + limit],
    }
