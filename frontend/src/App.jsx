import { Fragment, useEffect, useState } from 'react'
import './App.css'
import PlaylistFilter from './PlaylistFilter.jsx'

const pageSize = 25
const numbers = new Intl.NumberFormat()
const percentages = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 })
const kindLabels = { folder: 'Folder', playlist: 'Playlist', smart: 'Smart playlist' }
const overlapFilterKey = 'rekordbox-assistant.overlap-excluded-playlists'

function savedExclusions() {
  try {
    const ids = JSON.parse(localStorage.getItem(overlapFilterKey))
    if (Array.isArray(ids)) {
      return new Set(ids.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 255))
    }
  } catch {
    return new Set()
  }
  return new Set()
}

async function getLibraryData(url, signal, body) {
  const request = body
    ? { signal, method: 'POST', headers: { 'Content-Type': 'application/json' }, body }
    : { signal }
  const response = await fetch(url, request)
  if (response.ok) return response.json()

  const problem = await response.json().catch(() => null)
  if (typeof problem?.detail === 'string') throw new Error(problem.detail)
  throw new Error('Could not reach the library. Check that the local backend is running, then retry.')
}

function useLibraryData(url, body) {
  const [attempt, setAttempt] = useState(0)
  const [completed, setCompleted] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    getLibraryData(url, controller.signal, body).then(
      (data) => {
        if (!controller.signal.aborted) setCompleted({ url, body, attempt, data })
      },
      (error) => {
        if (!controller.signal.aborted) setCompleted({ url, body, attempt, error: error.message })
      },
    )
    return () => controller.abort()
  }, [url, body, attempt])

  return {
    current: completed?.url === url && completed.body === body && completed.attempt === attempt ? completed : null,
    retry: () => setAttempt((previous) => previous + 1),
  }
}

function ErrorMessage({ error, retry }) {
  return (
    <div className="message">
      <p role="alert">{error}</p>
      <button type="button" onClick={retry}>Retry</button>
    </div>
  )
}

function Pagination({ label, offset, size, total, setOffset }) {
  return (
    <nav className="pagination" aria-label={label}>
      <span>{numbers.format(offset + 1)}–{numbers.format(offset + size)} of {numbers.format(total)}</span>
      <div className="page-controls">
        <button type="button" disabled={offset === 0} onClick={() => setOffset(offset - pageSize)}>Previous</button>
        <button type="button" disabled={offset + pageSize >= total} onClick={() => setOffset(offset + pageSize)}>Next</button>
      </div>
    </nav>
  )
}

