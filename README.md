# RekordBoxAssistant

A local-first assistant for managing a Rekordbox library on Windows.

## Start the backend

From the repository root in **Command Prompt (CMD)**, run this using the existing backend virtual environment.

```cmd
backend\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

`backend.main:app` points Uvicorn to `backend/main.py` from the repository root. The server listens on loopback for local access.

- [Health check](http://127.0.0.1:8000/) confirms FastAPI is running independently of Rekordbox.
- [Library preview](http://127.0.0.1:8000/library) returns the track count and up to 10 track IDs, titles, and artists. Keep Rekordbox closed while reading the library.

## Start the track browser

With the backend running, open a second **Command Prompt (CMD)** window at the repository root.

```cmd
cd frontend
npm run dev
```

Open the local URL printed by Vite, usually [http://localhost:5173/](http://localhost:5173/). Search by track title or artist and use the page controls to browse the results. Vite forwards the browser's `/api` requests to the loopback backend. The backend queries only the requested page of tracks and reports the total number of matches.

Choose **Playlists** to open folders and browse regular playlists in their saved track order. Smart playlists appear by name. Their rules and tracks are available in Rekordbox itself.

Choose **Compare** and select two regular playlists to see their shared tracks and how many tracks are unique to each. Matching uses Rekordbox track IDs and counts each existing collection track once per playlist. Repeated entries count once, and entries whose track no longer exists in the collection are skipped.

Choose **Overlaps** to scan all regular playlists and smart playlists whose rules use **My Tag contains**. The scan ranks pairs with shared tracks by count, by the smaller of the two overlap percentages, or by the larger percentage to find playlists contained in others. Each percentage divides the shared count by that playlist's own total. Use **Identical track sets only** to find duplicate candidates and **Review** to inspect a pair's shared tracks. The scan reports how many smart playlists it skipped because their rules are unsupported.

Use the **Playlist filter** in **Overlaps** to choose which playlists to compare. Expand a folder to choose individual playlists, or uncheck the folder to exclude all its playlists and subfolders. Both playlists in a ranked pair must be selected. Your browser remembers the exclusions locally.

## Read-only library access

The backend uses pyrekordbox to locate the Rekordbox 6 or 7 database and uses its table definitions to query the library through SQLCipher. SQLite opens the file in read-only, immutable mode to prevent writes and avoid creating journal sidecars. The library endpoint returns HTTP `503` if Rekordbox is open, the database is unavailable, or a nonempty write-ahead log or rollback journal is present. If a journal remains after a crash, open and close Rekordbox normally so it can recover the database.

If autodetection fails, set the database path in the same **Command Prompt (CMD)** window before starting Uvicorn.

```cmd
set "REKORDBOX_DB_PATH=C:\path\to\your\master.db"
```

Keep private files outside the repository or in the ignored `.local-data` directory. The library preview reads track metadata from the database and does not open music or analysis files.
