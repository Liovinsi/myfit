// Validation for the AI Food Scanner. Everything coming back from the model is
// treated as untrusted input: unknown fields are dropped, strings are trimmed
// and length-capped, numbers must be finite and inside sane ranges, and totals
// are always recomputed here rather than taken from the model.

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const SCAN_MEALS = ['Breakfast', 'Lunch', 'Mid Lunch', 'Evening Snack', 'Dinner', 'Snack', 'Other']
export const LOW_CONFIDENCE_THRESHOLD = 0.6

const MAX_ITEMS = 15
const NAME_MAX = 80
const PORTION_MAX = 60
const LIMITS = { calories: 3000, protein: 300, carbs: 300, fat: 300 }
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,120}$/

// Detects the real image type from the file's first bytes. The mimetype a
// client sends is only a claim, so it must match what the bytes say.
export function sniffImageType(buffer) {
  if (!buffer || buffer.length < 12) {
    return null
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg'
  }

  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return 'image/png'
  }

  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp'
  }

  return null
}

function round1(value) {
  return Math.round(value * 10) / 10
}

function cleanText(value, max) {
  if (typeof value !== 'string') {
    return null
  }

  // Collapse whitespace and strip control characters.
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()

  if (!text || text.length > max) {
    return null
  }

  return text
}

function cleanNumber(value, max) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value

  if (typeof number !== 'number' || !Number.isFinite(number) || number < 0 || number > max) {
    return null
  }

  return round1(number)
}

function cleanNutritionItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'item must be an object' }
  }

  const name = cleanText(raw.name, NAME_MAX)
  const portion = cleanText(raw.portion, PORTION_MAX)

  if (!name) {
    return { error: `name is required (max ${NAME_MAX} characters)` }
  }

  if (!portion) {
    return { error: `portion is required (max ${PORTION_MAX} characters)` }
  }

  const item = { name, portion }

  for (const [field, max] of Object.entries(LIMITS)) {
    const value = cleanNumber(raw[field], max)

    if (value === null) {
      return { error: `${field} must be a number between 0 and ${max}` }
    }

    item[field] = value
  }

  return { item }
}

export function computeTotals(items) {
  const totals = { calories: 0, protein: 0, carbs: 0, fat: 0 }

  items.forEach((item) => {
    totals.calories += item.calories
    totals.protein += item.protein
    totals.carbs += item.carbs
    totals.fat += item.fat
  })

  return {
    calories: round1(totals.calories),
    protein: round1(totals.protein),
    carbs: round1(totals.carbs),
    fat: round1(totals.fat)
  }
}

// Validates the parsed JSON returned by the model. Returns { result } or
// { error }. An empty item list is valid (the model found no food).
export function validateAnalysis(parsed) {
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
    return { error: 'AI response did not contain an items list' }
  }

  if (parsed.items.length > MAX_ITEMS) {
    return { error: `AI response contained more than ${MAX_ITEMS} items` }
  }

  const items = []

  for (const raw of parsed.items) {
    const { item, error } = cleanNutritionItem(raw)

    if (error) {
      return { error: `AI response item invalid: ${error}` }
    }

    const confidence = cleanNumber(raw.confidence, 1)
    // Missing/invalid confidence is treated as "unsure" rather than rejected.
    item.confidence = confidence === null ? 0 : confidence
    item.needsConfirmation = item.confidence < LOW_CONFIDENCE_THRESHOLD
    items.push(item)
  }

  // The model's own "total" is ignored on purpose; totals are recomputed.
  return { result: { items, total: computeTotals(items) } }
}

// Validates the user-confirmed payload sent to /confirm.
export function validateConfirmPayload(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Request body is required' }
  }

  const { clientId, dateKey, meal, items } = body

  if (typeof clientId !== 'string' || !CLIENT_ID_PATTERN.test(clientId)) {
    return { error: 'clientId must be 8-120 letters, digits, "-" or "_"' }
  }

  if (typeof dateKey !== 'string' || !DATE_KEY_PATTERN.test(dateKey)) {
    return { error: 'dateKey must be YYYY-MM-DD' }
  }

  if (!SCAN_MEALS.includes(meal)) {
    return { error: `meal must be one of: ${SCAN_MEALS.join(', ')}` }
  }

  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) {
    return { error: `items must contain 1 to ${MAX_ITEMS} foods` }
  }

  const cleanItems = []

  for (const [index, raw] of items.entries()) {
    const { item, error } = cleanNutritionItem(raw)

    if (error) {
      return { error: `Item ${index + 1}: ${error}` }
    }

    cleanItems.push(item)
  }

  return { payload: { clientId, dateKey, meal, items: cleanItems } }
}
