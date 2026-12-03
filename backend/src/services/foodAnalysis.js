import { ApiError } from '@google/genai'
import { geminiModel, getGeminiClient } from '../config/gemini.js'
import { validateAnalysis } from '../utils/foodScanValidation.js'

const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS) || 30000

export class FoodScanError extends Error {
  constructor(status, code, message, { refundScan = false } = {}) {
    super(message)
    this.name = 'FoodScanError'
    this.status = status
    this.code = code
    // Whether the daily scan reserved for this request should be given back
    // (the model was never successfully reached, so no quota was really used).
    this.refundScan = refundScan
  }
}

const nutritionNumber = { type: 'number', minimum: 0 }

// JSON Schema the model's reply must follow. This only shapes the output;
// validateAnalysis() still checks everything because the reply is untrusted.
export const FOOD_SCAN_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      maxItems: 15,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Common name of the food or dish' },
          portion: { type: 'string', description: 'Estimated visible portion, e.g. "2 medium" or "1 cup (200 g)"' },
          calories: { ...nutritionNumber, description: 'kcal for the whole portion' },
          protein: { ...nutritionNumber, description: 'grams for the whole portion' },
          carbs: { ...nutritionNumber, description: 'grams for the whole portion' },
          fat: { ...nutritionNumber, description: 'grams for the whole portion' },
          confidence: { type: 'number', minimum: 0, maximum: 1, description: 'How sure you are of the food name and portion' }
        },
        required: ['name', 'portion', 'calories', 'protein', 'carbs', 'fat', 'confidence']
      }
    },
    total: {
      type: 'object',
      properties: {
        calories: nutritionNumber,
        protein: nutritionNumber,
        carbs: nutritionNumber,
        fat: nutritionNumber
      }
    }
  },
  required: ['items']
}

const PROMPT = [
  'You are a nutrition estimator for a personal fitness app used in India.',
  'Identify each distinct food or drink visible in the photo (Indian home-cooked dishes are common, e.g. chapathi, dosa, idli, rice, dal, sambar, curries).',
  'For each item estimate the visible portion and the calories, protein, carbs and fat for that whole portion.',
  'Values are estimates; be realistic, do not invent items that are not visible.',
  'Set confidence between 0 and 1; use below 0.6 when the dish or portion is unclear.',
  'If the photo contains no food, return an empty items list.'
].join(' ')

function mapGeminiError(error) {
  if (error instanceof FoodScanError) {
    return error
  }

  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
    return new FoodScanError(504, 'AI_TIMEOUT', 'The AI took too long to respond. Please try again.', { refundScan: true })
  }

  const status = error instanceof ApiError || typeof error?.status === 'number' ? error.status : null

  if (status === 429) {
    return new FoodScanError(
      429,
      'AI_QUOTA_EXHAUSTED',
      'The free AI quota is used up for now. Please try again later or add the food manually.',
      { refundScan: true }
    )
  }

  if (status === 400 || status === 401 || status === 403 || status === 404) {
    // Bad key, model not available, etc. Logged without the key or image.
    console.error(`Food scan: Gemini rejected the request (HTTP ${status}) for model "${geminiModel()}"`)
    return new FoodScanError(503, 'AI_UNAVAILABLE', 'The AI food scanner is not available right now. Please add the food manually.', {
      refundScan: true
    })
  }

  console.error(`Food scan: Gemini request failed (${status ? `HTTP ${status}` : error?.name || 'error'})`)
  return new FoodScanError(502, 'AI_FAILED', 'The AI could not analyse this photo. Please try again.', { refundScan: true })
}

// Sends the in-memory image to Gemini and returns validated estimates.
// `client` is injectable for tests; production uses the real Gemini client.
// The image buffer is only referenced for the duration of this call and is
// never written anywhere or logged.
export async function analyzeFoodImage({ buffer, mimeType }, { client = getGeminiClient(), model = geminiModel() } = {}) {
  if (!client) {
    throw new FoodScanError(503, 'AI_NOT_CONFIGURED', 'The AI food scanner is not configured on the server yet.', {
      refundScan: true
    })
  }

  let response

  try {
    response = await client.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [{ inlineData: { mimeType, data: buffer.toString('base64') } }, { text: PROMPT }]
        }
      ],
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: FOOD_SCAN_SCHEMA,
        maxOutputTokens: 4096,
        abortSignal: AbortSignal.timeout(GEMINI_TIMEOUT_MS)
      }
    })
  } catch (error) {
    throw mapGeminiError(error)
  }

  let parsed

  try {
    parsed = JSON.parse(response?.text ?? '')
  } catch {
    // The model was reached and used quota, so this scan is not refunded.
    throw new FoodScanError(502, 'AI_INVALID_RESPONSE', 'The AI returned an unreadable answer. Please try again or add the food manually.')
  }

  const { result, error } = validateAnalysis(parsed)

  if (error) {
    console.warn(`Food scan: rejected AI output (${error})`)
    throw new FoodScanError(502, 'AI_INVALID_RESPONSE', 'The AI returned an unexpected answer. Please try again or add the food manually.')
  }

  return result
}
