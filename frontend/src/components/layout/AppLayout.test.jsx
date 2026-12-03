// Back navigation (issue 3): going back to a previous screen must not leave
// the mobile menu open over it.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('../health/HealthBridge.jsx', () => ({ default: () => null }))
vi.mock('../notifications/NotificationScheduler.jsx', () => ({ default: () => null }))
vi.mock('../notifications/NotificationBell.jsx', () => ({ default: () => null }))
vi.mock('../profile/ProfileAvatar.jsx', () => ({ default: () => null }))

const { default: AppLayout } = await import('./AppLayout.jsx')

let navigateRef
function Page({ name }) {
  navigateRef = useNavigate()
  return <h1>{name}</h1>
}

function renderApp() {
  return render(
    <MemoryRouter initialEntries={['/', '/routine']} initialIndex={1}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<Page name="Dashboard page" />} />
          <Route path="/routine" element={<Page name="Routine page" />} />
        </Route>
      </Routes>
    </MemoryRouter>
  )
}

const sidebar = (container) => container.querySelector('aside')

afterEach(cleanup)

describe('AppLayout navigation', () => {
  test('Back returns to the previous screen and closes the open mobile menu', () => {
    const { container } = renderApp()
    expect(screen.getByText('Routine page')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
    expect(sidebar(container).className).toContain('translate-x-0')

    act(() => navigateRef(-1)) // what the WebView's history back does

    expect(screen.getByText('Dashboard page')).toBeTruthy()
    expect(sidebar(container).className).toContain('-translate-x-full')
  })

  test('menu items still navigate and close the menu', () => {
    const { container } = renderApp()
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))

    fireEvent.click(screen.getAllByRole('link', { name: 'Dashboard' })[0])

    expect(screen.getByText('Dashboard page')).toBeTruthy()
    expect(sidebar(container).className).toContain('-translate-x-full')
  })
})
