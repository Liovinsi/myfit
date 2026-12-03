// Water Tracker (issue 4): an entry deleted while its first sync is still in
// flight must not come back, and the server total must not keep its amount.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const server = { logs: new Map(), total: 0 }

function deferred() {
  let resolve
  const promise = new Promise((r) => {
    resolve = r
  })
  return { promise, resolve }
}

let createGate = null

vi.mock('./api.js', () => ({
  getTodayKey: (date = new Date()) => date.toISOString().slice(0, 10),
  api: {
    createWaterLog: vi.fn(async (log) => {
      if (createGate) await createGate.promise
      const existing = server.logs.get(log.clientId)
      if (existing) return { log: existing, duplicate: true, stats: { waterMl: server.total } }
      const saved = { ...log, deleted: false }
      server.logs.set(log.clientId, saved)
      server.total += log.amountMl
      return { log: saved, stats: { waterMl: server.total } }
    }),
    updateWaterLog: vi.fn(async (clientId, amountMl) => {
      const log = server.logs.get(clientId)
      server.total += amountMl - log.amountMl
      log.amountMl = amountMl
      return { log, stats: { waterMl: server.total } }
    }),
    deleteWaterLog: vi.fn(async (clientId) => {
      const log = server.logs.get(clientId)
      if (!log || log.deleted) return null // 204: idempotent
      log.deleted = true
      server.total -= log.amountMl
      return { log, stats: { waterMl: server.total } }
    })
  }
}))

const { api } = await import('./api.js')
const water = await import('./waterLog.js')
const DAY = '2026-12-03'

function serverLogsForMerge() {
  return [...server.logs.values()].filter((log) => !log.deleted)
}

beforeEach(() => {
  localStorage.clear()
  server.logs.clear()
  server.total = 0
  createGate = null
  vi.clearAllMocks()
})

describe('water log sync', () => {
  test('delete while the first sync is in flight: entry stays deleted and the server total is corrected', async () => {
    const entry = water.addWaterEntry({ dateKey: DAY, amountMl: 250 })
    createGate = deferred()

    const sync = water.syncWaterLog() // POST is now in flight (slow network)
    await vi.waitFor(() => expect(api.createWaterLog).toHaveBeenCalled())

    water.deleteWaterEntry(entry.clientId) // user taps the trash icon
    expect(water.getWaterEntries(DAY)).toEqual([])

    createGate.resolve() // the server saves the POST after all
    await sync
    await water.syncWaterLog()

    expect(api.deleteWaterLog).toHaveBeenCalledWith(entry.clientId)
    expect(server.total).toBe(0)
    expect(water.getWaterEntries(DAY)).toEqual([])
    expect(water.getPendingWaterDelta(DAY)).toBe(0)

    // Next visit: merging the server's list does not bring it back.
    water.mergeServerWaterLogs(DAY, serverLogsForMerge())
    expect(water.getWaterEntries(DAY)).toEqual([])
  })

  test('the follow-up DELETE happens in the same sync run (no second trigger needed)', async () => {
    const entry = water.addWaterEntry({ dateKey: DAY, amountMl: 300 })
    createGate = deferred()

    const sync = water.syncWaterLog()
    await vi.waitFor(() => expect(api.createWaterLog).toHaveBeenCalled())
    water.deleteWaterEntry(entry.clientId)
    createGate.resolve()
    await sync

    expect(api.deleteWaterLog).toHaveBeenCalledWith(entry.clientId)
    expect(server.total).toBe(0)
  })

  test('deleting an entry that was never sent makes no server call', async () => {
    const entry = water.addWaterEntry({ dateKey: DAY, amountMl: 250 })
    water.deleteWaterEntry(entry.clientId)
    await water.syncWaterLog()

    expect(api.createWaterLog).not.toHaveBeenCalled()
    expect(api.deleteWaterLog).not.toHaveBeenCalled()
    expect(water.getWaterEntries(DAY)).toEqual([])
  })

  test('normal add, edit and delete still sync correctly', async () => {
    const entry = water.addWaterEntry({ dateKey: DAY, amountMl: 250 })
    await water.syncWaterLog()
    expect(server.total).toBe(250)

    water.updateWaterEntry(entry.clientId, 400)
    await water.syncWaterLog()
    expect(server.total).toBe(400)

    water.deleteWaterEntry(entry.clientId)
    await water.syncWaterLog()
    expect(server.total).toBe(0)
    expect(water.getWaterEntries(DAY)).toEqual([])
  })

  test('an edit made while the first sync is in flight is still sent', async () => {
    const entry = water.addWaterEntry({ dateKey: DAY, amountMl: 250 })
    createGate = deferred()
    const sync = water.syncWaterLog()
    await vi.waitFor(() => expect(api.createWaterLog).toHaveBeenCalled())

    water.updateWaterEntry(entry.clientId, 500)
    createGate.resolve()
    await sync

    expect(server.total).toBe(500)
    expect(water.getPendingWaterDelta(DAY)).toBe(0)
  })
})
