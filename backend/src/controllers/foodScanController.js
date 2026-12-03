import mongoose from 'mongoose'
import { isGeminiConfigured } from '../config/gemini.js'
import DietEntry from '../models/DietEntry.js'
import ScannedFoodEntry from '../models/ScannedFoodEntry.js'
import ScanUsage from '../models/ScanUsage.js'
import { analyzeFoodImage, FoodScanError } from '../services/foodAnalysis.js'
import { computeTotals, LOW_CONFIDENCE_THRESHOLD, sniffImageType, validateConfirmPayload } from '../utils/foodScanValidation.js'

export const DAILY_SCAN_LIMIT = 5
export const SCAN_TIME_ZONE = 'Asia/Kolkata'
export const SCAN_DIET_CATEGORY = 'AI Scan (estimate)'

const indiaDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SCAN_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

// The daily scan cap resets at midnight India time, not server (UTC) time.
export function indiaDateKey(date = new Date()) {
  return indiaDateFormatter.format(date)
}

// Atomically takes one scan from today's allowance. Returns the new count, or
// null when the cap is already reached. The filter only matches while
// count < limit; once the cap is hit, the upsert collides with the existing
// day document (unique dateKey) and that duplicate-key error means "full".
async function reserveScan(dateKey, limit) {
  try {
    const usage = await ScanUsage.findOneAndUpdate(
      { dateKey, count: { $lt: limit } },
      { $inc: { count: 1 } },
      { new: true, upsert: true }
    ).lean()
    return usage.count
  } catch (error) {
    if (error.code === 11000) {
      return null
    }
    throw error
  }
}

async function refundScan(dateKey) {
  await ScanUsage.updateOne({ dateKey, count: { $gt: 0 } }, { $inc: { count: -1 } })
}

async function usedScans(dateKey) {
  const usage = await ScanUsage.findOne({ dateKey }).lean()
  return usage?.count || 0
}

// Same totals the existing diet summary computes, from the same DietEntry
// rows, so the scanner reports exactly what the Dashboard will show.
async function dietTotalsForDate(dateKey) {
  const entries = await DietEntry.find({ dateKey }).lean()
  const sum = (field) => Math.round(entries.reduce((total, entry) => total + (entry.nutrition?.[field] || 0), 0) * 10) / 10

  return {
    calories: sum('calories'),
    protein: sum('protein'),
    carbs: sum('carbs'),
    fat: sum('fat')
  }
}

function serializeEntry(entry) {
  return {
    clientId: entry.clientId,
    dateKey: entry.dateKey,
    meal: entry.meal,
    items: entry.items.map((item) => ({
      name: item.name,
      portion: item.portion,
      calories: item.calories,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      dietEntryId: item.dietEntryId ? String(item.dietEntryId) : null,
      removed: Boolean(item.removedAt)
    })),
    totals: entry.totals,
    createdAt: entry.createdAt
  }
}

