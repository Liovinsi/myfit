// Day keys ("YYYY-MM-DD") for MyFit. The app's user is in India, so "today"
// is always the Asia/Kolkata date, whatever time zone the server runs in
// (Render runs in UTC, which would put 00:00-05:30 IST on the previous day).

export const APP_TIME_ZONE = 'Asia/Kolkata'

const appDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export function todayDateKey(date = new Date()) {
  return appDateFormatter.format(date)
}

// True only for a real calendar day: "2026-02-31", "2026-13-01" and "" fail.
export function isValidDateKey(value) {
  const match = typeof value === 'string' ? DATE_KEY_PATTERN.exec(value) : null

  if (!match) {
    return false
  }

  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))

  return (
    year >= 1900 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

function rejectDate(res, field) {
  return res.status(400).json({
    code: 'INVALID_DATE',
    message: `${field} must be a real date in YYYY-MM-DD format`
  })
}

// Request fields that carry a day key. A missing field keeps each route's
// existing default (usually today); a present-but-invalid one (including "")
// is rejected instead of being stored or silently replaced.
const BODY_DATE_FIELDS = ['dateKey', 'startDateKey']
const QUERY_DATE_FIELDS = ['date', 'dateKey']
const PARAM_DATE_NAMES = ['date', 'dateKey']

export function validateRequestDateKeys(req, res, next) {
  for (const field of BODY_DATE_FIELDS) {
    if (req.body && typeof req.body === 'object' && req.body[field] !== undefined && req.body[field] !== null) {
      if (!isValidDateKey(req.body[field])) {
        return rejectDate(res, field)
      }
    }
  }

  for (const field of QUERY_DATE_FIELDS) {
    if (req.query?.[field] !== undefined && !isValidDateKey(req.query[field])) {
      return rejectDate(res, field)
    }
  }

  next()
}

// Adds strict date validation to a router: body/query fields for every
// route, and the :date / :dateKey URL parameters.
export function withDateValidation(router) {
  router.use(validateRequestDateKeys)

  for (const name of PARAM_DATE_NAMES) {
    router.param(name, (req, res, next, value) => (isValidDateKey(value) ? next() : rejectDate(res, name)))
  }

  return router
}
