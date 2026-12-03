import { useEffect, useState } from 'react'
import { api, getTodayKey } from './api.js'
import { MyFitNative, callNative, isNativeHealthAvailable } from './native/myfitNative.js'

const SYNCED_KEY = 'myfit-steps-synced-v1'
const WEIGHT_CACHE_KEY = 'myfit-latest-weight-kg'
const SYNC_DAYS = 7

// Gross walking energy cost ≈ 0.75 kcal per kg body weight per km.
const KCAL_PER_KG_PER_KM = 0.75
// Generic fallback when no weight has been logged in MyFit yet.
const KCAL_PER_STEP_FALLBACK = 0.04

export function getCachedWeightKg() {
  const value = Number(localStorage.getItem(WEIGHT_CACHE_KEY))
  return Number.isFinite(value) && value > 0 ? value : null
}

// Uses the latest entry from the existing Weight log (no separate profile field exists).
export async function refreshWeightKg() {
  try {
    const { entry } = await api.getLatestWeight()

    if (entry?.weightKg > 0) {
      localStorage.setItem(WEIGHT_CACHE_KEY, String(entry.weightKg))
      return entry.weightKg
    }
  } catch {
    // Offline: keep the cached value.
  }

  return getCachedWeightKg()
}

export function computeStepMetrics(steps, { strideM }, weightKg) {
  const distanceKm = (steps * (Number(strideM) || 0.7)) / 1000
  const calories = weightKg
    ? Math.round(distanceKm * weightKg * KCAL_PER_KG_PER_KM)
    : Math.round(steps * KCAL_PER_STEP_FALLBACK)

  return { distanceKm, calories, usedWeight: Boolean(weightKg) }
}

function loadSynced() {
  try {
    return JSON.parse(localStorage.getItem(SYNCED_KEY) || '{}')
  } catch {
    return {}
  }
}

// Pushes sensor step totals for the last week to DailyStats.steps. Steps are
// only ever raised: if the server already has a higher value (e.g. typed in
// manually), it is left untouched.
export async function syncSteps() {
  const native = await callNative('getSteps', undefined, null)

  if (!native?.days) {
    return { synced: 0 }
  }

  const synced = loadSynced()
  const cutoff = getTodayKey(new Date(Date.now() - SYNC_DAYS * 86400000))
  let count = 0

  for (const [dateKey, steps] of Object.entries(native.days)) {
    if (dateKey < cutoff || !(steps > 0) || synced[dateKey] >= steps) {
      continue
    }

    try {
      const server = await api.getDailyStats(dateKey)

      if ((server.steps || 0) < steps) {
        await api.saveDailyStats({ dateKey, steps })
        count += 1
      }

      synced[dateKey] = steps
      localStorage.setItem(SYNCED_KEY, JSON.stringify(synced))
    } catch {
      break // offline: try again later
    }
  }

  for (const dateKey of Object.keys(synced)) {
    if (dateKey < cutoff) {
      delete synced[dateKey]
    }
  }
  localStorage.setItem(SYNCED_KEY, JSON.stringify(synced))

  return { synced: count }
}

// Live sensor steps for a given day (null on web / when tracking unavailable).
export function useNativeSteps(dateKey = getTodayKey()) {
  const [steps, setSteps] = useState(null)

  useEffect(() => {
    if (!isNativeHealthAvailable()) {
      return undefined
    }

    let active = true
    let handle

    async function load() {
      const result = await callNative('getSteps', undefined, null)

      if (active && result) {
        setSteps(result.days?.[dateKey] ?? (result.dateKey === dateKey ? result.steps : 0))
      }
    }

    load()
    MyFitNative.addListener('stepsUpdated', (event) => {
      if (active && event.dateKey === dateKey) {
        setSteps(event.steps)
      }
    }).then((h) => {
      handle = h
      if (!active) h.remove()
    })

    const onResume = () => load()
    document.addEventListener('visibilitychange', onResume)

    return () => {
      active = false
      handle?.remove()
      document.removeEventListener('visibilitychange', onResume)
    }
  }, [dateKey])

  return steps
}
