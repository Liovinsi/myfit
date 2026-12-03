// Regression test: a workout is saved against the weekday tab the user
// selected (and the selected date), not the date's own weekday.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const MONDAY = '2026-11-30'
const plan = [
  { day: 'Monday', workoutName: 'Legs', cardioDuration: 30, exercises: [{ name: 'Leg Press', sets: 3, reps: '15' }] },
  {
    day: 'Tuesday',
    workoutName: 'Back + Biceps',
    cardioDuration: 30,
    exercises: [
      { name: 'Lat Pulldown', sets: 3, reps: '12' },
      { name: 'Seated Row', sets: 3, reps: '12' }
    ]
  },
  { day: 'Sunday', workoutName: 'Rest', exercises: [] }
]

let storedCompletion = null

vi.mock('../lib/api.js', () => ({
  getTodayKey: () => MONDAY,
  api: {
    getWorkouts: vi.fn(async () => plan),
    getWorkoutCompletion: vi.fn(async () => ({ completion: storedCompletion, completed: Boolean(storedCompletion?.completed) })),
    completeWorkout: vi.fn(async ({ dateKey, day }) => {
      const workout = plan.find((item) => item.day === day)
      storedCompletion = { dateKey, day, workoutName: workout.workoutName, completed: true, completedExercises: [] }
      return { completion: storedCompletion, completed: true }
    }),
    saveWorkoutProgress: vi.fn(async ({ dateKey, day, completedExercises }) => {
      const workout = plan.find((item) => item.day === day)
      storedCompletion = { dateKey, day, workoutName: workout.workoutName, completed: false, completedExercises }
      return { completion: storedCompletion, completed: false }
    })
  }
}))

const { api } = await import('../lib/api.js')
const { default: Workout } = await import('./Workout.jsx')

async function renderWorkout() {
  render(
    <MemoryRouter>
      <Workout />
    </MemoryRouter>
  )
  await screen.findByRole('navigation', { name: 'Workout days' })
}

function selectTab(day) {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Workout days' })).getByRole('button', { name: day }))
}

beforeEach(() => {
  storedCompletion = null
  vi.clearAllMocks()
})

afterEach(cleanup)

describe('Workout tab vs date (issue 2)', () => {
  test('Complete Workout on the Tuesday tab sends day "Tuesday" for the selected Monday date', async () => {
    await renderWorkout()
    selectTab('Tuesday')

    fireEvent.click(screen.getByRole('button', { name: 'Complete Workout' }))

    await waitFor(() => expect(api.completeWorkout).toHaveBeenCalledWith({ dateKey: MONDAY, day: 'Tuesday' }))
    expect(await screen.findByRole('button', { name: 'Workout Completed' })).toBeTruthy()
  })

  test('ticking an exercise on the Tuesday tab saves it with day "Tuesday"', async () => {
    await renderWorkout()
    selectTab('Tuesday')

    fireEvent.click(screen.getAllByRole('checkbox')[0])

    await waitFor(() => expect(api.saveWorkoutProgress).toHaveBeenCalled())
    const [{ dateKey, day, completedExercises }] = api.saveWorkoutProgress.mock.calls[0]
    expect(dateKey).toBe(MONDAY)
    expect(day).toBe('Tuesday')
    expect(completedExercises).toContain('Lat Pulldown')
  })

  test('a Monday completion is not shown as completed on the Tuesday tab', async () => {
    storedCompletion = { dateKey: MONDAY, day: 'Monday', workoutName: 'Legs', completed: true, completedExercises: [] }
    await renderWorkout()

    expect(screen.getByRole('button', { name: 'Workout Completed' })).toBeTruthy()

    selectTab('Tuesday')

    expect(screen.queryByRole('button', { name: 'Workout Completed' })).toBeNull()
    expect(screen.getByText(/Monday - Legs is already completed for 2026-11-30/)).toBeTruthy()
  })
})
