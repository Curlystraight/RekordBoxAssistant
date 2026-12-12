import { useEffect, useRef, useState } from 'react'

function buildTree(playlists) {
  const folderIds = new Set(playlists.filter((item) => item.kind === 'folder').map((item) => item.id))
  const childrenByParent = new Map()
  for (const item of playlists) {
    const parent = folderIds.has(item.parent_id) ? item.parent_id : null
    if (!childrenByParent.has(parent)) childrenByParent.set(parent, [])
    childrenByParent.get(parent).push(item)
  }

  const visited = new Set()
  function nodeFor(item) {
    visited.add(item.id)
    const children = []
    for (const child of childrenByParent.get(item.id) ?? []) {
      if (!visited.has(child.id)) children.push(nodeFor(child))
    }
    const playlistIds = item.kind === 'folder' ? children.flatMap((child) => child.playlistIds) : [item.id]
    return { ...item, children, playlistIds }
  }

  const roots = (childrenByParent.get(null) ?? []).map(nodeFor)
  for (const item of playlists) {
    if (!visited.has(item.id)) roots.push(nodeFor(item))
  }
  return roots
}

function FilterNode({ node, excluded, setIncluded }) {
  const [expanded, setExpanded] = useState(false)
  const checkbox = useRef(null)
  const name = node.name || 'Untitled'
  const folder = node.kind === 'folder'
  const included = node.playlistIds.filter((id) => !excluded.has(id)).length
  const checked = included > 0 && included === node.playlistIds.length
  const mixed = included > 0 && !checked

  useEffect(() => {
    checkbox.current.indeterminate = mixed
  }, [mixed])

  return (
    <li>
      <div className="filter-node">
        {folder && node.children.length > 0 && (
          <button
            className="folder-toggle"
            type="button"
            aria-expanded={expanded}
            aria-label={(expanded ? 'Collapse ' : 'Expand ') + name}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? '▾' : '▸'}
          </button>
        )}
        <label>
          <input
            ref={checkbox}
            type="checkbox"
            checked={checked}
            disabled={node.playlistIds.length === 0}
            onChange={(event) => setIncluded(node.playlistIds, event.target.checked)}
          />
          <span className={folder ? 'folder-name' : undefined}>{name}</span>
        </label>
      </div>
      {expanded && (
        <ul className="filter-branch">
          {node.children.map((child) => <FilterNode key={child.id} node={child} excluded={excluded} setIncluded={setIncluded} />)}
        </ul>
      )}
    </li>
  )
}

export default function PlaylistFilter({ playlists, excluded, setIncluded }) {
  const ids = playlists.filter((item) => item.kind !== 'folder').map((item) => item.id)
  const includedCount = ids.filter((id) => !excluded.has(id)).length
  const tree = buildTree(playlists)

  return (
    <aside className="results overlap-filter" aria-labelledby="playlist-filter-title">
      <div className="filter-heading">
        <h2 id="playlist-filter-title">Playlist filter</h2>
        <p role="status">{includedCount} of {ids.length} selected</p>
        <div className="filter-actions">
          <button type="button" disabled={includedCount === ids.length} onClick={() => setIncluded(ids, true)}>Select all</button>
          <button type="button" disabled={includedCount === 0} onClick={() => setIncluded(ids, false)}>Deselect all</button>
        </div>
      </div>
      <ul className="filter-tree">
        {tree.map((node) => <FilterNode key={node.id} node={node} excluded={excluded} setIncluded={setIncluded} />)}
      </ul>
    </aside>
  )
}
