/**
 * Excel Import/Export Utilities
 * Handles CSV format for Excel compatibility
 */

// CSV "Type" column for transfers <-> stored transferKind
const TRANSFER_TYPE_LABELS = {
  transfer: 'Transfer',
  adjustment: 'Balance update',
  savingsContribution: 'Savings contribution',
  savingsWithdrawal: 'Savings withdrawal'
}
const TRANSFER_KIND_BY_LABEL = {
  'balance update': 'adjustment',
  adjustment: 'adjustment',
  'savings contribution': 'walletToSavings',
  'savings withdrawal': 'savingsWithdrawal'
}

function getCsvTransferType(transfer) {
  if (transfer?.transferKind === 'adjustment') return 'adjustment'
  if (transfer?.transferKind === 'savingsWithdrawal' || transfer?.fromSavingsId) return 'savingsWithdrawal'
  if (transfer?.transferKind === 'walletToSavings' || transfer?.toSavingsId || !transfer?.toWalletId) return 'savingsContribution'
  return 'transfer'
}

// Export all data to Excel-compatible CSV
export function exportToExcel(data) {
  const { selectedMonth, selectedYear } = data
  const csvContent = buildExcelCsv(data)

  // Download file
  const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' }) // UTF-8 BOM for Excel
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.setAttribute('href', url)
  link.setAttribute('download', `pitaka-export-${selectedYear}-${selectedMonth + 1}.csv`)
  link.style.visibility = 'hidden'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

// CSV text for an export (sections: summary, income, expenses, transfers, investments, accounts, categories)
export function buildExcelCsv(data) {
  const {
    incomes = [],
    expenses = [],
    transfers = [],
    investments = [],
    wallets = [],
    categories = [],
    savings = [],
    selectedMonth,
    selectedYear
  } = data

  // Create workbook with multiple sheets (as separate CSV sections)
  const sections = []

  // Summary section
  sections.push('=== SUMMARY ===')
  sections.push(`Export Date,${new Date().toISOString()}`)
  sections.push(
    `Period,${selectedMonth != null && selectedYear != null ? `${getMonthName(selectedMonth)} ${selectedYear} (all records)` : 'All records'}`
  )
  sections.push('')

  // Incomes
  if (incomes.length > 0) {
    sections.push('=== INCOME ===')
    sections.push('Date,Source,Amount,Wallet,Notes')
    incomes.forEach(inc => {
      const wallet = wallets.find(w => w.id === inc.walletId)
      sections.push([
        inc.date,
        escapeCsv(inc.source),
        inc.amount,
        escapeCsv(wallet?.name || ''),
        escapeCsv(inc.notes || '')
      ].join(','))
    })
    sections.push('')
  }

  // Expenses
  if (expenses.length > 0) {
    sections.push('=== EXPENSES ===')
    sections.push('Date,Description,Amount,Category,Wallet,Notes')
    expenses.forEach(exp => {
      const wallet = wallets.find(w => w.id === exp.walletId)
      sections.push([
        exp.date,
        escapeCsv(exp.description),
        exp.amount,
        escapeCsv(exp.category || ''),
        escapeCsv(wallet?.name || ''),
        escapeCsv(exp.notes || '')
      ].join(','))
    })
    sections.push('')
  }

  // Transfers
  if (transfers.length > 0) {
    sections.push('=== TRANSFERS ===')
    sections.push('Date,From Wallet,To Wallet,Amount,Notes,Type,Savings Goal')
    transfers.forEach(trans => {
      const fromWallet = wallets.find(w => w.id === trans.fromWalletId)
      const toWallet = wallets.find(w => w.id === trans.toWalletId)
      const type = getCsvTransferType(trans)
      const goalId = trans.toSavingsId || trans.fromSavingsId
      const goalName = goalId ? (savings.find(goal => goal.id === goalId)?.goal || trans.savingsGoalName || '') : (trans.savingsGoalName || '')
      sections.push([
        trans.date,
        escapeCsv(fromWallet?.name || ''),
        escapeCsv(toWallet?.name || ''),
        trans.amount,
        escapeCsv(trans.notes || ''),
        TRANSFER_TYPE_LABELS[type],
        escapeCsv(type === 'savingsContribution' || type === 'savingsWithdrawal' ? goalName : '')
      ].join(','))
    })
    sections.push('')
  }

  // Investments
  if (investments.length > 0) {
    sections.push('=== INVESTMENTS ===')
    sections.push('Name,Type,Ticker,Quantity,Purchase Price,Current Value,Purchase Date,Notes')
    investments.forEach(inv => {
      sections.push([
        escapeCsv(inv.name),
        escapeCsv(inv.investmentType),
        escapeCsv(inv.ticker || ''),
        inv.quantity,
        inv.purchasePrice,
        inv.currentValue ?? inv.purchasePrice,
        inv.purchaseDate,
        escapeCsv(inv.notes || '')
      ].join(','))
    })
    sections.push('')
  }

  // Wallets/Accounts
  if (wallets.length > 0) {
    sections.push('=== ACCOUNTS ===')
    sections.push('Name,Type,Starting Balance,Description')
    wallets.forEach(wallet => {
      sections.push([
        escapeCsv(wallet.name),
        escapeCsv(wallet.accountType || 'cash'),
        wallet.startingBalance || 0,
        escapeCsv(wallet.description || '')
      ].join(','))
    })
    sections.push('')
  }

  // Categories
  if (categories.length > 0) {
    sections.push('=== CATEGORIES ===')
    sections.push('Name,Color')
    categories.forEach(cat => {
      sections.push([
        escapeCsv(cat.name),
        escapeCsv(cat.color || '')
      ].join(','))
    })
    sections.push('')
  }

  return sections.join('\n')
}

export function parseMoneyCsv(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  const cleaned = String(value || '')
    .trim()
    .replace(/,/g, '')
    .replace(/^[^0-9.-]+/, '')
  const parsed = parseFloat(cleaned)
  return Number.isFinite(parsed) ? parsed : 0
}

// Import data from Excel CSV file
export async function importFromExcel(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = (e) => {
      try {
        const text = e.target.result
        const parsed = parseExcelCsv(text)
        resolve(parsed)
      } catch (error) {
        reject(new Error('Failed to parse file: ' + error.message))
      }
    }

    reader.onerror = () => {
      reject(new Error('Failed to read file'))
    }

    reader.readAsText(file)
  })
}