function sendScanError(res, error) {
  return res.status(error.status).json({ code: error.code, message: error.message })
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Dependencies are injectable so tests can use a mocked Gemini call.
export function createFoodScanController({
  analyze = analyzeFoodImage,
  isConfigured = isGeminiConfigured,
  dailyLimit = DAILY_SCAN_LIMIT
} = {}) {
  async function getUsage(_req, res, next) {
    try {
      const dateKey = indiaDateKey()
      const used = await usedScans(dateKey)
      res.json({
        dateKey,
        timeZone: SCAN_TIME_ZONE,
        limit: dailyLimit,
        used,
        remaining: Math.max(0, dailyLimit - used),
        configured: isConfigured()
      })
    } catch (error) {
      next(error)
    }
  }

  async function analyzePhoto(req, res, next) {
    const file = req.file

    try {
      if (!file?.buffer?.length) {
        return res.status(400).json({ code: 'IMAGE_REQUIRED', message: 'Please choose a food photo to analyse.' })
      }

      const detectedType = sniffImageType(file.buffer)

      if (!detectedType) {
        return res.status(415).json({ code: 'INVALID_IMAGE', message: 'Only JPEG, PNG or WebP photos are supported.' })
      }

      if (!isConfigured()) {
        return sendScanError(res, new FoodScanError(503, 'AI_NOT_CONFIGURED', 'The AI food scanner is not configured on the server yet.'))
      }

      const dateKey = indiaDateKey()
      const used = await reserveScan(dateKey, dailyLimit)

      if (used === null) {
        return res.status(429).json({
          code: 'DAILY_LIMIT_REACHED',
          message: `You have used all ${dailyLimit} AI scans for today. The limit resets at midnight India time. You can still add food manually.`,
          scansRemaining: 0
        })
      }

      try {
        const result = await analyze({ buffer: file.buffer, mimeType: detectedType })

        res.json({
          ...result,
          estimate: true,
          lowConfidenceThreshold: LOW_CONFIDENCE_THRESHOLD,
          scansRemaining: Math.max(0, dailyLimit - used)
        })
      } catch (error) {
        if (!(error instanceof FoodScanError)) {
          await refundScan(dateKey)
          throw error
        }

        if (error.refundScan) {
          await refundScan(dateKey)
        }

        return sendScanError(res, error)
      }
    } catch (error) {
      next(error)
    } finally {
      // Drop the only reference to the image bytes as soon as we are done.
      if (file) {
        file.buffer = null
      }
    }
  }

  async function confirmScan(req, res, next) {
    const { payload, error: validationError } = validateConfirmPayload(req.body)

    if (validationError) {
      return res.status(400).json({ code: 'INVALID_CONFIRMATION', message: validationError })
    }

    const { clientId, dateKey, meal, items } = payload
    let scanned

    try {
      try {
        scanned = await ScannedFoodEntry.create({
          clientId,
          dateKey,
          meal,
          items,
          totals: computeTotals(items),
          status: 'saving'
        })
      } catch (error) {
        if (error.code !== 11000) {
          throw error
        }

        // Duplicate clientId: a retry or double tap. Never save twice; wait
        // briefly if the first request is still writing its food log rows.
        for (let attempt = 0; attempt < 30; attempt += 1) {
          const existing = await ScannedFoodEntry.findOne({ clientId }).lean()

          if (existing?.status === 'saved') {
            return res.status(200).json({
              duplicate: true,
              entry: serializeEntry(existing),
              totals: await dietTotalsForDate(existing.dateKey)
            })
          }

          if (!existing) {
            break
          }

          await wait(100)
        }

        return res.status(409).json({ code: 'SAVE_IN_PROGRESS', message: 'This scan is already being saved.' })
      }

      const dietDocs = items.map((item) => {
        const nutrition = {
          calories: item.calories,
          protein: item.protein,
          fiber: 0,
          carbs: item.carbs,
          fat: item.fat,
          sugar: 0,
          caffeine: 0
        }

        return {
          dateKey,
          meal,
          // Same approach as Daily Routine extras: scanned foods are not in
          // the Food catalog, so a throwaway id satisfies the required ref
          // and foodSnapshot drives display and totals.
          food: new mongoose.Types.ObjectId(),
          foodSnapshot: {
            name: item.name,
            category: SCAN_DIET_CATEGORY,
            defaultQuantity: { amount: 1, unit: item.portion },
            nutrition
          },
          quantity: { amount: 1, unit: item.portion },
          nutrition
        }
      })

      let createdDietEntries = []

      try {
        createdDietEntries = await DietEntry.insertMany(dietDocs, { ordered: true })
      } catch (error) {
        // Roll back so a failed save leaves no partial food log rows and the
        // clientId can be retried.
        // The throwaway food ids were generated by this request, so they
        // identify exactly the rows it may have inserted.
        await DietEntry.deleteMany({ food: { $in: dietDocs.map((doc) => doc.food) } })
        await ScannedFoodEntry.deleteOne({ _id: scanned._id })
        throw error
      }

      scanned.items.forEach((item, index) => {
        item.dietEntryId = createdDietEntries[index]._id
      })
      scanned.status = 'saved'
      await scanned.save()

      res.status(201).json({
        duplicate: false,
        entry: serializeEntry(scanned),
        totals: await dietTotalsForDate(dateKey)
      })
    } catch (error) {
      next(error)
    }
  }

  return { getUsage, analyzePhoto, confirmScan }
}
