import { describe, expect, test } from 'vitest'
import { filterFoods } from './foodSearch.js'

const foods = [
  { _id: '1', name: 'Chapathi', category: 'Meal', notes: 'Editable starter value.' },
  { _id: '2', name: 'Ragi Chapathi', category: 'Dinner', notes: 'Editable starter value.' },
  { _id: '3', name: 'Medium Dosa', category: 'Breakfast', notes: 'Editable starter value.' },
  { _id: '4', name: 'Madhulai / Pomegranate Juice', category: 'Drink', notes: 'No sugar' },
  { _id: '5', name: 'Oats', category: 'Breakfast' }
]

const names = (list) => list.map((food) => food.name)

describe('filterFoods', () => {
  test('empty or blank query returns every food in its original order', () => {
    expect(filterFoods(foods, '')).toBe(foods)
    expect(filterFoods(foods, '   ')).toBe(foods)
    expect(filterFoods(foods, undefined)).toBe(foods)
  })

  test('matches part of a name, ignoring case and extra spaces', () => {
    expect(names(filterFoods(foods, 'chap'))).toEqual(['Chapathi', 'Ragi Chapathi'])
    expect(names(filterFoods(foods, '  DOSA '))).toEqual(['Medium Dosa'])
  })

  test('every word must match (in any order)', () => {
    expect(names(filterFoods(foods, 'chapathi ragi'))).toEqual(['Ragi Chapathi'])
    expect(names(filterFoods(foods, 'pomegranate juice'))).toEqual(['Madhulai / Pomegranate Juice'])
  })

  test('matches the category too', () => {
    expect(names(filterFoods(foods, 'breakfast'))).toEqual(['Medium Dosa', 'Oats'])
  })

  test('does not match the shared starter notes text', () => {
    expect(filterFoods(foods, 'editable')).toEqual([])
  })

  test('no match returns an empty list; missing fields are safe', () => {
    expect(filterFoods(foods, 'pizza')).toEqual([])
    expect(filterFoods([{ _id: 'x' }, null], 'a')).toEqual([])
  })
})
