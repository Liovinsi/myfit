import { useEffect, useState } from 'react'

const STORAGE_KEY = 'myfit-health-settings-v1'
const CHANGE_EVENT = 'myfit-health-settings-changed'

// Defaults mirror the targets MyFit already used on the Daily Routine page
// (10,000 steps, 3,000 ml). All of them are user-editable.
export const DEFAULT_HEALTH_SETTINGS = {
  steps: {
    enabled: true,
    background: true,
    goal: 10000,
    strideM: 0.7
  },
  water: {
    remindersEnabled: true,
    startTime: '08:00',
    endTime: '20:00',
    intervalMinutes: 30,
    goalMl: 3000,
    reminderAmountMl: 250
  },
  quote: {
    enabled: true,
    time: '07:00'
  }
}

function merge(saved) {
  return {
    steps: { ...DEFAULT_HEALTH_SETTINGS.steps, ...(saved?.steps || {}) },
    water: { ...DEFAULT_HEALTH_SETTINGS.water, ...(saved?.water || {}) },
    quote: { ...DEFAULT_HEALTH_SETTINGS.quote, ...(saved?.quote || {}) }
  }
}

export function getHealthSettings() {
  try {
    return merge(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'))
  } catch {
    return merge(null)
  }
}

export function updateHealthSettings(section, patch) {
  const current = getHealthSettings()
  const next = { ...current, [section]: { ...current[section], ...patch } }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Storage full / unavailable: settings still apply for this session.
  }

  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: next }))
  return next
}

export function useHealthSettings() {
  const [settings, setSettings] = useState(getHealthSettings)

  useEffect(() => {
    const onChange = () => setSettings(getHealthSettings())
    window.addEventListener(CHANGE_EVENT, onChange)
    window.addEventListener('storage', onChange)
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange)
      window.removeEventListener('storage', onChange)
    }
  }, [])

  return settings
}

export function onHealthSettingsChange(callback) {
  const handler = () => callback(getHealthSettings())
  window.addEventListener(CHANGE_EVENT, handler)
  return () => window.removeEventListener(CHANGE_EVENT, handler)
}

export function timeToMinutes(hhmm) {
  const [hours, minutes] = String(hhmm || '').split(':').map(Number)

  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return null
  }

  return hours * 60 + minutes
}

// Same rule as ReminderScheduler.waterSlots() on Android: start and end inclusive.
export function countWaterReminders({ startTime, endTime, intervalMinutes }) {
  const start = timeToMinutes(startTime)
  const end = timeToMinutes(endTime)
  const interval = Number(intervalMinutes)

  if (start === null || end === null || !(interval >= 5) || end < start) {
    return 0
  }

  return Math.floor((end - start) / interval) + 1
}
