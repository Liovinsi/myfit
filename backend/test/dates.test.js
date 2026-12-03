// Regression tests for:
//  1. India-time day boundaries on a UTC server (Render).
//  2. Workout completion saved against the selected weekday + date.
//  7. Strict real-calendar-date validation on every date-taking API.
// In-memory MongoDB only.
process.env.TZ = 'UTC' // Render's default; the app must not depend on it.

import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, mock, test } from 'node:test'
import express from 'express'
import { MongoMemoryServer } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import { workoutPlan } from '../src/data/workoutPlan.js'
import DailyStats from '../src/models/DailyStats.js'
import HundredDaysEntry from '../src/models/HundredDaysEntry.js'
import HundredDaysSettings from '../src/models/HundredDaysSettings.js'
import WorkoutCompletion from '../src/models/WorkoutCompletion.js'
import challengeRoutes from '../src/routes/challengeRoutes.js'
import checklistRoutes from '../src/routes/checklistRoutes.js'
import dailyStatsRoutes from '../src/routes/dailyStatsRoutes.js'
import dietRoutes from '../src/routes/dietRoutes.js'
import hundredDaysRoutes from '../src/routes/hundredDaysRoutes.js'
import progressRoutes from '../src/routes/progressRoutes.js'
import rewardRoutes from '../src/routes/rewardRoutes.js'
import routineRoutes from '../src/routes/routineRoutes.js'
import waterLogRoutes from '../src/routes/waterLogRoutes.js'
import weightRoutes from '../src/routes/weightRoutes.js'
import workoutRoutes from '../src/routes/workoutRoutes.js'
import { validateConfirmPayload } from '../src/utils/foodScanValidation.js'
import { todayDateKey } from '../src/utils/nutrition.js'

let mongo
let server
let baseUrl

function createApp() {
  const app = express()
  app.use(express.json())
  app.use('/api/foodlogs', dietRoutes)
  app.use('/api/workouts', workoutRoutes)
  app.use('/api/dailystats', dailyStatsRoutes)
  app.use('/api/waterlogs', waterLogRoutes)
  app.use('/api/weights', weightRoutes)
  app.use('/api/challenges', challengeRoutes)
  app.use('/api/progress', progressRoutes)
  app.use('/api/rewards', rewardRoutes)
  app.use('/api/routine', routineRoutes)
  app.use('/api/checklist', checklistRoutes)
  app.use('/api/hundred-days', hundredDaysRoutes)
  // Same error mapping as server.js
  app.use((error, _req, res, _next) => {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message })
    if (error.name === 'CastError') return res.status(400).json({ message: 'Invalid ID' })
    res.status(500).json({ message: error.message })
  })
  return app
}

async function call(method, path, body) {
  const response = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const text = await response.text()
  let data = text
  try {
    data = JSON.parse(text)
  } catch {
    // keep text
  }
  return { status: response.status, body: data }
}

const workoutFor = (day) => workoutPlan.find((workout) => workout.day === day)
const MONDAY = '2026-11-30'
const SUNDAY = '2026-12-06'

before(async () => {
  mongo = await MongoMemoryServer.create()
  await mongoose.connect(mongo.getUri('myfit_dates_test'))
  await WorkoutCompletion.init()
  server = await new Promise((resolve) => {
    const s = createApp().listen(0, '127.0.0.1', () => resolve(s))
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve) => server.close(resolve))
  await mongoose.disconnect()
  await mongo.stop()
})

beforeEach(async () => {
  await Promise.all([
    WorkoutCompletion.deleteMany({}),
    DailyStats.deleteMany({}),
    HundredDaysEntry.deleteMany({}),
    HundredDaysSettings.deleteMany({})
  ])
})

