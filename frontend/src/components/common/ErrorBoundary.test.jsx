import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import ErrorBoundary from './ErrorBoundary.jsx'

let shouldThrow = true

function FlakyScreen() {
  if (shouldThrow) {
    throw new Error('render exploded')
  }
  return <p>Screen content</p>
}

// Same failure mode as the original Night Summary bug: throws in an effect.
function ThrowsInEffect() {
  const [value, setValue] = useState('2026-12-03')
  useEffect(() => {
    if (!value) {
      new Date('invalid').toISOString()
    }
  }, [value])
  return (
    <button type="button" onClick={() => setValue('')}>
      Clear date
    </button>
  )
}

beforeEach(() => {
  shouldThrow = true
  // React logs caught errors; keep test output readable.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(cleanup)

describe('ErrorBoundary', () => {
  test('shows the recovery screen instead of a blank app when a screen throws', () => {
    render(
      <ErrorBoundary>
        <FlakyScreen />
      </ErrorBoundary>
    )

    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('Something went wrong on this screen')).toBeTruthy()
    expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /go to dashboard/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /reload app/i })).toBeTruthy()
    expect(console.error).toHaveBeenCalled()
  })

  test('"Try again" re-renders the screen once the problem is gone', () => {
    render(
      <ErrorBoundary>
        <FlakyScreen />
      </ErrorBoundary>
    )

    shouldThrow = false
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(screen.getByText('Screen content')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('"Go to Dashboard" calls onGoHome and clears the error', () => {
    const onGoHome = vi.fn(() => {
      shouldThrow = false
    })
    render(
      <ErrorBoundary onGoHome={onGoHome}>
        <FlakyScreen />
      </ErrorBoundary>
    )

    fireEvent.click(screen.getByRole('button', { name: /go to dashboard/i }))

    expect(onGoHome).toHaveBeenCalledOnce()
    expect(screen.getByText('Screen content')).toBeTruthy()
  })

  test('navigating to another screen (resetKey change) clears the error', () => {
    const { rerender } = render(
      <ErrorBoundary resetKey="/night-summary">
        <FlakyScreen />
      </ErrorBoundary>
    )
    expect(screen.getByRole('alert')).toBeTruthy()

    shouldThrow = false
    rerender(
      <ErrorBoundary resetKey="/dashboard">
        <FlakyScreen />
      </ErrorBoundary>
    )

    expect(screen.getByText('Screen content')).toBeTruthy()
  })

  test('catches errors thrown inside effects (the Night Summary crash pattern)', () => {
    render(
      <div>
        <nav>Menu still here</nav>
        <ErrorBoundary>
          <ThrowsInEffect />
        </ErrorBoundary>
      </div>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Clear date' }))

    expect(screen.getByText('Something went wrong on this screen')).toBeTruthy()
    expect(screen.getByText('Menu still here')).toBeTruthy()
  })
})
