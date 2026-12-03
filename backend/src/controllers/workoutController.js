import { getWorkoutByDay, workoutPlan } from '../data/workoutPlan.js'
import WorkoutCompletion from '../models/WorkoutCompletion.js'
import { dateKeyFromRequest, todayDateKey } from '../utils/nutrition.js'

function weekdayFromDateKey(dateKey) {
  const [year, month, day] = String(dateKey || '').split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))

  if (Number.isNaN(date.getTime())) {
    return null
  }

  return date.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
}

const WORKOUT_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// The workout to save for a date: the weekday the user selected (`day`), or,
// when none is sent, the date's own weekday. One workout is stored per date.
function resolveWorkout(dateKey, requestedDay) {
  if (requestedDay !== undefined && requestedDay !== null) {
    if (!WORKOUT_DAYS.includes(requestedDay)) {
      return { error: 'day must be a workout day (Monday to Saturday)' }
    }

    return { workout: getWorkoutByDay(requestedDay) }
  }

  const workout = getWorkoutByDay(weekdayFromDateKey(dateKey))

  if (!workout) {
    return { error: 'No workout is scheduled for this date' }
  }

  if (workout.day === 'Sunday') {
    return { error: 'Sunday is a rest day' }
  }

  return { workout }
}

function alreadyCompletedResponse(res, existing, dateKey) {
  return res.status(409).json({
    code: 'WORKOUT_ALREADY_COMPLETED',
    message: `${existing.day} - ${existing.workoutName} is already completed for ${dateKey}.`,
    completion: existing
  })
}

async function completionForDate(dateKey) {
  return WorkoutCompletion.findOne({ dateKey }).lean()
}

export async function getWorkouts(req, res, next) {
  try {
    res.json(workoutPlan)
  } catch (error) {
    next(error)
  }
}

export async function getWorkout(req, res, next) {
  try {
    const workout = getWorkoutByDay(req.params.day)

    if (!workout) {
      return res.status(404).json({ message: 'Workout day not found' })
    }

    res.json(workout)
  } catch (error) {
    next(error)
  }
}

export async function getTodayWorkout(req, res, next) {
  try {
    const dateKey = dateKeyFromRequest(req)
    const day = weekdayFromDateKey(dateKey)
    const workout = getWorkoutByDay(day)
    const completion = await completionForDate(dateKey)

    res.json({
      dateKey,
      workout,
      completion,
      completed: Boolean(completion?.completed)
    })
  } catch (error) {
    next(error)
  }
}

export async function getWorkoutCompletion(req, res, next) {
  try {
    const dateKey = req.params.dateKey || todayDateKey()
    const completion = await completionForDate(dateKey)

    res.json({
      dateKey,
      completion,
      completed: Boolean(completion?.completed)
    })
  } catch (error) {
    next(error)
  }
}

export async function completeWorkout(req, res, next) {
  const dateKey = req.body.dateKey || todayDateKey()

  try {
    const { workout, error } = resolveWorkout(dateKey, req.body.day)

    if (error) {
      return res.status(400).json({ message: error })
    }

    const existing = await WorkoutCompletion.findOne({ dateKey }).lean()

    if (existing?.completed) {
      if (existing.day !== workout.day) {
        return alreadyCompletedResponse(res, existing, dateKey)
      }

      return res.json({
        completion: existing,
        completed: true,
        created: false,
        coinsAwarded: 0
      })
    }

    const setFields = {
      day: workout.day,
      workoutName: workout.workoutName,
      completed: true,
      completedAt: new Date()
    }

    // In-progress ticks for a different workout don't belong to this one.
    if (existing && existing.day !== workout.day) {
      setFields.completedExercises = []
    }

    const completion = await WorkoutCompletion.findOneAndUpdate(
      { dateKey },
      {
        $set: setFields,
        $setOnInsert: { dateKey }
      },
      { new: true, upsert: true, runValidators: true }
    ).lean()

    res.status(existing ? 200 : 201).json({
      completion,
      completed: true,
      created: !existing,
      coinsAwarded: 0
    })
  } catch (error) {
    if (error.code === 11000) {
      const completion = await WorkoutCompletion.findOne({ dateKey }).lean()
      return res.json({
        completion,
        completed: true,
        created: false,
        coinsAwarded: 0
      })
    }

    next(error)
  }
}

export async function saveWorkoutProgress(req, res, next) {
  try {
    const dateKey = req.body.dateKey || todayDateKey()
    const { workout, error } = resolveWorkout(dateKey, req.body.day)

    if (error) {
      return res.status(400).json({ message: error })
    }

    const validExerciseNames = new Set(workout.exercises.map((exercise) => exercise.name))
    const hasCompletedExercises = Array.isArray(req.body.completedExercises)
    const hasCardioCompleted = typeof req.body.cardioCompleted === 'boolean'

    if (!hasCompletedExercises && !hasCardioCompleted) {
      return res.status(400).json({ message: 'completedExercises or cardioCompleted is required' })
    }

    const existing = await WorkoutCompletion.findOne({ dateKey }).lean()

    if (existing?.completed && existing.day !== workout.day) {
      return alreadyCompletedResponse(res, existing, dateKey)
    }

    const setFields = {}

    if (hasCompletedExercises) {
      setFields.completedExercises = [
        ...new Set(req.body.completedExercises.filter((name) => validExerciseNames.has(name)))
      ]
    }

    if (hasCardioCompleted) {
      setFields.cardioCompleted = req.body.cardioCompleted
    }

    // Switching this date's in-progress workout to another weekday: the
    // previous workout's ticks don't apply to the new one.
    if (existing && existing.day !== workout.day) {
      setFields.day = workout.day
      setFields.workoutName = workout.workoutName
      setFields.completedExercises = setFields.completedExercises || []
    }

    const setOnInsert = { dateKey, day: workout.day, workoutName: workout.workoutName, completed: false }

    for (const field of Object.keys(setFields)) {
      delete setOnInsert[field]
    }

    const completion = await WorkoutCompletion.findOneAndUpdate(
      { dateKey },
      { $set: setFields, $setOnInsert: setOnInsert },
      { new: true, upsert: true, runValidators: true }
    ).lean()

    res.json({
      completion,
      completed: Boolean(completion?.completed)
    })
  } catch (error) {
    next(error)
  }
}
