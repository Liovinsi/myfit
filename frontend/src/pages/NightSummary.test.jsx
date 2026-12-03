// Regression test for B3: clearing or corrupting the Night Summary date must
// not crash the app or send requests with a bad date.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({
  getTodayKey: () => '2026-12-03',
  api: {
    getTodayDiet: vi.fn(async () => ({ totals: { calories: 1200, protein: 60 } })),
    getDailyStats: vi.fn(async () => ({ caloriesBurned: 300, waterMl: 2500 })),
    getWorkoutCompletion: vi.fn(async () => ({ completed: true, completion: { cardioCompleted: false } })),
    getWeightEntry: vi.fn(async () => ({ entry: { weightKg: 70 } }))
  }
}))

const { api } = await import('../lib/api.js')
const { default: NightSummary } = await import('./NightSummary.jsx')

function requestedDates() {
  return api.getTodayDiet.mock.calls.map(([dateKey]) => dateKey)
}

async function renderLoaded() {
  render(<NightSummary />)
  return screen.findByLabelText('Date')
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(cleanup)

describe('Night Summary date handling (B3)', () => {
  test('loads the selected day and the day before', async () => {
    const input = await renderLoaded()

    expect(input.value).toBe('2026-12-03')
    expect(requestedDates()).toEqual(['2026-12-03', '2026-12-02'])
  })

  test('clearing the date does not crash and keeps the last valid date', async () => {
    const input = await renderLoaded()
    vi.clearAllMocks()

    fireEvent.change(input, { target: { value: '' } })

    expect(screen.getByText('How Today Went')).toBeTruthy()
    expect(screen.getByLabelText('Date').value).toBe('2026-12-03')
    expect(api.getTodayDiet).not.toHaveBeenCalled()
  })

  test('an impossible date is ignored; a valid change still works, across month/year ends', async () => {
    const input = await renderLoaded()

    fireEvent.change(input, { target: { value: '2026-02-31' } })
    expect(screen.getByLabelText('Date').value).toBe('2026-12-03')

    vi.clearAllMocks()
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-01-01' } })

    await waitFor(() => expect(requestedDates()).toEqual(['2026-01-01', '2025-12-31']))
    expect((await screen.findByLabelText('Date')).value).toBe('2026-01-01')
    for (const dateKey of requestedDates()) {
      expect(dateKey).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })
})
