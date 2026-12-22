import { useState } from 'react'
import { UploadIcon } from './Icons'
import { getLocalDateInputValue } from '../utils/date'
import { parseMoneyCsv } from '../utils/excelUtils'
import { runCsvImport } from '../utils/importBackup'
import { reportAppError } from '../utils/errorReporting'

const normName = (value) => String(value ?? '').trim().toLowerCase()

function toDateKey(year, month, day) {
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return getLocalDateInputValue(date)
}

const YEAR_FIRST_RE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/
const DAY_MONTH_RE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[T\s].*)?$/
const MONTH_DAY_YEAR_RE = /^([a-z]+)\.?[\s-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s-]+(\d{4})(?:[T\s].*)?$/i
const DAY_MONTH_YEAR_RE = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]+)\.?,?[\s-]+(\d{4})(?:[T\s].*)?$/i
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

// Returns 1-12 for a full or abbreviated (3+ letters, or "sept") English month name, otherwise null.
function monthFromName(name) {
  const lower = String(name).toLowerCase()
  if (lower === 'sept') return 9
  if (lower.length < 3) return null
  const index = MONTH_NAMES.findIndex((month) => month.startsWith(lower))
  return index === -1 ? null : index + 1
}

// Picks one order for ambiguous dd/mm vs mm/dd values in a file. Defaults to DD/MM (PH convention)
// unless the file only ever shows a day in the second position (e.g. 12/22/2026).
function detectDayMonthOrder(values) {
  let sawDayFirst = false
  let sawMonthFirst = false
  values.forEach((value) => {
    const match = DAY_MONTH_RE.exec(String(value ?? '').trim())
    if (!match) return
    if (Number(match[1]) > 12) sawDayFirst = true
    if (Number(match[2]) > 12) sawMonthFirst = true
  })
  return sawMonthFirst && !sawDayFirst ? 'mdy' : 'dmy'
}

// Normalises a CSV date cell to YYYY-MM-DD, or returns null when it can't be read.
function normalizeImportDate(value, dayMonthOrder = 'dmy') {
  const raw = String(value ?? '').trim()
  if (!raw) return null

  let match = YEAR_FIRST_RE.exec(raw)
  if (match) return toDateKey(Number(match[1]), Number(match[2]), Number(match[3]))

  match = DAY_MONTH_RE.exec(raw)
  if (match) {
    const first = Number(match[1])
    const second = Number(match[2])
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3])
    const monthFirst = second > 12 || (first <= 12 && dayMonthOrder === 'mdy')
    return monthFirst ? toDateKey(year, first, second) : toDateKey(year, second, first)
  }

  // Month-name formats such as "Dec 22, 2026" or "22 Dec 2026"; the year must be explicit.
  match = MONTH_DAY_YEAR_RE.exec(raw)
  if (match) {
    const month = monthFromName(match[1])
    return month ? toDateKey(Number(match[3]), month, Number(match[2])) : null
  }

  match = DAY_MONTH_YEAR_RE.exec(raw)
  if (match) {
    const month = monthFromName(match[2])
    return month ? toDateKey(Number(match[3]), month, Number(match[1])) : null
  }

  return null
}