describe('1. India-time day boundary on a UTC server', () => {
  test('todayDateKey() follows Asia/Kolkata, not the server clock', () => {
    assert.equal(process.env.TZ, 'UTC')
    // 02:00 IST on 4 Dec is still 3 Dec in UTC.
    assert.equal(todayDateKey(new Date('2026-12-03T20:30:00Z')), '2026-12-04')
    // Exactly at IST midnight.
    assert.equal(todayDateKey(new Date('2026-12-03T18:29:59Z')), '2026-12-03')
    assert.equal(todayDateKey(new Date('2026-12-03T18:30:00Z')), '2026-12-04')
    // Year boundary.
    assert.equal(todayDateKey(new Date('2026-12-31T19:00:00Z')), '2027-01-01')
  })

  test('progress history and server-default "today" end on the India date after IST midnight', async () => {
    mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T20:30:00Z') })
    try {
      const progress = await call('GET', '/progress/history?range=7d')
      assert.equal(progress.status, 200)
      assert.equal(progress.body.endDateKey ?? progress.body.days.at(-1).dateKey, '2026-12-04')

      const stats = await call('POST', '/dailystats', { steps: 1234 })
      assert.equal(stats.status, 200)
      assert.equal(stats.body.dateKey, '2026-12-04')

      const hundred = await call('GET', '/hundred-days')
      assert.equal(hundred.status, 200)
      assert.equal(hundred.body.startDateKey, '2026-12-04')
    } finally {
      mock.timers.reset()
    }
  })
})

describe('2. Workout saved against the selected weekday and date', () => {
  test('completing Tuesday\'s workout on a Monday date saves Tuesday', async () => {
    const tuesday = workoutFor('Tuesday')
    const result = await call('POST', '/workouts/complete', { dateKey: MONDAY, day: 'Tuesday' })

    assert.ok([200, 201].includes(result.status), JSON.stringify(result.body))
    assert.equal(result.body.completion.dateKey, MONDAY)
    assert.equal(result.body.completion.day, 'Tuesday')
    assert.equal(result.body.completion.workoutName, tuesday.workoutName)
  })

  test('ticking Tuesday exercises on a Monday date keeps them (not dropped)', async () => {
    const tuesdayExercises = workoutFor('Tuesday').exercises.slice(0, 2).map((exercise) => exercise.name)
    const result = await call('PATCH', '/workouts/progress', {
      dateKey: MONDAY,
      day: 'Tuesday',
      completedExercises: tuesdayExercises
    })

    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(result.body.completion.day, 'Tuesday')
    assert.deepEqual(result.body.completion.completedExercises, tuesdayExercises)
  })

  test('switching the in-progress workout for a date replaces the other day\'s ticks', async () => {
    const monday = workoutFor('Monday').exercises[0].name
    const tuesday = workoutFor('Tuesday').exercises[0].name
    await call('PATCH', '/workouts/progress', { dateKey: MONDAY, day: 'Monday', completedExercises: [monday] })

    const result = await call('PATCH', '/workouts/progress', { dateKey: MONDAY, day: 'Tuesday', completedExercises: [tuesday] })

    assert.equal(result.status, 200)
    assert.equal(result.body.completion.day, 'Tuesday')
    assert.deepEqual(result.body.completion.completedExercises, [tuesday])
  })

  test('a date that already has a completed workout cannot be overwritten by another day', async () => {
    await call('POST', '/workouts/complete', { dateKey: MONDAY, day: 'Monday' })

    const other = await call('POST', '/workouts/complete', { dateKey: MONDAY, day: 'Tuesday' })
    assert.equal(other.status, 409)
    const progress = await call('PATCH', '/workouts/progress', {
      dateKey: MONDAY,
      day: 'Tuesday',
      completedExercises: [workoutFor('Tuesday').exercises[0].name]
    })
    assert.equal(progress.status, 409)

    const same = await call('POST', '/workouts/complete', { dateKey: MONDAY, day: 'Monday' })
    assert.equal(same.status, 200)
    assert.equal((await WorkoutCompletion.findOne({ dateKey: MONDAY }).lean()).day, 'Monday')
  })

  test('a workout can be logged on a Sunday date when a weekday is chosen; invalid days are rejected', async () => {
    const sunday = await call('POST', '/workouts/complete', { dateKey: SUNDAY, day: 'Saturday' })
    assert.ok([200, 201].includes(sunday.status), JSON.stringify(sunday.body))
    assert.equal(sunday.body.completion.day, 'Saturday')

    assert.equal((await call('POST', '/workouts/complete', { dateKey: MONDAY, day: 'Sunday' })).status, 400)
    assert.equal((await call('POST', '/workouts/complete', { dateKey: MONDAY, day: 'Funday' })).status, 400)
  })

  test('without a day, the date\'s own weekday is used (backward compatible)', async () => {
    const result = await call('POST', '/workouts/complete', { dateKey: MONDAY })
    assert.equal(result.body.completion.day, 'Monday')
    assert.equal((await call('POST', '/workouts/complete', { dateKey: SUNDAY })).status, 400)
  })
})

