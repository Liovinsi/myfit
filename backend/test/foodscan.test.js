// AI Food Scanner tests. Gemini is always mocked (no API calls, no credits)
// and MongoDB is an in-memory server (never production data).
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import { ApiError } from '@google/genai'
import express from 'express'
import { MongoMemoryServer } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import { indiaDateKey, SCAN_DIET_CATEGORY } from '../src/controllers/foodScanController.js'
import DietEntry from '../src/models/DietEntry.js'
import Food from '../src/models/Food.js'
import ScannedFoodEntry from '../src/models/ScannedFoodEntry.js'
import ScanUsage from '../src/models/ScanUsage.js'
import challengeRoutes from '../src/routes/challengeRoutes.js'
import checklistRoutes from '../src/routes/checklistRoutes.js'
import dietRoutes from '../src/routes/dietRoutes.js'
import { createFoodScanRouter } from '../src/routes/foodScanRoutes.js'
import progressRoutes from '../src/routes/progressRoutes.js'
import { analyzeFoodImage } from '../src/services/foodAnalysis.js'
import { todayDateKey } from '../src/utils/nutrition.js'

// ---------- fixtures ----------
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(200, 1)])
const NOT_AN_IMAGE = Buffer.from('this is plain text pretending to be a jpeg, long enough to sniff')

const GOOD_AI_JSON = {
  items: [
    { name: 'Chapathi', portion: '2 medium', calories: 240, protein: 6, carbs: 40, fat: 6, confidence: 0.85 },
    { name: 'Dal', portion: '1 cup', calories: 180, protein: 9, carbs: 25, fat: 4.5, confidence: 0.4 }
  ],
  // Deliberately wrong: the server must recompute totals, not trust this.
  total: { calories: 9999, protein: 999, carbs: 999, fat: 999 }
}

// Fake Gemini client: records requests and returns/throws whatever the
// current test sets in `gemini.next`.
const gemini = {
  calls: [],
  next: () => ({ text: JSON.stringify(GOOD_AI_JSON) }),
  client: {
    models: {
      generateContent: async (request) => {
        gemini.calls.push(request)
        return gemini.next(request)
      }
    }
  }
}

const mockAnalyze = (image) => analyzeFoodImage(image, { client: gemini.client, model: 'gemini-3.5-flash-lite' })

// ---------- app + server ----------
let mongo
let server
let base
let notConfiguredBase
let notConfiguredServer

function buildApp(scanOptions) {
  const app = express()
  app.use(express.json())
  app.use('/api/foodscan', createFoodScanRouter(scanOptions))
  app.use('/api/foodlogs', dietRoutes)
  app.use('/api/progress', progressRoutes)
  app.use('/api/checklist', checklistRoutes)
  app.use('/api/challenges', challengeRoutes)
  // Same error mapping as server.js
  app.use((error, _req, res, _next) => {
    if (error.code === 11000) return res.status(409).json({ message: 'This item already exists' })
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message })
    if (error.name === 'CastError') return res.status(400).json({ message: 'Invalid ID' })
    console.error(error)
    res.status(500).json({ message: 'Something went wrong' })
  })
  return app
}

function listen(app) {
  return new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
}

before(async () => {
  mongo = await MongoMemoryServer.create()
  await mongoose.connect(mongo.getUri('myfit_foodscan_test'))
  await Promise.all([DietEntry.init(), ScannedFoodEntry.init(), ScanUsage.init(), Food.init()])

  server = await listen(buildApp({ analyze: mockAnalyze, isConfigured: () => true, analyzePerMinute: 1000, confirmPerMinute: 1000 }))
  base = `http://127.0.0.1:${server.address().port}/api`

  notConfiguredServer = await listen(buildApp({ isConfigured: () => false, analyzePerMinute: 1000 }))
  notConfiguredBase = `http://127.0.0.1:${notConfiguredServer.address().port}/api`
})

after(async () => {
  server?.close()
  notConfiguredServer?.close()
  await mongoose.disconnect()
  await mongo?.stop()
})

beforeEach(async () => {
  gemini.calls = []
  gemini.next = () => ({ text: JSON.stringify(GOOD_AI_JSON) })
  await Promise.all([ScanUsage.deleteMany({}), ScannedFoodEntry.deleteMany({}), DietEntry.deleteMany({}), Food.deleteMany({})])
})

