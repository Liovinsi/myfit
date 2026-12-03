// Regression test: clearing or corrupting the date field on any page must not
// crash it or send an API request with an empty/invalid date.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const TODAY = '2026-12-03'

// Generic, empty-but-well-formed responses so every page can render.
const SPECIFIC_RESPONSES = {
  getWeightHistory: () => ({ entries: [] }),
  getRoutine: () => ({
    routine: { sections: [] },
    completedItems: [],
    extraItems: [],
    completedCount: 0,
    totalCount: 0,
    completionPercent: 0
  })
}

function responseFor(name) {
  if (SPECIFIC_RESPONSES[name]) return SPECIFIC_RESPONSES[name]()
  if (/^(getFoods|getProteins|getWorkouts)$/.test(name)) return []
  return {
    entries: [],
    meals: {},
    totals: { calories: 0, protein: 0, fiber: 0, carbs: 0, fat: 0 },
    items: {},
    completedItems: [],
    extraItems: [],
    routine: [],
    challenges: [],
    days: [],
    transactions: [],
    totalCoins: 0,
    todayCoins: 0,
    history: [],
    logs: [],
    exercises: [],
    completion: null,
    completed: false,
    entry: null,
    goal: null,
    steps: 0,
    waterMl: 0,
    caloriesBurned: 0,
    afreshCount: 0
  }
}

const calls = []
const api = new Proxy(
  {},
  {
    get(target, name) {
      if (typeof name !== 'string') return undefined
      if (!target[name]) {
        target[name] = vi.fn(async (...args) => {
          calls.push({ name, args })
          return responseFor(name)
        })
      }
      return target[name]
    }
  }
)

vi.mock('../lib/api.js', () => ({
  api,
  getTodayKey: () => TODAY,
  resolveAssetUrl: (path) => path
}))

const PAGES = {
  Dashboard: () => import('./Dashboard.jsx'),
  'Diet Library (DietFood)': () => import('./DietFood.jsx'),
  'Protein (ProteinFood)': () => import('./ProteinFood.jsx'),
  Workout: () => import('./Workout.jsx'),
  'Daily Routine': () => import('./DailyRoutine.jsx'),
  'Daily Checklist': () => import('./DailyChecklist.jsx'),
  Challenges: () => import('./Challenges.jsx'),
  History: () => import('./History.jsx'),
  Weight: () => import('./Weight.jsx'),
  Coins: () => import('./Coins.jsx')
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/

function badDateArgs() {
  const bad = []
  for (const { name, args } of calls) {
    const values = args.flatMap((arg) => (arg && typeof arg === 'object' ? [arg.dateKey] : [arg]))
    for (const value of values) {
      if (typeof value === 'string' && (value === '' || /^\d{4}-/.test(value)) && !DATE_KEY.test(value)) {
        bad.push(`${name}(${JSON.stringify(value)})`)
      }
      if (value === '2026-02-31' || value === '') {
        bad.push(`${name}(${JSON.stringify(value)})`)
      }
    }
  }
  return bad
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

beforeEach(() => {
  calls.length = 0
  localStorage.clear()
})

afterEach(cleanup)

describe('date fields ignore empty and invalid dates', () => {
  test.each(Object.keys(PAGES))('%s', async (pageName) => {
    const { default: Page } = await PAGES[pageName]()
    const { container } = render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    )
    await flush()

    const input = container.querySelector('input[type="date"]')
    expect(input, 'page should render its date field').toBeTruthy()
    const valueBefore = input.value

    calls.length = 0
    fireEvent.change(input, { target: { value: '' } })
    await flush()
    fireEvent.change(container.querySelector('input[type="date"]'), { target: { value: '2026-02-31' } })
    await flush()

    // Page still rendered, date unchanged, no request with a bad date.
    const after = container.querySelector('input[type="date"]')
    expect(after).toBeTruthy()
    expect(after.value).toBe(valueBefore)
    expect(badDateArgs()).toEqual([])

    // A valid change still works.
    fireEvent.change(after, { target: { value: '2026-11-30' } })
    await flush()
    expect(container.querySelector('input[type="date"]').value).toBe('2026-11-30')
    expect(screen.queryByText(/Something went wrong/)).toBeNull()
  })
})
