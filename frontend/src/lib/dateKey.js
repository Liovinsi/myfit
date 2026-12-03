// Helpers for "YYYY-MM-DD" day keys, the format every date input and API in
// MyFit uses. A date <input> reports '' when cleared (or while a date is only
// partly typed), so values from inputs must be checked before use.

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

function parts(dateKey) {
  const match = typeof dateKey === 'string' ? DATE_KEY_PATTERN.exec(dateKey) : null
  return match ? match.slice(1).map(Number) : null
}

// True only for a real calendar day ("2026-02-31" and "" are false).
export function isValidDateKey(dateKey) {
  const p = parts(dateKey)

  if (!p) {
    return false
  }

  const [year, month, day] = p
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    year >= 1900 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

// Shifts a valid day key by `days` (negative goes back). Returns null for an
// invalid key instead of throwing.
export function addDaysToDateKey(dateKey, days) {
  if (!isValidDateKey(dateKey)) {
    return null
  }

  const [year, month, day] = parts(dateKey)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return date.toISOString().slice(0, 10)
}

export function previousDateKey(dateKey) {
  return addDaysToDateKey(dateKey, -1)
}

// For date <input> onChange handlers: the new value if it is a real day,
// otherwise the current one, so a cleared or invalid field never reaches
// state or an API request.
export function nextDateKeyFromInput(inputValue, currentDateKey) {
  return isValidDateKey(inputValue) ? inputValue : currentDateKey
}