export default function ImportWizardSheet({
  sheetState,
  onChangeSheet,
  onClose,
  onNotice,
  existing,
  actions,
  isPro,
  lastImportBatch,
  setLastImportBatch,
  onUndoImport
}) {
  const [importMappingType, setImportMappingType] = useState('expenses')
  const [importColumnMapping, setImportColumnMapping] = useState(() => {
    const headers = sheetState?.data?.unmapped?.headers || []
    return {
      date: headers.find((header) => /date/i.test(header)) || '',
      description: headers.find((header) => /description|merchant|name|memo/i.test(header)) || '',
      source: headers.find((header) => /source|payer|employer|description|name/i.test(header)) || '',
      amount: headers.find((header) => /amount|debit|charge/i.test(header)) || '',
      category: headers.find((header) => /category/i.test(header)) || '',
      walletName: headers.find((header) => /wallet|account/i.test(header)) || '',
      fromWalletName: headers.find((header) => /from/i.test(header)) || '',
      toWalletName: headers.find((header) => /to/i.test(header)) || '',
      notes: headers.find((header) => /note|memo/i.test(header)) || ''
    }
  })
  const [importing, setImporting] = useState(false)

  if (sheetState?.type === 'importMapping') {
    const headers = sheetState.data.unmapped?.headers || []
    const rows = sheetState.data.unmapped?.rows || []
    const getCell = (row, header) => {
      const index = headers.indexOf(header)
      return index >= 0 ? row[index] : ''
    }
    const fieldsByType = {
      expenses: [
        ['date', 'Date'],
        ['description', 'Description'],
        ['amount', 'Amount'],
        ['category', 'Category'],
        ['walletName', 'Account'],
        ['notes', 'Notes']
      ],
      incomes: [
        ['date', 'Date'],
        ['source', 'Source'],
        ['amount', 'Amount'],
        ['walletName', 'Account'],
        ['notes', 'Notes']
      ],
      transfers: [
        ['date', 'Date'],
        ['fromWalletName', 'From account'],
        ['toWalletName', 'To account'],
        ['amount', 'Amount'],
        ['notes', 'Notes']
      ]
    }
    const fields = fieldsByType[importMappingType] || fieldsByType.expenses

    return (
      <div className="form-container">
        <h3 className="card-title"><UploadIcon size={18} /> Map CSV Columns</h3>
        <p className="card-subtitle">Map a plain CSV into Pitaka records.</p>
        <div className="form" style={{ marginTop: '16px' }}>
          <div className="form-group">
            <label htmlFor="import-map-type">Import As</label>
            <select id="import-map-type" value={importMappingType} onChange={(event) => setImportMappingType(event.target.value)}>
              <option value="expenses">Expenses</option>
              <option value="incomes">Income</option>
              <option value="transfers">Transfers</option>
            </select>
          </div>
          {fields.map(([key, label]) => (
            <div key={key} className="form-group">
              <label htmlFor={`import-map-${key}`}>{label}</label>
              <select
                id={`import-map-${key}`}
                value={importColumnMapping[key] || ''}
                onChange={(event) => setImportColumnMapping((current) => ({ ...current, [key]: event.target.value }))}
              >
                <option value="">Skip</option>
                {headers.map((header) => <option key={header} value={header}>{header}</option>)}
              </select>
            </div>
          ))}
        </div>
        <div className="form-buttons" style={{ display: 'flex', gap: '8px' }}>
          <button type="button" onClick={onClose} className="btn-secondary" style={{ flex: 1 }}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1 }}
            disabled={
              !importColumnMapping.amount ||
              (importMappingType === 'expenses' && !importColumnMapping.description) ||
              (importMappingType === 'incomes' && !importColumnMapping.source) ||
              (importMappingType === 'transfers' && (!importColumnMapping.fromWalletName || !importColumnMapping.toWalletName))
            }
            onClick={() => {
              const dayMonthOrder = detectDayMonthOrder(rows.map((row) => getCell(row, importColumnMapping.date)))
              const walletNames = new Set((existing?.wallets || []).map((wallet) => normName(wallet.name)))
              const skipped = { invalidDate: 0, unmatchedAccount: 0, incomplete: 0 }
              const mappedRows = rows.map((row) => {
                const rawDate = getCell(row, importColumnMapping.date)
                const common = {
                  date: rawDate ? normalizeImportDate(rawDate, dayMonthOrder) : getLocalDateInputValue(),
                  amount: Math.abs(parseMoneyCsv(getCell(row, importColumnMapping.amount))),
                  notes: getCell(row, importColumnMapping.notes)
                }

                if (importMappingType === 'incomes') {
                  return {
                    ...common,
                    source: getCell(row, importColumnMapping.source),
                    walletName: getCell(row, importColumnMapping.walletName)
                  }
                }

                if (importMappingType === 'transfers') {
                  return {
                    ...common,
                    fromWalletName: getCell(row, importColumnMapping.fromWalletName),
                    toWalletName: getCell(row, importColumnMapping.toWalletName)
                  }
                }

                return {
                  ...common,
                  description: getCell(row, importColumnMapping.description),
                  category: getCell(row, importColumnMapping.category),
                  walletName: getCell(row, importColumnMapping.walletName)
                }
              }).filter((row) => {
                if (!(row.amount > 0 && (row.description || row.source || (row.fromWalletName && row.toWalletName)))) {
                  skipped.incomplete++
                  return false
                }
                if (!row.date) {
                  skipped.invalidDate++
                  return false
                }
                if (importMappingType === 'transfers' && (!walletNames.has(normName(row.fromWalletName)) || !walletNames.has(normName(row.toWalletName)))) {
                  skipped.unmatchedAccount++
                  return false
                }
                return true
              })

              onChangeSheet({
                type: 'importData',
                data: {
                  incomes: importMappingType === 'incomes' ? mappedRows : [],
                  expenses: importMappingType === 'expenses' ? mappedRows : [],
                  transfers: importMappingType === 'transfers' ? mappedRows : [],
                  investments: [],
                  wallets: [],
                  categories: [],
                  skipped
                }
              })
            }}
          >
            Preview Import
          </button>
        </div>
      </div>
    )
  }

  if (sheetState?.type === 'importData') {
    const skipped = sheetState.data.skipped || {}
    const invalidCount = (skipped.invalidDate || 0) + (skipped.unmatchedAccount || 0) + (skipped.incomplete || 0)
    const invalidReasons = [
      skipped.invalidDate ? `${skipped.invalidDate} with an unreadable date` : '',
      skipped.unmatchedAccount ? `${skipped.unmatchedAccount} with a From/To account that doesn't match an existing account` : '',
      skipped.incomplete ? `${skipped.incomplete} missing an amount or description` : ''
    ].filter(Boolean)

    return (
      <div className="form-container">
        <h3 className="card-title"><UploadIcon size={18} /> Import Data</h3>
        <div style={{ marginBottom: '20px' }}>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '16px' }}>
            Ready to import data from your file. Review the summary below:
          </p>
          <div style={{
            background: 'var(--card-background)',
            border: '1px solid var(--border-color)',
            borderRadius: '12px',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            fontSize: '0.875rem'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Accounts:</span>
              <strong>{sheetState.data.wallets?.length || 0}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Categories:</span>
              <strong>{sheetState.data.categories?.length || 0}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Income Records:</span>
              <strong>{sheetState.data.incomes?.length || 0}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Expense Records:</span>
              <strong>{sheetState.data.expenses?.length || 0}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Transfers:</span>
              <strong>{sheetState.data.transfers?.length || 0}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Investments:</span>
              <strong>{sheetState.data.investments?.length || 0}</strong>
            </div>
            {invalidCount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Skipped invalid rows:</span>
                <strong>{invalidCount}</strong>
              </div>
            )}
          </div>
          {invalidCount > 0 && (
            <p role="status" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginTop: '12px' }}>
              {invalidCount} row{invalidCount === 1 ? '' : 's'} will not be imported: {invalidReasons.join('; ')}.
            </p>
          )}
          <div style={{
            marginTop: '16px',
            padding: '12px',
            background: 'rgba(31, 106, 57, 0.12)',
            border: '1px solid rgba(31, 106, 57, 0.18)',
            borderRadius: '8px',
            fontSize: '0.875rem',
            color: 'var(--text-secondary)'
          }}>
            Tip: Accounts and categories will be imported first, and transactions will be linked to matching accounts automatically.
          </div>
        </div>
        <div className="form-buttons" style={{ display: 'flex', gap: '8px' }}>
          <button type="button" onClick={onClose} className="btn-secondary" style={{ flex: 1 }}>
            Close
          </button>
          <button
            type="button"
            disabled={importing}
            onClick={async () => {
              setImporting(true)
              try {
                const { importedCount, duplicateCount, createdRows, errors } = await runCsvImport({
                  parsedData: sheetState.data,
                  existing,
                  actions,
                  isPro,
                  onError: reportAppError
                })
                setLastImportBatch(createdRows)
                onChangeSheet({
                  type: 'importResult',
                  successCount: importedCount,
                  skippedCount: duplicateCount,
                  errorCount: errors.length,
                  invalidCount,
                  importedRows: createdRows
                })
              } catch (err) {
                reportAppError('import.run', err)
                onNotice?.(`Failed to import data: ${err.message}`)
              } finally {
                setImporting(false)
              }
            }}
            className="btn-primary"
            style={{ flex: 1 }}
          >
            {importing ? 'Importing…' : 'Import Now'}
          </button>
        </div>
      </div>
    )
  }

  if (sheetState?.type === 'importResult') {
    const importedCount = sheetState.importedRows?.length || 0

    return (
      <div className="form-container">
        <h3 className="card-title"><UploadIcon size={18} /> Import Finished</h3>
        <div style={{
          background: 'var(--card-background)',
          border: '1px solid var(--border-color)',
          borderRadius: '12px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          fontSize: '0.875rem',
          marginBottom: '16px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Imported</span>
            <strong>{sheetState.successCount}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Skipped duplicates</span>
            <strong>{sheetState.skippedCount}</strong>
          </div>
          {sheetState.invalidCount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Skipped invalid rows</span>
              <strong>{sheetState.invalidCount}</strong>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Failed</span>
            <strong>{sheetState.errorCount}</strong>
          </div>
        </div>
        <div className="form-buttons" style={{ display: 'flex', gap: '8px' }}>
          <button type="button" onClick={onClose} className="btn-secondary" style={{ flex: 1 }}>
            Done
          </button>
          <button
            type="button"
            disabled={importedCount === 0 || lastImportBatch.length === 0}
            onClick={async () => {
              const { undone, failed } = await onUndoImport(sheetState.importedRows || [])
              onClose(`Undo finished: ${undone} removed${failed ? `, ${failed} failed` : ''}`)
            }}
            className="btn-primary"
            style={{ flex: 1 }}
          >
            Undo Import
          </button>
        </div>
      </div>
    )
  }

  return null
}