// ---------- helpers ----------
async function analyze(buffer, { type = 'image/jpeg', name = 'food.jpg', url = base } = {}) {
  const form = new FormData()
  if (buffer) form.append('image', new Blob([buffer], { type }), name)
  const response = await fetch(`${url}/foodscan/analyze`, { method: 'POST', body: form })
  return { status: response.status, body: await response.json() }
}

async function json(method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  return { status: response.status, body: response.status === 204 ? null : await response.json() }
}

const usedScans = async () => (await ScanUsage.findOne({ dateKey: indiaDateKey() }).lean())?.count || 0

let idCounter = 0
const newClientId = () => `scan-${Date.now()}-${idCounter++}`

function confirmBody(overrides = {}) {
  return {
    clientId: newClientId(),
    dateKey: todayDateKey(),
    meal: 'Lunch',
    items: [
      { name: 'Chapathi', portion: '3 medium', calories: 360, protein: 9, carbs: 60, fat: 9 },
      { name: 'Paneer curry', portion: '1 bowl', calories: 300, protein: 14, carbs: 10, fat: 22 }
    ],
    ...overrides
  }
}

// ---------- analyze ----------
describe('POST /foodscan/analyze', () => {
  test('valid JPEG: returns validated estimates with server-recomputed totals', async () => {
    const { status, body } = await analyze(JPEG)
    assert.equal(status, 200)
    assert.equal(body.estimate, true)
    assert.equal(body.items.length, 2)
    assert.deepEqual(body.total, { calories: 420, protein: 15, carbs: 65, fat: 10.5 })
    assert.equal(body.items[0].needsConfirmation, false)
    assert.equal(body.items[1].needsConfirmation, true, 'confidence 0.4 must be flagged for confirmation')
    assert.equal(body.scansRemaining, 4)
    assert.equal(await usedScans(), 1)
  })

  test('sends the image inline with a JSON schema to the configured model', async () => {
    await analyze(JPEG)
    assert.equal(gemini.calls.length, 1)
    const request = gemini.calls[0]
    assert.equal(request.model, 'gemini-3.5-flash-lite')
    const imagePart = request.contents[0].parts.find((part) => part.inlineData)
    assert.equal(imagePart.inlineData.mimeType, 'image/jpeg')
    assert.equal(imagePart.inlineData.data, JPEG.toString('base64'))
    assert.equal(request.config.responseMimeType, 'application/json')
    assert.ok(request.config.responseJsonSchema?.properties?.items)
    assert.ok(request.config.abortSignal, 'request must have a timeout')
  })

  test('PNG and WebP are accepted', async () => {
    assert.equal((await analyze(PNG, { type: 'image/png', name: 'a.png' })).status, 200)
    assert.equal((await analyze(WEBP, { type: 'image/webp', name: 'a.webp' })).status, 200)
  })

  test('rejects disallowed type, spoofed content, oversize and missing file without using a scan', async () => {
    const gif = await analyze(Buffer.from('GIF89a' + 'x'.repeat(100)), { type: 'image/gif', name: 'a.gif' })
    assert.equal(gif.status, 415)
    const spoofed = await analyze(NOT_AN_IMAGE, { type: 'image/jpeg' })
    assert.equal(spoofed.status, 415)
    assert.equal(spoofed.body.code, 'INVALID_IMAGE')
    const huge = await analyze(Buffer.concat([JPEG, Buffer.alloc(2 * 1024 * 1024)]))
    assert.equal(huge.status, 413)
    assert.equal(huge.body.code, 'IMAGE_TOO_LARGE')
    const missing = await analyze(null)
    assert.equal(missing.status, 400)
    assert.equal(gemini.calls.length, 0, 'Gemini must not be called for rejected uploads')
    assert.equal(await usedScans(), 0)
  })

  test('Gemini quota exhaustion (429): friendly message and the scan is refunded', async () => {
    gemini.next = () => {
      throw new ApiError({ message: 'RESOURCE_EXHAUSTED', status: 429 })
    }
    const { status, body } = await analyze(JPEG)
    assert.equal(status, 429)
    assert.equal(body.code, 'AI_QUOTA_EXHAUSTED')
    assert.match(body.message, /quota/i)
    assert.equal(await usedScans(), 0)
  })

  test('Gemini model/key rejected (404): 503 without leaking details', async () => {
    gemini.next = () => {
      throw new ApiError({ message: 'models/x is not found', status: 404 })
    }
    const { status, body } = await analyze(JPEG)
    assert.equal(status, 503)
    assert.equal(body.code, 'AI_UNAVAILABLE')
    assert.doesNotMatch(body.message, /models\/x/)
  })

  test('Gemini timeout: 504 and refunded', async () => {
    gemini.next = () => {
      throw new DOMException('timed out', 'TimeoutError')
    }
    const { status } = await analyze(JPEG)
    assert.equal(status, 504)
    assert.equal(await usedScans(), 0)
  })

  test('invalid Gemini JSON: 502, scan still counted (quota was used)', async () => {
    gemini.next = () => ({ text: '{"items": [ {"name": "Chapathi"' })
    const { status, body } = await analyze(JPEG)
    assert.equal(status, 502)
    assert.equal(body.code, 'AI_INVALID_RESPONSE')
    assert.equal(await usedScans(), 1)
  })

  test('schema-violating Gemini output is rejected (out-of-range, missing items, wrong types)', async () => {
    const bad = [
      { items: [{ ...GOOD_AI_JSON.items[0], calories: 99999 }] },
      { items: [{ ...GOOD_AI_JSON.items[0], protein: -5 }] },
      { items: [{ ...GOOD_AI_JSON.items[0], name: '' }] },
      { items: [{ ...GOOD_AI_JSON.items[0], fat: 'lots' }] },
      { foods: [] },
      [1, 2, 3]
    ]
    for (const payload of bad) {
      // Invalid AI replies still count toward the daily cap; reset so the
      // 6th case is not blocked by the cap instead of being validated.
      await ScanUsage.deleteMany({})
      gemini.next = () => ({ text: JSON.stringify(payload) })
      const { status, body } = await analyze(JPEG)
      assert.equal(status, 502, JSON.stringify(payload))
      assert.equal(body.code, 'AI_INVALID_RESPONSE')
    }
  })

  test('unknown fields from the model are dropped', async () => {
    gemini.next = () => ({
      text: JSON.stringify({ items: [{ ...GOOD_AI_JSON.items[0], html: '<script>', extra: 1 }] })
    })
    const { body } = await analyze(JPEG)
    assert.deepEqual(Object.keys(body.items[0]).sort(), [
      'calories', 'carbs', 'confidence', 'fat', 'name', 'needsConfirmation', 'portion', 'protein'
    ])
  })

  test('not configured (no GEMINI_API_KEY): 503 and no scan used', async () => {
    const { status, body } = await analyze(JPEG, { url: notConfiguredBase })
    assert.equal(status, 503)
    assert.equal(body.code, 'AI_NOT_CONFIGURED')
    assert.equal(await usedScans(), 0)
  })

  test('daily cap: 5 scans allowed, 6th blocked; usage endpoint reports it', async () => {
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await analyze(JPEG)).status, 200)
    }
    const sixth = await analyze(JPEG)
    assert.equal(sixth.status, 429)
    assert.equal(sixth.body.code, 'DAILY_LIMIT_REACHED')
    assert.equal(gemini.calls.length, 5, 'Gemini must not be called once the cap is reached')
    const usage = await json('GET', '/foodscan/usage')
    assert.equal(usage.body.remaining, 0)
    assert.equal(usage.body.timeZone, 'Asia/Kolkata')
  })

  test('daily cap holds under concurrent requests', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => analyze(JPEG)))
    assert.equal(results.filter((r) => r.status === 200).length, 5)
    assert.equal(results.filter((r) => r.status === 429).length, 5)
    assert.equal(await usedScans(), 5)
  })

  test('per-IP burst rate limit', async () => {
    const limited = await listen(buildApp({ analyze: mockAnalyze, isConfigured: () => true, analyzePerMinute: 2 }))
    try {
      const url = `http://127.0.0.1:${limited.address().port}/api`
      const statuses = []
      for (let i = 0; i < 3; i += 1) statuses.push((await analyze(JPEG, { url })).status)
      assert.deepEqual(statuses, [200, 200, 429])
    } finally {
      limited.close()
    }
  })
})

