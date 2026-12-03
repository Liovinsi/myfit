import { Flame, Footprints, Route } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api.js'
import { useHealthSettings } from '../../lib/healthSettings.js'
import { isNativeHealthAvailable } from '../../lib/native/myfitNative.js'
import { computeStepMetrics, getCachedWeightKg, refreshWeightKg, useNativeSteps } from '../../lib/stepTracking.js'

const MIN_TARGET = 5000

export default function StepsTracker({ dateKey, steps: savedSteps, onUpdate }) {
  const [manualInput, setManualInput] = useState(String(savedSteps))
  const [isSaving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [weightKg, setWeightKg] = useState(getCachedWeightKg)
  const settings = useHealthSettings()
  const sensorSteps = useNativeSteps(dateKey)

  useEffect(() => {
    refreshWeightKg().then(setWeightKg)
  }, [])

  useEffect(() => {
    setManualInput(String(savedSteps))
  }, [savedSteps])

  const stepGoal = Math.max(1, Number(settings.steps.goal) || 10000)
  // Sensor steps never lower a higher value saved earlier (e.g. typed in manually).
  const steps = Math.max(savedSteps, sensorSteps ?? 0)
  const isAutoTracked = sensorSteps !== null && settings.steps.enabled && sensorSteps >= savedSteps
  const { distanceKm, calories, usedWeight } = computeStepMetrics(steps, settings.steps, weightKg)

  const percent = Math.min(100, Math.round((steps / stepGoal) * 100))
  const minGoalReached = steps >= MIN_TARGET
  const idealGoalReached = steps >= stepGoal

  async function handleSave(event) {
    event.preventDefault()
    const stepsValue = Number(manualInput)

    if (!Number.isFinite(stepsValue) || stepsValue < 0) {
      setError('Enter a valid step count')
      return
    }

    setSaving(true)
    setError('')

    try {
      const stats = await api.saveDailyStats({ dateKey, steps: stepsValue })
      setManualInput(String(stats.steps || 0))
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
          <p className="text-sm font-semibold text-slate-500">Daily Steps</p>
          <p className="mt-2 text-2xl font-extrabold text-navy">
            {steps.toLocaleString()} <span className="text-base font-bold text-slate-400">/ {stepGoal.toLocaleString()} steps</span>
          </p>
        </div>
        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
          <Footprints className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>

      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-1 text-xs font-bold text-emerald-700">{percent}% of daily goal</p>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
          <Route className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          <div>
            <p className="text-sm font-extrabold text-navy">{distanceKm.toFixed(2)} km</p>
            <p className="text-[11px] font-bold text-slate-500">Distance</p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
          <Flame className="h-4 w-4 text-accent" aria-hidden="true" />
          <div>
            <p className="text-sm font-extrabold text-navy">{calories} kcal</p>
            <p className="text-[11px] font-bold text-slate-500">{usedWeight ? `Est. at ${weightKg} kg` : 'Estimate'}</p>
          </div>
        </div>
      </div>

      <p className="mt-3 text-xs font-semibold text-slate-500">
        {isAutoTracked
          ? 'Counted automatically by your phone’s step sensor.'
          : isNativeHealthAvailable()
            ? settings.steps.enabled
              ? 'Showing your saved steps. Sensor steps appear here as you walk.'
              : 'Automatic step tracking is off.'
            : 'Automatic step counting is available in the MyFit Android app.'}{' '}
        {isNativeHealthAvailable() && (
          <Link to="/settings/notifications" className="font-extrabold text-accent">
            Settings
          </Link>
        )}
      </p>

      <div className="mt-3 flex flex-wrap gap-2 text-xs font-extrabold">
        <span
          className={`rounded-full px-3 py-1 ${
            minGoalReached ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
          }`}
        >
          {minGoalReached ? '✅' : `${MIN_TARGET.toLocaleString()} min`} Minimum Goal
        </span>
        <span
          className={`rounded-full px-3 py-1 ${
            idealGoalReached ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
          }`}
        >
          {idealGoalReached ? '✅' : `${stepGoal.toLocaleString()} ideal`} Daily Goal
        </span>
      </div>

      {error && <p className="mt-3 text-sm font-semibold text-rose-600">{error}</p>}

      <form onSubmit={handleSave} className="mt-4 flex flex-col gap-2">
        <label className="text-xs font-bold text-slate-600" htmlFor={`steps-input-${dateKey}`}>
          Update today's steps
        </label>
        <div className="flex gap-2">
          <input
            id={`steps-input-${dateKey}`}
            type="number"
            min="0"
            step="1"
            value={manualInput}
            onChange={(event) => setManualInput(event.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-slate-400"
          >
            {isSaving ? 'Saving...' : 'Save Steps'}
          </button>
        </div>
      </form>
    </article>
  )
}