// Parse CSV content into structured data
export function parseExcelCsv(text) {
  const rows = parseCsvRows(text)
  const result = {
    incomes: [],
    expenses: [],
    transfers: [],
    investments: [],
    wallets: [],
    categories: []
  }

  let currentSection = null
  let headers = []
  let sawSection = false

  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i].map((cell) => cell.trim())
    const line = cells.join(',')
    if (cells.every((cell) => !cell)) continue

    // Detect section headers
    if (cells[0]?.startsWith('===')) {
      sawSection = true
      headers = []
      if (line.includes('INCOME')) currentSection = 'incomes'
      else if (line.includes('EXPENSES')) currentSection = 'expenses'
      else if (line.includes('TRANSFERS')) currentSection = 'transfers'
      else if (line.includes('INVESTMENTS')) currentSection = 'investments'
      else if (line.includes('ACCOUNTS')) currentSection = 'wallets'
      else if (line.includes('CATEGORIES')) currentSection = 'categories'
      else currentSection = null
      continue
    }

    // Skip summary and empty lines
    if (!currentSection || cells[0] === 'Export Date' || cells[0] === 'Period') {
      continue
    }

    // First line of each section is headers
    if (headers.length === 0) {
      headers = cells
      continue
    }

    // Parse data based on section
    try {
      const row = {}
      cells.forEach((cell, index) => {
        if (headers[index]) {
          row[headers[index].toLowerCase().replace(/\s+/g, '_')] = cell
        }
      })

      if (currentSection === 'incomes' && row.source) {
        result.incomes.push({
          date: row.date,
          source: row.source,
          amount: parseMoneyCsv(row.amount),
          walletName: row.wallet || row.account || '',
          notes: row.notes || ''
        })
      } else if (currentSection === 'expenses' && row.description) {
        result.expenses.push({
          date: row.date,
          description: row.description,
          amount: parseMoneyCsv(row.amount),
          category: row.category || '',
          walletName: row.wallet || row.account || '',
          notes: row.notes || ''
        })
      } else if (currentSection === 'transfers' && (row.from_wallet || row.from_account || row.to_wallet || row.to_account)) {
        const fromWalletName = row.from_wallet || row.from_account || ''
        const toWalletName = row.to_wallet || row.to_account || ''
        // A row with only a destination account is a balance update ("Update balance").
        const transferKind = TRANSFER_KIND_BY_LABEL[String(row.type || '').trim().toLowerCase()] ||
          (!fromWalletName ? 'adjustment' : null)
        result.transfers.push({
          date: row.date,
          fromWalletName,
          toWalletName,
          amount: parseMoneyCsv(row.amount),
          notes: row.notes || '',
          ...(transferKind ? { transferKind } : {}),
          ...(row.savings_goal && (transferKind === 'walletToSavings' || transferKind === 'savingsWithdrawal')
            ? { savingsGoalName: row.savings_goal }
            : {})
        })
      } else if (currentSection === 'investments' && row.name) {
        result.investments.push({
          name: row.name,
          investmentType: row.type || 'other',
          ticker: row.ticker || '',
          quantity: parseMoneyCsv(row.quantity),
          purchasePrice: parseMoneyCsv(row.purchase_price),
          currentValue: row.current_value === ''
            ? parseMoneyCsv(row.purchase_price)
            : parseMoneyCsv(row.current_value),
          purchaseDate: row.purchase_date,
          notes: row.notes || ''
        })
      } else if (currentSection === 'wallets' && row.name) {
        result.wallets.push({
          name: row.name,
          accountType: row.type || 'cash',
          startingBalance: parseMoneyCsv(row.starting_balance),
          description: row.description || ''
        })
      } else if (currentSection === 'categories' && row.name) {
        result.categories.push({
          name: row.name,
          color: row.color || ''
        })
      }
    } catch (err) {
      console.warn('Skipping malformed row:', line, err)
    }
  }

  if (!sawSection && rows.length > 1) {
    const [headerRow, ...dataRows] = rows
    result.unmapped = {
      headers: headerRow.map((cell) => String(cell || '').trim()).filter(Boolean),
      rows: dataRows.filter((row) => row.some((cell) => String(cell || '').trim()))
    }
  }

  return result
}