describe('7. Strict real-calendar-date validation', () => {
  const BAD_DATES = ['2026-02-31', '2026-13-01', '2026-00-10', 'bad', '2026-1-5']
  const requests = (bad) => [
    ['GET', `/foodlogs/${bad}`],
    ['POST', '/foodlogs', { dateKey: bad, meal: 'Lunch', foodIds: ['64b000000000000000000000'] }],
    ['GET', `/dailystats/${bad}`],
    ['GET', `/dailystats/suggested-burn/${bad}`],
    ['POST', '/dailystats', { dateKey: bad, steps: 10 }],
    ['GET', `/checklist/${bad}`],
    ['PATCH', '/checklist', { dateKey: bad, dietFollowed: true }],
    ['GET', `/routine/${bad}`],
    ['PATCH', '/routine', { dateKey: bad, completedItems: [] }],
    ['POST', '/routine/extra', { dateKey: bad, category: 'Food', name: 'x' }],
    ['GET', `/rewards/${bad}`],
    ['GET', `/weights/${bad}`],
    ['POST', '/weights', { dateKey: bad, weightKg: 70 }],
    ['GET', `/workouts/completion/${bad}`],
    ['GET', `/workouts/today?date=${bad}`],
    ['POST', '/workouts/complete', { dateKey: bad }],
    ['PATCH', '/workouts/progress', { dateKey: bad, cardioCompleted: true }],
    ['GET', `/challenges/today?date=${bad}`],
    ['GET', `/challenges/weekly?date=${bad}`],
    ['GET', `/waterlogs/${bad}`],
    ['POST', '/waterlogs', { clientId: 'client-12345', dateKey: bad, amountMl: 250 }]
  ]

  for (const bad of BAD_DATES) {
    test(`every date API rejects "${bad}" with 400`, async () => {
      const accepted = []
      for (const [method, path, body] of requests(encodeURIComponent(bad) === bad ? bad : encodeURIComponent(bad))) {
        const result = await call(method, path, body && { ...body, dateKey: bad })
        if (result.status !== 400) accepted.push(`${method} ${path} -> ${result.status}`)
      }
      assert.deepEqual(accepted, [])
    })
  }

  test('an empty dateKey in a body is rejected, not silently replaced by today', async () => {
    const result = await call('POST', '/dailystats', { dateKey: '', steps: 10 })
    assert.equal(result.status, 400)
    assert.equal(await DailyStats.countDocuments(), 0)
  })

  test('real dates, including a leap day, are still accepted', async () => {
    assert.equal((await call('GET', '/dailystats/2024-02-29')).status, 200)
    assert.equal((await call('POST', '/dailystats', { dateKey: '2024-02-29', steps: 5 })).status, 200)
    assert.equal((await call('GET', '/checklist/2026-12-03')).status, 200)
    assert.equal((await call('GET', '/challenges/today?date=2026-12-03')).status, 200)
  })

  test('100-days reset validates startDateKey BEFORE deleting anything', async () => {
    await HundredDaysSettings.create({ startDateKey: '2026-11-01' })
    await HundredDaysEntry.create({ dayNumber: 1, dateKey: '2026-11-01', completed: true }).catch(() => {})
    const settingsBefore = await HundredDaysSettings.countDocuments()

    const result = await call('POST', '/hundred-days/reset', { startDateKey: '2026-02-31' })

    assert.equal(result.status, 400)
    assert.equal(await HundredDaysSettings.countDocuments(), settingsBefore)
  })

  test('food-scan confirm rejects an impossible date', () => {
    const { error } = validateConfirmPayload({
      clientId: 'client-12345',
      dateKey: '2026-02-31',
      meal: 'Lunch',
      items: [{ name: 'Rice', portion: '1 cup', calories: 200, protein: 4, carbs: 44, fat: 0.4 }]
    })
    assert.match(error, /dateKey/)
  })
})