describe('India-time daily reset', () => {
  test('cap day changes at midnight Asia/Kolkata, not UTC', () => {
    assert.equal(indiaDateKey(new Date('2026-12-02T18:29:59Z')), '2026-12-02') // 23:59:59 IST
    assert.equal(indiaDateKey(new Date('2026-12-02T18:30:00Z')), '2026-12-03') // 00:00 IST
    assert.equal(indiaDateKey(new Date('2026-12-02T23:00:00Z')), '2026-12-03') // still 2 Dec in UTC
  })
})

// ---------- confirm ----------
describe('POST /foodscan/confirm', () => {
  test('saves user-edited items, creates linked DietEntry rows, returns updated totals', async () => {
    const body = confirmBody()
    const { status, body: result } = await json('POST', '/foodscan/confirm', body)
    assert.equal(status, 201)
    assert.equal(result.duplicate, false)
    assert.equal(result.entry.items[0].portion, '3 medium', 'edited portion is saved as confirmed')
    assert.deepEqual(result.entry.totals, { calories: 660, protein: 23, carbs: 70, fat: 31 })
    assert.deepEqual(result.totals, { calories: 660, protein: 23, carbs: 70, fat: 31 })

    const rows = await DietEntry.find({ dateKey: body.dateKey }).lean()
    assert.equal(rows.length, 2)
    assert.ok(rows.every((row) => row.foodSnapshot.category === SCAN_DIET_CATEGORY && row.meal === 'Lunch'))
    assert.deepEqual(rows.map((row) => row.quantity.unit).sort(), ['1 bowl', '3 medium'])
  })

  test('stores only confirmed fields: no image, base64 or raw AI response', async () => {
    const body = confirmBody({ image: JPEG.toString('base64'), raw: GOOD_AI_JSON })
    await json('POST', '/foodscan/confirm', body)
    const doc = await ScannedFoodEntry.findOne({ clientId: body.clientId }).lean()
    assert.deepEqual(Object.keys(doc).sort(), [
      '__v', '_id', 'clientId', 'createdAt', 'dateKey', 'items', 'meal', 'status', 'totals', 'updatedAt'
    ])
    assert.deepEqual(Object.keys(doc.items[0]).sort(), [
      'calories', 'carbs', 'dietEntryId', 'fat', 'name', 'portion', 'protein', 'removedAt'
    ])
    assert.ok(JSON.stringify(doc).length < 1000)
  })

  test('duplicate confirmation (retry/double tap) never saves twice', async () => {
    const body = confirmBody()
    assert.equal((await json('POST', '/foodscan/confirm', body)).status, 201)
    const retry = await json('POST', '/foodscan/confirm', body)
    assert.equal(retry.status, 200)
    assert.equal(retry.body.duplicate, true)
    assert.equal(await DietEntry.countDocuments({ dateKey: body.dateKey }), 2)
    assert.equal(await ScannedFoodEntry.countDocuments({ clientId: body.clientId }), 1)
  })

  test('concurrent duplicate confirmations: exactly one save', async () => {
    const body = confirmBody()
    const results = await Promise.all(Array.from({ length: 6 }, () => json('POST', '/foodscan/confirm', body)))
    assert.equal(results.filter((r) => r.status === 201).length, 1)
    assert.ok(results.every((r) => r.status === 201 || r.status === 200 || r.status === 409))
    assert.equal(await DietEntry.countDocuments({ dateKey: body.dateKey }), 2)
  })

  test('rejects invalid confirmations and saves nothing', async () => {
    const cases = [
      confirmBody({ clientId: 'x' }),
      confirmBody({ dateKey: '02-12-2026' }),
      confirmBody({ meal: 'Brunch' }),
      confirmBody({ items: [] }),
      confirmBody({ items: [{ name: 'Rice', portion: '1 cup', calories: -1, protein: 1, carbs: 1, fat: 1 }] }),
      confirmBody({ items: [{ name: 'Rice', portion: '1 cup', calories: 5000, protein: 1, carbs: 1, fat: 1 }] }),
      confirmBody({ items: [{ name: 'R'.repeat(81), portion: '1 cup', calories: 1, protein: 1, carbs: 1, fat: 1 }] }),
      confirmBody({ items: [{ name: 'Rice', portion: '', calories: 1, protein: 1, carbs: 1, fat: 1 }] }),
      confirmBody({ items: [{ name: 'Rice', portion: '1 cup', calories: 'abc', protein: 1, carbs: 1, fat: 1 }] })
    ]
    for (const body of cases) {
      const { status } = await json('POST', '/foodscan/confirm', body)
      assert.equal(status, 400, JSON.stringify(body))
    }
    assert.equal(await ScannedFoodEntry.countDocuments(), 0)
    assert.equal(await DietEntry.countDocuments(), 0)
  })
})

