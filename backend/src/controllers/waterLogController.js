import DailyStats from '../models/DailyStats.js'
import WaterLog from '../models/WaterLog.js'

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const SOURCES = ['quick-add', 'notification', 'manual']

function parseAmount(value) {
  const amount = Math.round(Number(value))

  if (!Number.isFinite(amount) || amount < 1 || amount > 5000) {
    return null
  }

  return amount
}

function serialize(log) {
  return {
    clientId: log.clientId,
    dateKey: log.dateKey,
    amountMl: log.amountMl,
    loggedAt: log.loggedAt,
    source: log.source,
    deleted: Boolean(log.deletedAt)
  }
}

// Adjusts the day's DailyStats.waterMl by `deltaMl`, never letting it go below
// zero, and creates the DailyStats document if the day has none yet. Uses an
// aggregation-pipeline update so the clamp happens atomically in MongoDB.
async function applyWaterDelta(dateKey, deltaMl) {
  if (!deltaMl) {
    return DailyStats.findOne({ dateKey }).lean()
  }

  return DailyStats.findOneAndUpdate(
    { dateKey },
    [
      {
        $set: {
          dateKey,
          steps: { $ifNull: ['$steps', 0] },
          caloriesBurned: { $ifNull: ['$caloriesBurned', 0] },
          afreshCount: { $ifNull: ['$afreshCount', 0] },
          waterMl: { $max: [0, { $add: [{ $ifNull: ['$waterMl', 0] }, deltaMl] }] },
          createdAt: { $ifNull: ['$createdAt', '$$NOW'] },
          updatedAt: '$$NOW'
        }
      }
    ],
    { new: true, upsert: true }
  ).lean()
}

export async function getWaterLogs(req, res, next) {
  try {
    const { dateKey } = req.params

    if (!DATE_KEY_PATTERN.test(dateKey)) {
      return res.status(400).json({ message: 'dateKey must be YYYY-MM-DD' })
    }

    const logs = await WaterLog.find({ dateKey, deletedAt: null }).sort({ loggedAt: 1 }).lean()
    res.json({ dateKey, logs: logs.map(serialize) })
  } catch (error) {
    next(error)
  }
}

// Idempotent create: posting the same clientId again returns the existing
// entry (or tombstone) without touching the daily total a second time.
export async function createWaterLog(req, res, next) {
  try {
    const clientId = String(req.body.clientId || '').trim()
    const dateKey = String(req.body.dateKey || '')
    const amountMl = parseAmount(req.body.amountMl)
    const source = SOURCES.includes(req.body.source) ? req.body.source : 'quick-add'
    const loggedAt = req.body.loggedAt ? new Date(req.body.loggedAt) : new Date()

    if (!clientId || clientId.length > 120) {
      return res.status(400).json({ message: 'clientId is required' })
    }

    if (!DATE_KEY_PATTERN.test(dateKey)) {
      return res.status(400).json({ message: 'dateKey must be YYYY-MM-DD' })
    }

    if (amountMl === null) {
      return res.status(400).json({ message: 'amountMl must be between 1 and 5000' })
    }

    const existing = await WaterLog.findOne({ clientId }).lean()

    if (existing) {
      return res.status(200).json({ log: serialize(existing), duplicate: true })
    }

    let created

    try {
      created = await WaterLog.create({
        clientId,
        dateKey,
        amountMl,
        source,
        loggedAt: Number.isNaN(loggedAt.getTime()) ? new Date() : loggedAt
      })
    } catch (error) {
      if (error.code === 11000) {
        // Lost a race with a concurrent identical request; that one applied the delta.
        const winner = await WaterLog.findOne({ clientId }).lean()
        return res.status(200).json({ log: serialize(winner), duplicate: true })
      }

      throw error
    }

    const stats = await applyWaterDelta(dateKey, amountMl)
    res.status(201).json({ log: serialize(created), stats })
  } catch (error) {
    next(error)
  }
}

export async function updateWaterLog(req, res, next) {
  try {
    const amountMl = parseAmount(req.body.amountMl)

    if (amountMl === null) {
      return res.status(400).json({ message: 'amountMl must be between 1 and 5000' })
    }

    // Atomically swap the amount and read back the previous value, so two
    // concurrent edits each apply the correct delta.
    const previous = await WaterLog.findOneAndUpdate(
      { clientId: req.params.clientId, deletedAt: null },
      { $set: { amountMl } },
      { new: false }
    ).lean()

    if (!previous) {
      return res.status(404).json({ message: 'Water entry not found' })
    }

    const stats = await applyWaterDelta(previous.dateKey, amountMl - previous.amountMl)
    res.json({ log: serialize({ ...previous, amountMl }), stats })
  } catch (error) {
    next(error)
  }
}

export async function deleteWaterLog(req, res, next) {
  try {
    const previous = await WaterLog.findOneAndUpdate(
      { clientId: req.params.clientId, deletedAt: null },
      { $set: { deletedAt: new Date() } },
      { new: false }
    ).lean()

    if (!previous) {
      // Already deleted or never synced: deleting is idempotent.
      return res.status(204).end()
    }

    const stats = await applyWaterDelta(previous.dateKey, -previous.amountMl)
    res.json({ log: serialize({ ...previous, deletedAt: new Date() }), stats })
  } catch (error) {
    next(error)
  }
}
