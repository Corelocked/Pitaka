import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react'
import './Table.css'
import Modal from './Modal'
import Toast from './Toast'

// columns: [{ key, header, width, className, render, sortable, editable, exportValue }]
// data: array of row objects
export default function DataTable({
  columns = [],
  data = [],
  rowKey = (r, i) => r.id || i,
  tableClassName = 'table',
  emptyState = null,
  selectable = false,
  onBulkDelete,
  onBulkExport,
  onUndoBulkDelete,
  onUpdateRow,
  pageSizeOptions = [10, 25, 50],
  defaultPageSize = 10,
  searchPlaceholder = 'Search records...'
}) {
  const tableRef = useRef(null)
  const wrapperRef = useRef(null)
  const [localCols, setLocalCols] = useState(columns)
  useEffect(() => setLocalCols(columns), [columns])
  const [isCompactMobile, setIsCompactMobile] = useState(() => (
    typeof window !== 'undefined' && window.innerWidth < 700
  ))
  const [expandedRows, setExpandedRows] = useState(() => new Set())
  const [searchTerm, setSearchTerm] = useState('')

  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(([entry]) => setIsCompactMobile(entry.contentRect.width < 700))
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!isCompactMobile) {
      setExpandedRows(new Set())
    }
  }, [isCompactMobile])

  // Selection
  const [selected, setSelected] = useState(new Set())
  const toggleSelect = useCallback((id) => {
    setSelected(s => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  const toggleExpandedRow = useCallback((id) => {
    setExpandedRows((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  const clearSelection = () => setSelected(new Set())
  const selectAllOnPage = (rows) => setSelected(new Set(rows.map(r => rowKey(r))))

  // Confirm modal & undo toast
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [pendingDeleteRows, setPendingDeleteRows] = useState([])
  const [toastOpen, setToastOpen] = useState(false)
  const [lastDeletedRows, setLastDeletedRows] = useState([])
  const [mutationError, setMutationError] = useState('')

  // Sorting
  const [sortBy, setSortBy] = useState(null)
  const [sortDir, setSortDir] = useState('asc')
  const toggleSort = (colKey) => {
    if (sortBy === colKey) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortBy(colKey); setSortDir('asc') }
  }

  const filteredData = useMemo(() => {
    const query = searchTerm.trim().toLowerCase()
    if (!query) return data

    return data.filter((row) => (
      Object.values(row || {}).some((value) => String(value ?? '').toLowerCase().includes(query))
    ))
  }, [data, searchTerm])

  const sortedData = useMemo(() => {
    if (!sortBy) return filteredData
    const col = localCols.find(c => c.key === sortBy)
    const getVal = (r) => (col && col.sortValue) ? col.sortValue(r) : (r[sortBy] ?? '')
    const dir = sortDir === 'asc' ? 1 : -1
    return [...filteredData].sort((a,b) => {
      const A = getVal(a)
      const B = getVal(b)
      if (A == null && B == null) return 0
      if (A == null) return -1 * dir
      if (B == null) return 1 * dir
      if (typeof A === 'number' && typeof B === 'number') return (A - B) * dir
      return String(A).localeCompare(String(B)) * dir
    })
  }, [filteredData, sortBy, sortDir, localCols])

  // Pagination
  const [pageSize, setPageSize] = useState(defaultPageSize)
  const [page, setPage] = useState(0)
  // Back to the first page only when the view changes (search, sort or page size);
  // data updates (edits, deletes, records added elsewhere) keep the current page.
  useEffect(() => { setPage(0) }, [searchTerm, sortBy, sortDir, pageSize])
  const pageCount = Math.max(1, Math.ceil(sortedData.length / pageSize))
  // Clamp when rows disappear so the current page never ends up past the last one.
  useEffect(() => {
    setPage((current) => Math.min(current, pageCount - 1))
  }, [pageCount])
  const pageData = useMemo(() => {
    const start = page * pageSize
    return sortedData.slice(start, start + pageSize)
  }, [sortedData, page, pageSize])

  // Column resizing
  const colRefs = useRef({})
  const resizing = useRef(null)
  useEffect(() => {
    const onMove = (e) => {
      if (!resizing.current) return
      const { key, startX, startW } = resizing.current
      const dx = e.clientX - startX
      const nextW = Math.max(40, startW + dx)
      const colEl = colRefs.current[key]
      if (colEl) colEl.style.width = nextW + 'px'
    }
    const onUp = () => { resizing.current = null }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
  }, [])

  const startResize = (key, e) => {
    const el = colRefs.current[key]
    const startW = el ? el.getBoundingClientRect().width : 120
    resizing.current = { key, startX: e.clientX, startW }
  }

  // Reordering
  const dragging = useRef(null)
  const onDragStart = (index) => (e) => { dragging.current = index; e.dataTransfer?.setData('text/plain', 'drag') }
  const onDragOver = () => (e) => { e.preventDefault() }
  const onDrop = (index) => (e) => {
    e.preventDefault()
    const from = dragging.current
    const to = index
    if (from == null) return
    const next = [...localCols]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    setLocalCols(next)
    dragging.current = null
  }

  // Inline editing
  const [editing, setEditing] = useState(null) // { key: colKey, id: rowId }
  const startEdit = (rid, colKey) => setEditing({ id: rid, key: colKey })
  const finishEdit = useCallback(async (rid, colKey, value) => {
    setEditing(null)
    if (onUpdateRow) {
      try { await onUpdateRow({ ...(data.find(r => rowKey(r) === rid)), [colKey]: value }) } catch (err) { console.error(err) }
    }
  }, [data, onUpdateRow, rowKey])

  // Row mismatch highlight (keep old safety check)
  useEffect(() => {
    const el = tableRef.current
    if (!el) return
    const thCount = localCols.length + (selectable ? 1 : 0)
    el.querySelectorAll('tbody tr').forEach((tr, idx) => {
      const tdCount = tr.querySelectorAll('td').length
      if (tdCount !== thCount) {
        tr.classList.add('row-mismatch')
        console.warn(`DataTable: row ${idx} has ${tdCount} cells but header has ${thCount}`)
      } else {
        tr.classList.remove('row-mismatch')
      }
    })
  }, [pageData, localCols, selectable])

  // CSV export helper (for selected rows)
  const downloadCSV = (title, rows) => {
    if (!rows || rows.length === 0) return
    const headers = localCols.map(c => c.header)
    const lines = [headers.join(',')]
    rows.forEach(r => {
      const cells = localCols.map(c => {
        const val = (c.exportValue ? c.exportValue(r) : (typeof c.render === 'function' ? c.render(r) : r[c.key])) ?? ''
        const text = String(val).replace(/\n/g, ' ').replace(/,/g, ' ')
        return `"${text.replace(/"/g, '""')}"`
      })
      lines.push(cells.join(','))
    })
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = (title || 'export') + '.csv'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const selectedRows = useMemo(() => {
    const ids = new Set(Array.from(selected))
    return data.filter(r => ids.has(rowKey(r)))
  }, [selected, data, rowKey])

  // default bulk export (if parent doesn't provide)
  const handleBulkExport = (rows) => {
    if (onBulkExport) return onBulkExport(rows)
    downloadCSV('selected', rows)
  }

  const handleBulkDelete = async (rows) => {
    if (!rows || rows.length === 0) return
    setPendingDeleteRows(rows)
    setConfirmOpen(true)
  }

  const confirmDelete = async () => {
    setConfirmOpen(false)
    setMutationError('')
    setToastOpen(false)
    if (onBulkDelete) {
      try {
        await onBulkDelete(pendingDeleteRows)
      } catch (err) {
        console.error('Bulk delete failed', err)
        setMutationError(err.message || 'Some records could not be deleted. Review your selection and try again.')
        return
      }
    } else {
      console.warn('No onBulkDelete handler provided for selected rows', pendingDeleteRows)
    }

    // Store last deleted for undo and show toast
    const justDeleted = pendingDeleteRows
    setLastDeletedRows(justDeleted)
    setPendingDeleteRows([])
    setSelected(new Set())
    setToastOpen(true)
  }

  const undoDelete = async () => {
    setToastOpen(false)
    if (typeof onUndoBulkDelete === 'function') {
      try {
        await onUndoBulkDelete(lastDeletedRows)
      } catch (err) {
        console.warn('Undo failed', err)
      }
    } else {
      console.warn('No undo handler available for bulk delete')
    }
    setLastDeletedRows([])
  }

  const handleRowKeyDown = (e, row, id = rowKey(row)) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter') {
      toggleSelect(id)
    } else if (e.key === 'e' || e.key === 'E') {
      // start editing first editable column
      const editableCol = localCols.find(c => c.editable)
      if (editableCol) startEdit(id, editableCol.key)
    } else if (e.key === 'Delete') {
      setPendingDeleteRows([row])
      setConfirmOpen(true)
    }
  }

  const dataColumns = useMemo(
    () => localCols.filter((col) => !String(col.className || '').includes('actions') && col.key !== 'actions'),
    [localCols]
  )
  const primarySummaryColumn = dataColumns[0] || localCols[0]
  const secondarySummaryColumn = dataColumns.find((col) => col.mobileSummary) || dataColumns[1] || null

  const getCellContent = useCallback((row, col, rowId) => {
    if (!col) return null
    const isEditing = editing && editing.id === rowId && editing.key === col.key

    if (isEditing) {
      return (
        <input
          autoFocus
          defaultValue={row[col.key]}
          onBlur={(e) => finishEdit(rowId, col.key, e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur() }}
        />
      )
    }

    return typeof col.render === 'function' ? col.render(row) : (row[col.key] ?? '')
  }, [editing, finishEdit])

  if (!data || data.length === 0) return (
    <div ref={wrapperRef} className={`table-wrapper${isCompactMobile ? ' table-wrapper--compact-mobile' : ''}`}>
      {emptyState || (
        <div className="empty-state">
          <div className="icon empty-icon" aria-hidden></div>
          <p>No entries</p>
        </div>
      )}
    </div>
  )

  return (
    <div ref={wrapperRef} className={`table-wrapper${isCompactMobile ? ' table-wrapper--compact-mobile' : ''}`}>
      {mutationError && <p className="form-error" role="alert">{mutationError}</p>}
      <div className="table-search-bar">
        <input
          type="search"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder={searchPlaceholder}
          aria-label="Search table"
        />
      </div>

      {selectable && selectedRows.length > 0 && (
        <div className="table-bulk-toolbar">
          <div>{selectedRows.length} selected</div>
          <div style={{display:'flex', gap:8}}>
            <button type="button" onClick={() => handleBulkExport(selectedRows)} className="btn">Export</button>
            <button type="button" onClick={() => handleBulkDelete(selectedRows)} className="btn danger">Delete</button>
            <button type="button" onClick={() => clearSelection()} className="btn">Clear</button>
          </div>
        </div>
      )}

      {isCompactMobile ? (
        <div className="table-mobile-list" role="list">
          {pageData.map((row, i) => {
            const id = rowKey(row, i)
            const isExpanded = expandedRows.has(id)
            const primaryContent = getCellContent(row, primarySummaryColumn, id)
            const secondaryContent = secondarySummaryColumn ? getCellContent(row, secondarySummaryColumn, id) : null

            return (
              <section key={id} className={`table-mobile-item${isExpanded ? ' is-expanded' : ''}`} role="listitem">
                <div className="table-mobile-summary">
                  {selectable && (
                    <label className="table-mobile-select">
                      <input
                        type="checkbox"
                        checked={selected.has(id)}
                        onChange={() => toggleSelect(id)}
                        aria-label={`Select row ${i + 1}`}
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    className="table-mobile-summary-button"
                    onClick={() => toggleExpandedRow(id)}
                    aria-expanded={isExpanded}
                  >
                    <div className="table-mobile-summary-copy">
                      <div className="table-mobile-summary-label">{primarySummaryColumn?.header || 'Entry'}</div>
                      <div className="table-mobile-summary-value">{primaryContent}</div>
                      {secondarySummaryColumn && secondaryContent != null && secondaryContent !== '' && (
                        <div className="table-mobile-summary-meta">
                          <span>{secondarySummaryColumn.header}</span>
                          <strong>{secondaryContent}</strong>
                        </div>
                      )}
                    </div>
                    <span className="table-mobile-summary-toggle">{isExpanded ? 'Hide' : 'Details'}</span>
                  </button>
                </div>

                {isExpanded && (
                  <div className="table-mobile-details">
                    {localCols.filter((col) => (
                      col.key !== primarySummaryColumn?.key && col.key !== secondarySummaryColumn?.key
                    )).map((col) => (
                      <div key={col.key} className={`table-mobile-field ${col.className || ''}`}>
                        <div className="table-mobile-field-label">{col.header}</div>
                        <div
                          className="table-mobile-field-value"
                          onDoubleClick={() => col.editable && startEdit(id, col.key)}
                        >
                          {getCellContent(row, col, id)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      ) : (
      <table ref={tableRef} className={tableClassName + ' data-table'} role="table" aria-rowcount={data.length}>
        <colgroup>
          {selectable && <col className="col-select" />}
          {localCols.map(col => (
            <col key={col.key} ref={el => { colRefs.current[col.key] = el }} className={`col-${col.key}`} style={col.width ? { width: col.width } : undefined} />
          ))}
        </colgroup>
        <thead role="rowgroup">
          <tr role="row">
            {selectable && (
              <th className="col-select"><input type="checkbox" aria-label="Select page" onChange={(e) => e.target.checked ? selectAllOnPage(pageData) : clearSelection()} /></th>
            )}
            {localCols.map((col, i) => (
              <th key={col.key}
                  className={(col.className || '') + (col.sortable ? ' th-sortable' : '')}
                  draggable
                  onDragStart={onDragStart(i)}
                  onDragOver={onDragOver(i)}
                  onDrop={onDrop(i)}
                  aria-sort={col.sortable ? (sortBy === col.key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
              >
                <div className="th-content">
                  {col.sortable ? <button type="button" onClick={() => toggleSort(col.key)} className="th-btn" aria-label={`Sort by ${col.header}`}>
                    <span>{col.header}</span>
                    {col.sortable && <span className={`sort-icon ${sortBy === col.key ? sortDir : ''}`}></span>}
                  </button> : <span className="th-btn">{col.header}</span>}
                  <div className="col-resizer" onMouseDown={(e) => startResize(col.key, e)} />
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {pageData.map((row, i) => {
            const id = rowKey(row, i)
            return (
            <tr role="row" key={id} tabIndex={0} onKeyDown={(e) => handleRowKeyDown(e, row, id)}>
              {selectable && (
                <td className="col-select"><input type="checkbox" checked={selected.has(id)} onChange={() => toggleSelect(id)} aria-label={`Select row ${i + 1}`} /></td>
              )}
              {localCols.map(col => {
                return (
                  <td key={col.key} data-label={col.header} className={col.className || ''} onDoubleClick={() => col.editable && startEdit(id, col.key)}>
                    {getCellContent(row, col, id)}
                  </td>
                )
              })}
            </tr>
            )
          })}
        </tbody>
      </table>
      )}

      <div className="table-footer">
        {pageCount > 1 ? <div className="pager">
          <button type="button" className="btn" aria-label="First page" onClick={() => setPage(0)} disabled={page === 0}>«</button>
          <button type="button" className="btn" aria-label="Previous page" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}>‹</button>
          <div className="page-info">Page {page + 1} / {pageCount}</div>
          <button type="button" className="btn" aria-label="Next page" onClick={() => setPage(p => Math.min(pageCount - 1, p + 1))} disabled={page >= pageCount - 1}>›</button>
          <button type="button" className="btn" aria-label="Last page" onClick={() => setPage(pageCount - 1)} disabled={page >= pageCount - 1}>»</button>
        </div> : <span className="table-result-count">{filteredData.length} record{filteredData.length === 1 ? '' : 's'}</span>}
        <div className="page-size">
          <select aria-label="Rows per page" value={pageSize} onChange={(e) => setPageSize(parseInt(e.target.value, 10))}>
            {pageSizeOptions.map(s => <option key={s} value={s}>{s} / page</option>)}
          </select>
        </div>
      </div>

      <Modal
        open={confirmOpen}
        title="Confirm delete"
        description={`Delete ${pendingDeleteRows.length} selected items? This action cannot be undone.`}
        onConfirm={confirmDelete}
        onCancel={() => setConfirmOpen(false)}
        confirmText="Delete"
        cancelText="Cancel"
      />

      <Toast
        open={toastOpen}
        message={`${lastDeletedRows.length} item(s) deleted`}
        actionText={onUndoBulkDelete ? 'Undo' : undefined}
        onAction={onUndoBulkDelete ? undoDelete : undefined}
        onClose={() => setToastOpen(false)}
      />

    </div>
  )
}