// ---------- integration with existing totals ----------
describe('integration with existing food log, dashboard and history', () => {
  async function seedCatalogEntry(dateKey) {
    const food = await Food.create({
      name: 'Idli',
      category: 'Breakfast',
      defaultQuantity: { amount: 2, unit: 'pieces' },
      nutrition: { calories: 120, protein: 4, fiber: 1, carbs: 24, fat: 0.5 }
    })
    const response = await json('POST', '/foodlogs', { dateKey, meal: 'Breakfast', foodIds: [String(food._id)] })
    assert.equal(response.status, 201, 'existing catalog logging must still work')
  }

  test('all four nutrition consumers include scanned food alongside existing entries', async () => {
    const dateKey = todayDateKey()
    await seedCatalogEntry(dateKey) // 120 kcal / 4 g protein
    await json('POST', '/foodscan/confirm', confirmBody({ dateKey })) // +660 kcal / +23 g protein

    // 1. Diet summary (Dashboard, Diet/Protein pages, History, Night Summary)
    const diet = await json('GET', `/foodlogs/${dateKey}`)
    assert.equal(diet.body.totals.calories, 780)
    assert.equal(diet.body.totals.protein, 27)
    assert.equal(diet.body.entries.length, 3)
    assert.equal(diet.body.meals.Lunch.length, 2)
    assert.equal(diet.body.meals.Breakfast.length, 1)

    // 2. Progress / nutrition history
    const progress = await json('GET', '/progress/history?range=7d')
    const today = progress.body.days.find((day) => day.dateKey === dateKey)
    assert.equal(today.calories, 780)
    assert.equal(today.protein, 27)

    // 3. Daily checklist protein goal
    const checklist = await json('GET', `/checklist/${dateKey}`)
    assert.equal(checklist.body.proteinConsumed, 27)

    // 4. Challenges
    const challenges = await json('GET', `/challenges/today?date=${dateKey}`)
    const protein = challenges.body.challenges.find((c) => c.id === 'daily-protein')
    const calories = challenges.body.challenges.find((c) => c.id === 'daily-calories')
    assert.equal(protein.progress, 27)
    assert.equal(calories.progress, 780)
  })

  test('deleting a scanned item from the food log updates totals and the scan record', async () => {
    const dateKey = todayDateKey()
    await seedCatalogEntry(dateKey)
    const { body } = await json('POST', '/foodscan/confirm', confirmBody({ dateKey }))
    const paneerId = body.entry.items[1].dietEntryId

    assert.equal((await json('DELETE', `/foodlogs/${paneerId}`)).status, 204)

    const diet = await json('GET', `/foodlogs/${dateKey}`)
    assert.equal(diet.body.totals.calories, 480) // 120 + 360
    assert.equal(diet.body.totals.protein, 13) // 4 + 9

    const record = await ScannedFoodEntry.findOne({ clientId: body.entry.clientId }).lean()
    assert.equal(record.items[0].removedAt, null)
    assert.ok(record.items[1].removedAt instanceof Date)

    // Deleting a normal catalog entry still works and does not touch scans.
    const idli = diet.body.meals.Breakfast[0]
    assert.equal((await json('DELETE', `/foodlogs/${idli._id}`)).status, 204)
    assert.equal((await json('GET', `/foodlogs/${dateKey}`)).body.totals.calories, 360)

    // A re-sent confirmation for the same scan must not resurrect deleted items.
    const retry = await json('POST', '/foodscan/confirm', confirmBody({ dateKey, clientId: body.entry.clientId }))
    assert.equal(retry.body.duplicate, true)
    assert.equal(await DietEntry.countDocuments({ dateKey }), 1)
  })

  test('existing quantity edit works on a scanned row', async () => {
    const dateKey = todayDateKey()
    const { body } = await json('POST', '/foodscan/confirm', confirmBody({ dateKey }))
    const chapathiId = body.entry.items[0].dietEntryId
    const edit = await json('PUT', `/foodlogs/${chapathiId}`, { quantityAmount: 2 })
    assert.equal(edit.status, 200)
    assert.equal(edit.body.nutrition.calories, 720)
    assert.equal((await json('GET', `/foodlogs/${dateKey}`)).body.totals.calories, 1020)
  })
})
