import { weekdayQuotes } from '../data/motivationQuotes.js'
import { getHealthSettings, timeToMinutes } from './healthSettings.js'
import { MyFitNative, callNative, isNativeHealthAvailable } from './native/myfitNative.js'
import { syncSteps } from './stepTracking.js'
import { addWaterEntry, syncWaterLog } from './waterLog.js'

// Pushes the current settings (and the quote list) to the native scheduler.
// Native cancels and re-creates its alarms on every call, so this is safe to
// call repeatedly and never produces duplicate reminders.
export async function applyNativeConfig(settings = getHealthSettings()) {
  return callNative('configure', {
    steps: { enabled: settings.steps.enabled, background: settings.steps.background },
    water: {
      enabled: settings.water.remindersEnabled,
      startMinutes: timeToMinutes(settings.water.startTime),
      endMinutes: timeToMinutes(settings.water.endTime),
      intervalMinutes: Number(settings.water.intervalMinutes),
      amountMl: Number(settings.water.reminderAmountMl)
    },
    quote: {
      enabled: settings.quote.enabled,
      minutes: timeToMinutes(settings.quote.time),
      quotes: weekdayQuotes
    }
  })
}

// Moves "I Drank" entries recorded by the notification action into the local
// water log. clientIds are deterministic per reminder slot, so importing the
// same entry twice is a no-op.
export async function importNativeWaterEntries() {
  const result = await callNative('getPendingWaterEntries', undefined, null)
  const entries = result?.entries || []

  for (const entry of entries) {
    addWaterEntry({
      clientId: entry.clientId,
      dateKey: entry.dateKey,
      amountMl: entry.amountMl,
      loggedAt: entry.loggedAt,
      source: 'notification'
    })
  }

  if (entries.length > 0) {
    await callNative('ackWaterEntries', { clientIds: entries.map((entry) => entry.clientId) })
  }

  return entries.length
}

let running = null

export function runHealthSync() {
  if (running) {
    return running
  }

  running = (async () => {
    await importNativeWaterEntries()
    const water = await syncWaterLog()
    const steps = await syncSteps()
    window.dispatchEvent(new CustomEvent('myfit-health-synced', { detail: { water, steps } }))
    return { water, steps }
  })().finally(() => {
    running = null
  })

  return running
}

export async function requestHealthPermissions() {
  if (!isNativeHealthAvailable()) {
    return null
  }

  await callNative('requestNotificationPermission')
  return callNative('requestActivityPermission')
}

export { MyFitNative }