// Parse CSV rows handling quoted commas, escaped quotes, and quoted newlines.
function parseCsvRows(text) {
  const rows = []
  let row = []
  let current = ''
  let inQuotes = false

  const source = String(text || '').replace(/^\ufeff/, '')

  for (let i = 0; i < source.length; i++) {
    const char = source[i]

    if (char === '"') {
      if (inQuotes && source[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (char === ',' && !inQuotes) {
      row.push(current)
      current = ''
    } else if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && source[i + 1] === '\n') i++
      row.push(current)
      rows.push(row)
      row = []
      current = ''
    } else {
      current += char
    }
  }

  row.push(current)
  rows.push(row)
  return rows
}

// Escape CSV values
function escapeCsv(value) {
  if (value === null || value === undefined || value === '') return ''
  const str = String(value)
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

// Helper to get month name
function getMonthName(monthIndex) {
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ]
  return months[monthIndex] || ''
}

// Template for users to download
export function downloadImportTemplate() {
  const template = `=== ACCOUNTS ===
Name,Type,Starting Balance,Description
Main Wallet,cash,1000.00,My primary wallet
Bank Account,bank,5000.00,Savings account

=== CATEGORIES ===
Name,Color
Food,#ef4444
Transport,#3b82f6
Entertainment,#8b5cf6

=== INCOME ===
Date,Source,Amount,Wallet,Notes
2024-03-01,Salary,50000.00,Bank Account,Monthly salary
2024-03-15,Freelance,5000.00,Main Wallet,Project payment

=== EXPENSES ===
Date,Description,Amount,Category,Wallet,Notes
2024-03-02,Groceries,1500.00,Food,Main Wallet,Weekly shopping
2024-03-05,Gas,800.00,Transport,Main Wallet,Fuel

=== TRANSFERS ===
Date,From Wallet,To Wallet,Amount,Notes
2024-03-10,Bank Account,Main Wallet,2000.00,Cash withdrawal

=== INVESTMENTS ===
Name,Type,Ticker,Quantity,Purchase Price,Current Value,Purchase Date,Notes
Apple Inc.,stock,AAPL,10,150.00,155.00,2024-01-01,Tech stock
Bitcoin,crypto,BTC,0.1,40000.00,45000.00,2024-02-01,Crypto investment`

  const blob = new Blob(['\ufeff' + template], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.setAttribute('href', url)
  link.setAttribute('download', 'pitaka-import-template.csv')
  link.style.visibility = 'hidden'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
