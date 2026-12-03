import { useEffect, useState } from 'react'
import { api, getTodayKey } from './api.js'

// Local-first water intake log.
//
// Every entry is saved to localStorage immediately (works offline) and synced
// to /api/waterlogs later. The backend adjusts DailyStats.waterMl by each
// entry's delta, so the day total the rest of MyFit reads stays correct and
// pre-existing totals are never overwritten. Entries carry a client-generated
// `clientId`; the backend treats it as unique, so retries and repeated
// notification actions can never double count.

const STORAGE_KEY = 'myfit-water-log-v1'
const CHANGE_EVENT = 'myfit-water-log-changed'
const KEEP_DAYS = 60

function load() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    return parsed && typeof parsed.entries === 'object' ? parsed : { entries: {} }
  } catch {
    return { entries: {} }
  }
}

function save(state) {
  const cutoff = getTodayKey(new Date(Date.now() - KEEP_DAYS * 86400000))

  for (const [id, entry] of Object.entries(state.entries)) {
    if (entry.dateKey < cutoff && !entry.dirty) {
      delete state.entries[id]
    }
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Storage unavailable: entries remain in memory only for this session.
  }

  window.dispatchEvent(new CustomEvent(CHANGE_EVENT))
}

export function newClientId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `app-${crypto.randomUUID()}`
  }

  return `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function addWaterEntry({ dateKey = getTodayKey(), amountMl, source = 'quick-add', clientId = newClientId(), loggedAt = Date.now() }) {
  const state = load()

  if (state.entries[clientId]) {
    return state.entries[clientId] // duplicate (e.g. notification imported twice)
  }

  const entry = {
    clientId,
    dateKey,
    amountMl: Math.round(Number(amountMl)),
    loggedAt: new Date(loggedAt).toISOString(),
    source,
    deleted: false,
    dirty: true,
    serverKnown: false,
    // Set once a create request has been sent: from then on the server may
    // have the entry even if we never saw the response.
    sendAttempted: false,
    syncedAmountMl: 0
  }

  state.entries[clientId] = entry
  save(state)
  return entry
}

export function updateWaterEntry(clientId, amountMl) {
  const state = load()
  const entry = state.entries[clientId]

  if (!entry || entry.deleted) {
    return null
  }

  entry.amountMl = Math.round(Number(amountMl))
  entry.dirty = true
  save(state)
  return entry
}

export function deleteWaterEntry(clientId) {
  const state = load()
  const entry = state.entries[clientId]

  if (!entry) {
    return
  }

  if (!entry.serverKnown && !entry.sendAttempted) {
    // Never sent: nothing to undo on the server.
    delete state.entries[clientId]
  } else {
    // The server has it, or a create may be in flight: keep a deleted marker
    // so sync sends a DELETE (otherwise the entry and its amount come back).
    entry.deleted = true
    entry.dirty = true
  }

  save(state)
}

export function getWaterEntries(dateKey) {
  return Object.values(load().entries)
    .filter((entry) => entry.dateKey === dateKey && !entry.deleted)
    .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
}

// Change not yet reflected in the server's DailyStats.waterMl for that day.
export function getPendingWaterDelta(dateKey) {
  return Object.values(load().entries)
    .filter((entry) => entry.dateKey === dateKey && entry.dirty)
    .reduce((sum, entry) => {
      const current = entry.deleted ? 0 : entry.amountMl
      const onServer = entry.serverKnown ? entry.syncedAmountMl : 0
      return sum + current - onServer
    }, 0)
}

export function getUnsyncedWaterCount() {
  return Object.values(load().entries).filter((entry) => entry.dirty).length
}

// Adopt entries that exist on the server but not locally (logged on another
// device / the web app), and drop clean local entries the server no longer has.
export function mergeServerWaterLogs(dateKey, serverLogs) {
  const state = load()
  const serverIds = new Set(serverLogs.map((log) => log.clientId))
  let changed = false

  for (const log of serverLogs) {
    const local = state.entries[log.clientId]

    if (!local) {
      state.entries[log.clientId] = {
        clientId: log.clientId,
        dateKey: log.dateKey,
        amountMl: log.amountMl,
        loggedAt: new Date(log.loggedAt).toISOString(),
        source: log.source,
        deleted: false,
        dirty: false,
        serverKnown: true,
        syncedAmountMl: log.amountMl
      }
      changed = true
    } else if (!local.dirty && local.amountMl !== log.amountMl) {
      local.amountMl = log.amountMl
      local.syncedAmountMl = log.amountMl
      changed = true
    }
  }

  for (const entry of Object.values(state.entries)) {
    if (entry.dateKey === dateKey && entry.serverKnown && !entry.dirty && !serverIds.has(entry.clientId)) {
      delete state.entries[entry.clientId]
      changed = true
    }
  }

  if (changed) {
    save(state)
  }
}

const MAX_SYNC_PASSES = 3
let syncPromise = null
let lastSyncProblem = ''

export function getWaterSyncProblem() {
  return lastSyncProblem
}

function markSendAttempted(clientId) {
  const state = load()
  const entry = state.entries[clientId]

  if (entry && !entry.sendAttempted) {
    entry.sendAttempted = true
    save(state)
  }
}

async function syncOne(entry) {
  if (entry.deleted) {
    // DELETE is idempotent on the server (unknown id -> 204), so it is safe
    // to send whenever a create might have reached it.
    const result = entry.serverKnown || entry.sendAttempted ? await api.deleteWaterLog(entry.clientId) : null
    return { remove: true, stats: result?.stats }
  }

  if (!entry.serverKnown) {
    markSendAttempted(entry.clientId)
    const result = await api.createWaterLog({
      clientId: entry.clientId,
      dateKey: entry.dateKey,
      amountMl: entry.amountMl,
      loggedAt: entry.loggedAt,
      source: entry.source
    })

    if (result.log.deleted) {
      return { remove: true, stats: result.stats }
    }

    if (result.duplicate && result.log.amountMl !== entry.amountMl) {
      const updated = await api.updateWaterLog(entry.clientId, entry.amountMl)
      return { syncedAmountMl: updated.log.amountMl, stats: updated.stats }
    }

    return { syncedAmountMl: result.log.amountMl, stats: result.stats }
  }

  try {
    const updated = await api.updateWaterLog(entry.clientId, entry.amountMl)
    return { syncedAmountMl: updated.log.amountMl, stats: updated.stats }
  } catch (error) {
    if (/^404 Water entry not found/.test(error.message)) {
      return { remove: true } // deleted on another device
    }

    throw error
  }
}

// Express answers unknown routes with a bare "404 Not Found": the deployed
// backend doesn't have /api/waterlogs yet.
function isEndpointMissing(error) {
  return /^404 Not Found/.test(error.message)
}

// Pushes every dirty entry. Returns { synced, failed, statsByDate }.
// Safe to call often; concurrent calls share one run.
export function syncWaterLog() {
  if (syncPromise) {
    return syncPromise
  }

  syncPromise = (async () => {
    const statsByDate = {}
    let synced = 0
    let failed = 0
    lastSyncProblem = ''

    // Entries changed (edited/deleted) while their own request was in flight
    // are still dirty afterwards; send those in a follow-up pass right away.
    for (let pass = 0; pass < MAX_SYNC_PASSES; pass += 1) {
      const dirty = Object.values(load().entries).filter((entry) => entry.dirty)
      let changedDuringSync = false
      let stop = false

      for (const snapshot of dirty) {
        try {
          const outcome = await syncOne(snapshot)
          const state = load()
          const entry = state.entries[snapshot.clientId]

          if (outcome.stats) {
            statsByDate[snapshot.dateKey] = outcome.stats
          }

          if (!entry) {
            continue
          }

          if (outcome.remove) {
            delete state.entries[snapshot.clientId]
          } else {
            entry.serverKnown = true
            entry.syncedAmountMl = outcome.syncedAmountMl
            // Only clean if the user didn't edit it again while we were syncing.
            entry.dirty = entry.amountMl !== snapshot.amountMl || entry.deleted !== snapshot.deleted
            changedDuringSync ||= entry.dirty
          }

          save(state)
          synced += 1
        } catch (error) {
          failed += 1
          lastSyncProblem = isEndpointMissing(error)
            ? 'Water entries are saved on this phone. The MyFit server needs the water-log update before they can sync.'
            : 'Water entries are saved on this phone and will sync when the MyFit server is reachable.'

          if (!/^4\d\d /.test(error.message) || isEndpointMissing(error)) {
            stop = true
            break // offline / server down / endpoint missing: retry later
          }
        }
      }

      if (stop || failed > 0 || !changedDuringSync) {
        break
      }
    }

    return { synced, failed, statsByDate }
  })().finally(() => {
    syncPromise = null
  })

  return syncPromise
}

export function useWaterEntries(dateKey) {
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const bump = () => setVersion((value) => value + 1)
    window.addEventListener(CHANGE_EVENT, bump)
    window.addEventListener('storage', bump)
    return () => {
      window.removeEventListener(CHANGE_EVENT, bump)
      window.removeEventListener('storage', bump)
    }
  }, [])

  return {
    entries: getWaterEntries(dateKey),
    pendingDeltaMl: getPendingWaterDelta(dateKey),
    version
  }
}