function TrackResults({ url, offset, setOffset, query, showPosition = false, comparison }) {
  const { current, retry } = useLibraryData(url)
  const data = current?.data

  return (
    <section className="results" aria-label="Track results" aria-busy={!current}>
      {!current && <p className="message" role="status">Loading tracks…</p>}
      {current?.error && <ErrorMessage error={current.error} retry={retry} />}
      {data && (
        <>
          {comparison ? (
            <dl className="comparison-summary" role="status">
              <div><dt>Shared tracks</dt><dd>{numbers.format(data.total_tracks)}</dd></div>
              <div><dt>Only in {comparison.left.label}</dt><dd>{numbers.format(data.left_only)}</dd></div>
              <div><dt>Only in {comparison.right.label}</dt><dd>{numbers.format(data.right_only)}</dd></div>
            </dl>
          ) : (
            <div className="results-summary" role="status">
              <strong>{numbers.format(data.total_tracks)} {data.total_tracks === 1 ? 'track' : 'tracks'}</strong>
              {query && <span>Matching “{query}”</span>}
            </div>
          )}
          {data.tracks.length > 0 ? (
            <table aria-label={comparison ? 'Shared tracks' : 'Tracks'} className="track-table">
              <thead>
                <tr>
                  {showPosition && <th scope="col" className="track-number">#</th>}
                  <th scope="col" className="track-title">Title</th>
                  <th scope="col">Artist</th>
                </tr>
              </thead>
              <tbody>
                {data.tracks.map((track, index) => (
                  <tr key={track.entry_id ?? track.id}>
                    {showPosition && <td className="track-number">{offset + index + 1}</td>}
                    <td>{track.available === false ? 'Unavailable track' : track.title || 'Untitled'}</td>
                    <td className="track-artist">{track.artist || 'Unknown artist'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="message">{offset ? 'This page is empty.' : comparison ? 'These playlists share no tracks.' : 'No tracks found.'}</p>
          )}
          {data.tracks.length > 0 && (
                <Pagination label="Track pages" offset={offset} size={data.tracks.length} total={data.total_tracks} setOffset={setOffset} />
          )}
          {offset > 0 && data.tracks.length === 0 && (
            <div className="pagination">
              <button type="button" onClick={() => setOffset(0)}>First page</button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function TrackBrowser() {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const params = new URLSearchParams({ q: query, offset, limit: pageSize })

  return (
    <>
      <h1>Track library</h1>
      <form className="search" role="search" onSubmit={(event) => {
        event.preventDefault()
        setQuery(search.trim())
        setOffset(0)
      }}>
        <label htmlFor="track-search">Search by title or artist</label>
        <div className="search-controls">
          <input
            id="track-search"
            type="search"
            value={search}
            maxLength={200}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button type="submit" className="primary">Search</button>
          {query && (
            <button type="button" onClick={() => {
              setSearch('')
              setQuery('')
              setOffset(0)
            }}>Clear</button>
          )}
        </div>
      </form>
      <TrackResults url={`/api/library/tracks?${params}`} offset={offset} setOffset={setOffset} query={query} />
    </>
  )
}

function playlistName(playlist) {
  return playlist.name || 'Untitled'
}

function playlistOptions(playlists, includeSmart = false) {
  const folders = new Map(playlists.filter((item) => item.kind === 'folder').map((item) => [item.id, item]))
  const options = playlists.filter((item) => item.kind === 'playlist' || (includeSmart && item.kind === 'smart')).map((playlist) => {
    const path = [playlistName(playlist)]
    const visited = new Set()
    let folder = folders.get(playlist.parent_id)
    while (folder && !visited.has(folder.id)) {
      visited.add(folder.id)
      path.unshift(playlistName(folder))
      folder = folders.get(folder.parent_id)
    }
    return { id: playlist.id, label: path.join(' / ') }
  })
  const labelCounts = new Map()
  for (const { label } of options) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1)
  return options.map((option) => labelCounts.get(option.label) > 1
    ? { ...option, label: `${option.label} (${option.id})` }
    : option).sort((left, right) => left.label.localeCompare(right.label))
}

function ComparisonResults({ comparison, offset, setOffset }) {
  const params = new URLSearchParams({
    left_id: comparison.left.id,
    right_id: comparison.right.id,
    offset,
    limit: pageSize,
  })
  return (
    <TrackResults
      url={`/api/library/playlist-overlap?${params}`}
      offset={offset}
      setOffset={setOffset}
      comparison={comparison}
    />
  )
}

function PairReview({ left, right }) {
  const [offset, setOffset] = useState(0)
  return <ComparisonResults comparison={{ left, right }} offset={offset} setOffset={setOffset} />
}

function OverlapScan() {
  const [sort, setSort] = useState('shared')
  const [exactOnly, setExactOnly] = useState(false)
  const [offset, setOffset] = useState(0)
  const [openPair, setOpenPair] = useState(null)
  const [excluded, setExcluded] = useState(savedExclusions)
  const params = new URLSearchParams({ sort, exact_only: exactOnly, offset, limit: pageSize })
  const filterBody = excluded.size ? JSON.stringify({ excluded_ids: [...excluded] }) : undefined
  const scan = useLibraryData(`/api/library/playlist-overlaps?${params}`, filterBody)
  const library = useLibraryData('/api/library/playlists')
  const data = scan.current?.data
  const names = new Map(playlistOptions(library.current?.data?.playlists ?? [], true).map((item) => [item.id, item]))
  const playlist = (id) => names.get(id) ?? { id, label: id }

  useEffect(() => {
    try {
      localStorage.setItem(overlapFilterKey, JSON.stringify([...excluded]))
    } catch {
      // Filtering works for this session when browser storage is unavailable.
    }
  }, [excluded])

  function goToPage(page) {
    setOffset(page)
    setOpenPair(null)
  }

  function setIncluded(ids, include) {
    setExcluded((previous) => {
      const next = new Set(previous)
      for (const id of ids) {
        if (include) next.delete(id)
        else next.add(id)
      }
      return next
    })
    goToPage(0)
  }

  return (
    <>
      <h1>Playlist overlaps</h1>
      <div className="overlap-layout">
        {library.current?.data && (
          <PlaylistFilter playlists={library.current.data.playlists} excluded={excluded} setIncluded={setIncluded} />
        )}
        <div className="overlap-ranking">
          <div className="overlap-controls">
            <label>
              Sort by
              <select value={sort} onChange={(event) => {
                setSort(event.target.value)
                goToPage(0)
              }}>
                <option value="shared">Most shared tracks</option>
                <option value="mutual">Highest overlap in both playlists</option>
                <option value="containment">Highest overlap in either playlist</option>
              </select>
            </label>
            <label className="check-option">
              <input type="checkbox" checked={exactOnly} onChange={(event) => {
                setExactOnly(event.target.checked)
                goToPage(0)
              }} />
              Identical track sets only
            </label>
          </div>
          <section className="results" aria-label="Ranked playlist pairs" aria-busy={!scan.current || !library.current}>
            {(!scan.current || !library.current) && <p className="message" role="status">Scanning playlists…</p>}
            {scan.current?.error && <ErrorMessage error={scan.current.error} retry={scan.retry} />}
            {library.current?.error && !scan.current?.error && <ErrorMessage error={library.current.error} retry={library.retry} />}
            {data && library.current?.data && (
              <>
                <div className="results-summary" role="status">
                  <strong>{numbers.format(data.total_pairs)} {exactOnly ? 'duplicate candidates' : 'overlapping pairs'}</strong>
                  <span>{numbers.format(data.playlist_count)} playlists scanned</span>
                  {data.unsupported_smart_count > 0 && (
                    <span>{data.unsupported_smart_count} smart playlists skipped due to unsupported rules</span>
                  )}
                </div>
                {data.pairs.length === 0 ? (
                  <p className="message">
                    {data.playlist_count < 2 ? 'Select at least two supported playlists to compare.'
                      : exactOnly ? 'No identical track sets found.' : 'No overlapping playlist pairs found.'}
                  </p>
                ) : (
                  <>
                    <div className="overlap-table-scroll" tabIndex={0} role="region" aria-label="Overlap table">
                      <table className="overlap-table" aria-label="Playlist overlap rankings">
                        <thead>
                          <tr>
                            <th scope="col">First playlist</th>
                            <th scope="col">Second playlist</th>
                            <th scope="col">Shared tracks</th>
                            <th scope="col">Review</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.pairs.map((pair) => {
                            const left = playlist(pair.left_id)
                            const right = playlist(pair.right_id)
                            const key = JSON.stringify([left.id, right.id])
                            const expanded = openPair === key
                            return (
                              <Fragment key={key}>
                                <tr>
                                  <td>{left.label}<small>{percentages.format(pair.left_fraction)} of {numbers.format(pair.left_total)} tracks</small></td>
                                  <td>{right.label}<small>{percentages.format(pair.right_fraction)} of {numbers.format(pair.right_total)} tracks</small></td>
                                  <td>{numbers.format(pair.shared)}{pair.exact && <small>Identical set</small>}</td>
                                  <td>
                                    <button type="button" aria-expanded={expanded} onClick={() => setOpenPair(expanded ? null : key)}>
                                      {expanded ? 'Close' : 'Review'}
                                    </button>
                                  </td>
                                </tr>
                                {expanded && (
                                  <tr><td colSpan={4}><PairReview left={left} right={right} /></td></tr>
                                )}
                              </Fragment>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                    <Pagination label="Overlap pages" offset={offset} size={data.pairs.length} total={data.total_pairs} setOffset={goToPage} />
                  </>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </>
  )
}

function ComparePlaylists() {
  const { current, retry } = useLibraryData('/api/library/playlists')
  const [leftId, setLeftId] = useState('')
  const [rightId, setRightId] = useState('')
  const [comparison, setComparison] = useState(null)
  const [offset, setOffset] = useState(0)
  const options = playlistOptions(current?.data?.playlists ?? [])
  const left = options.find((item) => item.id === leftId)
  const right = options.find((item) => item.id === rightId)

  return (
    <>
      <h1>Compare playlists</h1>
      {!current && <p role="status">Loading playlists…</p>}
      {current?.error && <ErrorMessage error={current.error} retry={retry} />}
      {current?.data && options.length < 2 && <p>You need two regular playlists to compare.</p>}
      {options.length >= 2 && (
        <>
          <p className="comparison-note">Each Rekordbox track counts once per playlist. Different edits with their own track IDs stay separate.</p>
          <form className="comparison-form" onSubmit={(event) => {
            event.preventDefault()
            if (left && right && left.id !== right.id) {
              setComparison({ left, right })
              setOffset(0)
            }
          }}>
            <label>
              First playlist
              <select value={leftId} onChange={(event) => setLeftId(event.target.value)} required>
                <option value="">Choose a playlist</option>
                {options.map((item) => (
                  <option key={item.id} value={item.id} disabled={item.id === rightId}>{item.label}</option>
                ))}
              </select>
            </label>
            <label>
              Second playlist
              <select value={rightId} onChange={(event) => setRightId(event.target.value)} required>
                <option value="">Choose a playlist</option>
                {options.map((item) => (
                  <option key={item.id} value={item.id} disabled={item.id === leftId}>{item.label}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="primary" disabled={!left || !right}>Compare</button>
          </form>
        </>
      )}
      {comparison && (
        <ComparisonResults comparison={comparison} offset={offset} setOffset={setOffset} />
      )}
    </>
  )
}

function PlaylistBrowser() {
  const { current, retry } = useLibraryData('/api/library/playlists')
  const [folders, setFolders] = useState([])
  const [selected, setSelected] = useState(null)
  const [offset, setOffset] = useState(0)
  const folder = folders.at(-1)
  const playlists = current?.data?.playlists ?? []
  const folderIds = new Set(playlists.filter((item) => item.kind === 'folder').map((item) => item.id))
  const entries = playlists.filter((item) => folder
    ? item.parent_id === folder.id && !folders.some((ancestor) => ancestor.id === item.id)
    : !folderIds.has(item.parent_id))
  const params = new URLSearchParams({ offset, limit: pageSize })

  function selectEntry(item) {
    if (item.kind === 'folder') {
      setFolders([...folders, item])
      setSelected(null)
    } else {
      setSelected(item)
      setOffset(0)
    }
  }

  return (
    <>
      <h1>Playlists</h1>
      <div className="playlist-layout">
        <section className="results" aria-label="Playlist browser" aria-busy={!current}>
          {!current && <p className="message" role="status">Loading playlists…</p>}
          {current?.error && <ErrorMessage error={current.error} retry={retry} />}
          {current?.data && (
            <>
              {folder && (
                <div className="folder-heading">
                  <button type="button" onClick={() => {
                    setFolders(folders.slice(0, -1))
                    setSelected(null)
                  }}>Up one level</button>
                  <h2>{playlistName(folder)}</h2>
                </div>
              )}
              {entries.length === 0 ? (
                <p className="message">{folder ? 'This folder is empty.' : 'No playlists found.'}</p>
              ) : (
                <ul className="playlist-list">
                  {entries.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-pressed={item.kind === 'folder' ? undefined : selected?.id === item.id}
                        onClick={() => selectEntry(item)}
                      >
                        <span>{playlistName(item)}</span>
                        <small>{kindLabels[item.kind]}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
        {current?.data && (
          <section className="playlist-detail" aria-label="Playlist details">
            {!selected && entries.length > 0 && <p className="message">Choose a playlist to see its tracks.</p>}
            {selected && <h2>{playlistName(selected)}</h2>}
            {selected?.kind === 'smart' && <p className="message">Smart playlist rules are currently evaluated in Rekordbox.</p>}
            {selected?.kind === 'playlist' && (
              <TrackResults
                key={selected.id}
                url={`/api/library/playlists/${encodeURIComponent(selected.id)}/tracks?${params}`}
                offset={offset}
                setOffset={setOffset}
                showPosition
              />
            )}
          </section>
        )}
      </div>
    </>
  )
}

function App() {
  const [view, setView] = useState('tracks')
  return (
    <div className="workspace">
      <header className="app-header">
        <span className="brand">Rekordbox Assistant</span>
        <span className="access-label">Read-only</span>
      </header>
      <nav className="library-nav" aria-label="Library views">
        <button type="button" aria-pressed={view === 'tracks'} onClick={() => setView('tracks')}>Tracks</button>
        <button type="button" aria-pressed={view === 'playlists'} onClick={() => setView('playlists')}>Playlists</button>
        <button type="button" aria-pressed={view === 'compare'} onClick={() => setView('compare')}>Compare</button>
        <button type="button" aria-pressed={view === 'overlaps'} onClick={() => setView('overlaps')}>Overlaps</button>
      </nav>
      <main>
        {view === 'tracks' && <TrackBrowser />}
        {view === 'playlists' && <PlaylistBrowser />}
        {view === 'compare' && <ComparePlaylists />}
        {view === 'overlaps' && <OverlapScan />}
      </main>
    </div>
  )
}

export default App
