import { BellRing, Check, CloudOff, Droplets, Pencil, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../../lib/api.js'
import { updateHealthSettings, useHealthSettings } from '../../lib/healthSettings.js'
import {
  addWaterEntry,
  deleteWaterEntry,
  getWaterSyncProblem,
  mergeServerWaterLogs,
  syncWaterLog,
  updateWaterEntry,
  useWaterEntries
} from '../../lib/waterLog.js'

const QUICK_ADD_AMOUNTS = [250, 500, 750]

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

export default function WaterTracker({ dateKey, waterMl: savedWaterMl, onUpdate }) {
  const settings = useHealthSettings()
  const { entries, pendingDeltaMl } = useWaterEntries(dateKey)
  const [manualInput, setManualInput] = useState(String(savedWaterMl))
  const [isSaving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [syncProblem, setSyncProblem] = useState('')
  const [editingId, setEditingId] = useState('')
  const [editAmount, setEditAmount] = useState('')
  const [isEditingGoal, setEditingGoal] = useState(false)
  const [goalInput, setGoalInput] = useState(String(settings.water.goalMl))

  const goalMl = Math.max(1, Number(settings.water.goalMl) || 3000)
  // Server total plus anything logged on this device that hasn't synced yet.
  const waterMl = Math.max(0, savedWaterMl + pendingDeltaMl)
  const percent = Math.min(100, Math.round((waterMl / goalMl) * 100))
  const remainingMl = Math.max(0, goalMl - waterMl)
  const unsyncedCount = entries.filter((entry) => entry.dirty).length

  useEffect(() => {
    setManualInput(String(savedWaterMl))
  }, [savedWaterMl])

  // Pull entries logged on other devices / the web app for this date.
  useEffect(() => {
    let active = true
    api
      .getWaterLogs(dateKey)
      .then((result) => {
        if (active) mergeServerWaterLogs(dateKey, result.logs || [])
      })
      .catch(() => {
        // Offline or backend without /waterlogs yet: local entries still show.
      })
    return () => {
      active = false
    }
  }, [dateKey])

  // Background syncs (HealthBridge) report fresh day totals through this event.
  useEffect(() => {
    function onSynced(event) {
      const stats = event.detail?.water?.statsByDate?.[dateKey]
      if (stats) onUpdate(stats)
      setSyncProblem(getWaterSyncProblem())
    }
    window.addEventListener('myfit-health-synced', onSynced)
    return () => window.removeEventListener('myfit-health-synced', onSynced)
  }, [dateKey, onUpdate])

  async function syncNow() {
    const result = await syncWaterLog()
    const stats = result.statsByDate[dateKey]
    if (stats) onUpdate(stats)
    setSyncProblem(getWaterSyncProblem())
  }

  function quickAdd(amountMl) {
    setError('')
    addWaterEntry({ dateKey, amountMl, source: 'quick-add' })
    syncNow()
  }

  function startEdit(entry) {
    setEditingId(entry.clientId)
    setEditAmount(String(entry.amountMl))
  }

  function saveEdit(event) {
    event.preventDefault()
    const amount = Number(editAmount)

    if (!Number.isFinite(amount) || amount < 1 || amount > 5000) {
      setError('Enter an amount between 1 and 5000 ml')
      return
    }

    setError('')
    updateWaterEntry(editingId, amount)
    setEditingId('')
    syncNow()
  }

  function removeEntry(entry) {
    deleteWaterEntry(entry.clientId)
    syncNow()
  }

  function saveGoal(event) {
    event.preventDefault()
    const goal = Number(goalInput)

    if (!Number.isFinite(goal) || goal < 250 || goal > 10000) {
      setError('Daily goal must be between 250 and 10000 ml')
      return
    }

    setError('')
    updateHealthSettings('water', { goalMl: Math.round(goal) })
    setEditingGoal(false)
  }

  async function handleManualSave(event) {
    event.preventDefault()
    const waterMlValue = Number(manualInput)

    if (!Number.isFinite(waterMlValue) || waterMlValue < 0) {
      setError('Enter a valid amount in ml')
      return
    }

    setSaving(true)
    setError('')

    try {
      const stats = await api.saveDailyStats({ dateKey, waterMl: waterMlValue })
      setManualInput(String(stats.waterMl || 0))
      onUpdate(stats)
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <article className="dashboard-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-500">Daily Water</p>
          <p className="mt-2 text-2xl font-extrabold text-navy">
            {waterMl} ml <span className="text-base font-bold text-slate-400">/ {goalMl} ml</span>
          </p>
          <p className="mt-1 text-sm font-semibold text-slate-500">{remainingMl} ml remaining</p>
        </div>
        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
          <Droplets className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>

      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        <div className="h-full rounded-full bg-blue-500 transition-all" style={{ width: `${percent}%` }} />
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-blue-700">{percent}% of daily goal</p>
        {!isEditingGoal && (
          <button
            type="button"
            onClick={() => {
              setGoalInput(String(goalMl))
              setEditingGoal(true)
            }}
            className="inline-flex items-center gap-1 text-xs font-extrabold text-slate-500 hover:text-navy"
          >
            <Pencil className="h-3 w-3" aria-hidden="true" /> Edit goal
          </button>
        )}
      </div>

      {isEditingGoal && (
        <form onSubmit={saveGoal} className="mt-2 flex gap-2">
          <label className="sr-only" htmlFor={`water-goal-${dateKey}`}>
            Daily water goal (ml)
          </label>
          <input
            id={`water-goal-${dateKey}`}
            type="number"
            min="250"
            max="10000"
            step="50"
            value={goalInput}
            onChange={(event) => setGoalInput(event.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold outline-none focus:border-accent"
          />
          <button type="submit" className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-extrabold text-white shadow-sm">
            Save goal
          </button>
          <button
            type="button"
            onClick={() => setEditingGoal(false)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-extrabold text-slate-700"
          >
            Cancel
          </button>
        </form>
      )}

      {error && <p className="mt-3 text-sm font-semibold text-rose-600">{error}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        {QUICK_ADD_AMOUNTS.map((amount) => (
          <button
            key={amount}
            type="button"
            onClick={() => quickAdd(amount)}
            className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-extrabold text-white shadow-sm"
          >
            +{amount} ml
          </button>
        ))}
      </div>

      {entries.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100">
          {entries.map((entry) => (
            <li key={entry.clientId} className="flex items-center gap-2 px-3 py-2 text-sm">
              {entry.source === 'notification' ? (
                <BellRing className="h-4 w-4 shrink-0 text-blue-500" aria-label="Logged from reminder" />
              ) : (
                <Droplets className="h-4 w-4 shrink-0 text-blue-500" aria-hidden="true" />
              )}
              <span className="w-16 shrink-0 text-xs font-bold text-slate-500">{formatTime(entry.loggedAt)}</span>
              {editingId === entry.clientId ? (
                <form onSubmit={saveEdit} className="flex flex-1 items-center gap-1">
                  <input
                    type="number"
                    min="1"
                    max="5000"
                    step="1"
                    value={editAmount}
                    autoFocus
                    aria-label="Amount in ml"
                    onChange={(event) => setEditAmount(event.target.value)}
                    className="w-20 min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1 text-sm font-bold outline-none focus:border-accent"
                  />
                  <button type="submit" className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-50" aria-label="Save">
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId('')}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                    aria-label="Cancel"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <>
                  <span className="flex-1 font-extrabold text-navy">{entry.amountMl} ml</span>
                  {entry.dirty && <CloudOff className="h-3.5 w-3.5 text-slate-400" aria-label="Not synced yet" />}
                  <button
                    type="button"
                    onClick={() => startEdit(entry)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy"
                    aria-label={`Edit ${entry.amountMl} ml entry`}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeEntry(entry)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    aria-label={`Delete ${entry.amountMl} ml entry`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {unsyncedCount > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold text-slate-500">
          <CloudOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {syncProblem || `${unsyncedCount} entr${unsyncedCount === 1 ? 'y' : 'ies'} waiting to sync.`}
        </p>
      )}

      <form onSubmit={handleManualSave} className="mt-3 flex flex-col gap-2">
        <label className="text-xs font-bold text-slate-600" htmlFor={`water-input-${dateKey}`}>
          Correct today's total (ml)
        </label>
        <div className="flex gap-2">
          <input
            id={`water-input-${dateKey}`}
            type="number"
            min="0"
            step="50"
            value={manualInput}
            onChange={(event) => setManualInput(event.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-extrabold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400"
          >
            {isSaving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </article>
  )
}
