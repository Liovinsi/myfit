import { describe, expect, test } from 'vitest'
import { addDaysToDateKey, isValidDateKey, nextDateKeyFromInput, previousDateKey } from './dateKey.js'

describe('isValidDateKey', () => {
  test.each(['2026-12-03', '2024-02-29', '2026-01-01', '2026-12-31'])('accepts real day %s', (value) => {
    expect(isValidDateKey(value)).toBe(true)
  })

  test.each([
    '',
    null,
    undefined,
    'garbage',
    '2026-13-01',
    '2026-02-31',
    '2026-02-29',
    '2026-00-10',
    '2026-12-00',
    '2026-1-5',
    '0002-01-01',
    ' 2026-12-03',
    20261203
  ])('rejects %s', (value) => {
    expect(isValidDateKey(value)).toBe(false)
  })
})

describe('day arithmetic', () => {
  test('previous day across month, year and leap-day boundaries', () => {
    expect(previousDateKey('2026-12-03')).toBe('2026-12-02')
    expect(previousDateKey('2026-03-01')).toBe('2026-02-28')
    expect(previousDateKey('2024-03-01')).toBe('2024-02-29')
    expect(previousDateKey('2026-01-01')).toBe('2025-12-31')
  })

  test('addDaysToDateKey moves forward and back', () => {
    expect(addDaysToDateKey('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysToDateKey('2026-12-03', -7)).toBe('2026-11-26')
  })

  test('invalid input returns null instead of throwing', () => {
    expect(previousDateKey('')).toBeNull()
    expect(previousDateKey('2026-02-31')).toBeNull()
    expect(addDaysToDateKey(undefined, 1)).toBeNull()
  })
})

describe('nextDateKeyFromInput', () => {
  test('uses a valid new value', () => {
    expect(nextDateKeyFromInput('2026-11-30', '2026-12-03')).toBe('2026-11-30')
  })

  test('keeps the current value when the input is cleared or invalid', () => {
    expect(nextDateKeyFromInput('', '2026-12-03')).toBe('2026-12-03')
    expect(nextDateKeyFromInput('2026-02-31', '2026-12-03')).toBe('2026-12-03')
    expect(nextDateKeyFromInput('0002-01-01', '2026-12-03')).toBe('2026-12-03')
  })
})
