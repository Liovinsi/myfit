// Display helpers for food log entries. Display only: no nutrition values or
// stored data are changed here.

// Must match SCAN_DIET_CATEGORY in backend/src/controllers/foodScanController.js.
export const AI_SCAN_CATEGORY = 'AI Scan (estimate)'

export function isScannedEntry(entry) {
  return entry?.foodSnapshot?.category === AI_SCAN_CATEGORY
}

// AI-scanned entries store their whole confirmed portion as the unit (e.g.
// amount 1, unit "2 medium"), so "1 2 medium" would repeat the quantity.
// Show just the portion at 1x, and "2 × 2 medium" when the stepper is used.
// Every other entry (catalog foods, Extras) keeps the existing
// "<amount> <unit>" text exactly.
export function formatEntryQuantity(entry, formatNumber = (value) => value) {
  const amount = entry?.quantity?.amount
  const unit = entry?.quantity?.unit ?? ''

  if (isScannedEntry(entry)) {
    return Number(amount) === 1 ? unit : `${formatNumber(amount)} × ${unit}`
  }

  return `${formatNumber(amount)} ${unit}`
}
