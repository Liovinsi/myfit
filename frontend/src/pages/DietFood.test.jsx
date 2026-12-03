// Diet Library food search (issue 8).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const food = (id, name, category) => ({
  _id: id,
  name,
  category,
  defaultQuantity: { amount: 1, unit: 'serving' },
  nutrition: { calories: 100, protein: 5, fiber: 1, carbs: 10, fat: 2 },
  notes: 'Editable starter value.'
})

const FOODS = [
  food('1', 'Chapathi', 'Meal'),
  food('2', 'Ragi Chapathi', 'Dinner'),
  food('3', 'Medium Dosa', 'Breakfast'),
  food('4', 'Oats', 'Breakfast')
]

vi.mock('../lib/api.js', () => ({
  getTodayKey: () => '2026-12-03',
  resolveAssetUrl: (path) => path,
  api: new Proxy(
    {},
    {
      get: (_target, name) =>
        name === 'getFoods'
          ? async () => FOODS
          : async () => ({ entries: [], meals: {}, totals: {}, afreshCount: 0, steps: 0, waterMl: 0 })
    }
  )
}))

const { default: DietFood } = await import('./DietFood.jsx')

async function renderLibrary() {
  render(
    <MemoryRouter>
      <DietFood />
    </MemoryRouter>
  )
  return screen.findByRole('searchbox', { name: /search foods/i })
}

const visibleFoodNames = () =>
  FOODS.map((item) => item.name).filter((name) => screen.queryByRole('heading', { name, level: 3 }))

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('Diet Library search', () => {
  test('typing filters the food cards by name', async () => {
    const search = await renderLibrary()
    expect(visibleFoodNames()).toEqual(['Chapathi', 'Ragi Chapathi', 'Medium Dosa', 'Oats'])

    fireEvent.change(search, { target: { value: 'chapathi' } })

    expect(visibleFoodNames()).toEqual(['Chapathi', 'Ragi Chapathi'])
    expect(screen.getByText(/Showing 2 of 4 foods/)).toBeTruthy()
  })

  test('no match shows a message with a clear button that restores the list', async () => {
    const search = await renderLibrary()
    fireEvent.change(search, { target: { value: 'pizza' } })

    expect(visibleFoodNames()).toEqual([])
    const empty = screen.getByText(/No foods match "pizza"/).closest('div')
    fireEvent.click(within(empty.parentElement).getByRole('button', { name: /clear search/i }))

    expect(visibleFoodNames()).toHaveLength(4)
    expect(screen.getByRole('searchbox', { name: /search foods/i }).value).toBe('')
  })

  test('foods ticked before searching stay selected while hidden', async () => {
    const search = await renderLibrary()
    fireEvent.click(screen.getAllByRole('checkbox')[3]) // Oats
    expect(screen.getByText('Selected today: 1 foods')).toBeTruthy()

    fireEvent.change(search, { target: { value: 'dosa' } })

    expect(visibleFoodNames()).toEqual(['Medium Dosa'])
    expect(screen.getByText('Selected today: 1 foods')).toBeTruthy()
  })
})
