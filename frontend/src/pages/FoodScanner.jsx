import { AlertTriangle, Camera, CheckCircle2, ImagePlus, Loader2, ScanLine, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorState } from '../components/common/StatusState.jsx'
import { api, getTodayKey } from '../lib/api.js'
import { resizeImageToJpeg } from '../lib/imageResize.js'

const MEALS = ['Breakfast', 'Lunch', 'Mid Lunch', 'Evening Snack', 'Dinner', 'Snack', 'Other']
const NUTRIENTS = [
  { key: 'calories', label: 'Calories', unit: 'kcal', max: 3000 },
  { key: 'protein', label: 'Protein', unit: 'g', max: 300 },
  { key: 'carbs', label: 'Carbs', unit: 'g', max: 300 },
  { key: 'fat', label: 'Fat', unit: 'g', max: 300 }
]

const ERROR_MESSAGES = {
  DAILY_LIMIT_REACHED: 'You have used all 5 AI scans for today. The limit resets at midnight (India time). You can still add food from the Diet Library.',
  AI_QUOTA_EXHAUSTED: 'The free AI quota is used up for now. Please try again later or add the food from the Diet Library.',
  RATE_LIMITED: 'Too many scans at once. Please wait a minute and try again.',
  AI_NOT_CONFIGURED: 'The AI food scanner is not set up on the server yet.'
}

function defaultMeal(date = new Date()) {
  const hour = date.getHours()
  if (hour < 11) return 'Breakfast'
  if (hour < 15) return 'Lunch'
  if (hour < 17) return 'Mid Lunch'
  if (hour < 20) return 'Evening Snack'
  return 'Dinner'
}

function newClientId() {
  if (globalThis.crypto?.randomUUID) {
    return `scan-${globalThis.crypto.randomUUID()}`
  }
  return `scan-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

function round1(value) {
  return Math.round(value * 10) / 10
}

function toEditable(item) {
  return {
    name: item.name,
    portion: item.portion,
    calories: String(item.calories),
    protein: String(item.protein),
    carbs: String(item.carbs),
    fat: String(item.fat),
    confidence: item.confidence,
    needsConfirmation: item.needsConfirmation
  }
}

// Same rules the backend enforces, so users see problems before saving.
function validateItems(items) {
  if (items.length === 0) {
    return 'Keep at least one food item, or scan again.'
  }

  for (const [index, item] of items.entries()) {
    const label = `Item ${index + 1}`
    if (!item.name.trim() || item.name.trim().length > 80) return `${label}: enter a food name (max 80 characters).`
    if (!item.portion.trim() || item.portion.trim().length > 60) return `${label}: enter a portion (max 60 characters).`
    for (const nutrient of NUTRIENTS) {
      const value = Number(item[nutrient.key])
      if (item[nutrient.key] === '' || !Number.isFinite(value) || value < 0 || value > nutrient.max) {
        return `${label}: ${nutrient.label} must be between 0 and ${nutrient.max}.`
      }
    }
  }

  return ''
}

export default function FoodScanner() {
  const cameraInput = useRef(null)
  const galleryInput = useRef(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [photo, setPhoto] = useState(null)
  const [status, setStatus] = useState('idle') // idle | preparing | ready | analyzing | review | saving | saved
  const [error, setError] = useState('')
  const [items, setItems] = useState([])
  const [meal, setMeal] = useState(defaultMeal())
  const [clientId, setClientId] = useState('')
  const [scansRemaining, setScansRemaining] = useState(null)
  const [saved, setSaved] = useState(null)
  // Errors from validating/saving the reviewed items, shown next to the
  // Confirm button (photo/analysis errors keep using `error` above).
  const [saveError, setSaveError] = useState('')
  // Bumped after each successful analysis so the page scrolls to the results.
  const [resultsVersion, setResultsVersion] = useState(0)
  const resultsRef = useRef(null)
  const saveErrorRef = useRef(null)

  useEffect(() => {
    let isMounted = true
    api
      .getFoodScanUsage()
      .then((usage) => isMounted && setScansRemaining(usage.remaining))
      .catch(() => {})
    return () => {
      isMounted = false
    }
  }, [])

  useEffect(() => {
    if (resultsVersion > 0) {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [resultsVersion])

  useEffect(() => {
    if (saveError) {
      saveErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [saveError])

  // Release the preview's object URL when it changes or the page closes.
  useEffect(() => () => previewUrl && URL.revokeObjectURL(previewUrl), [previewUrl])

  const totals = useMemo(() => {
    const sum = { calories: 0, protein: 0, carbs: 0, fat: 0 }
    items.forEach((item) => {
      NUTRIENTS.forEach(({ key }) => {
        const value = Number(item[key])
        if (Number.isFinite(value)) sum[key] += value
      })
    })
    return Object.fromEntries(Object.entries(sum).map(([key, value]) => [key, round1(value)]))
  }, [items])

  const isBusy = status === 'preparing' || status === 'analyzing' || status === 'saving'
  const outOfScans = scansRemaining === 0

  async function handleFile(event) {
    const file = event.target.files?.[0]
    event.target.value = '' // allow picking the same file again

    if (!file) {
      return
    }

    setError('')
    setSaveError('')
    setItems([])
    setSaved(null)
    setStatus('preparing')

    try {
      const resized = await resizeImageToJpeg(file)
      setPhoto(resized)
      setPreviewUrl(URL.createObjectURL(resized))
      setStatus('ready')
    } catch (resizeError) {
      setPhoto(null)
      setPreviewUrl('')
      setError(resizeError.message)
      setStatus('idle')
    }
  }

  async function analyzePhoto() {
    if (!photo || isBusy) {
      return
    }

    setError('')
    setStatus('analyzing')

    try {
      const result = await api.analyzeFoodPhoto(photo)
      setScansRemaining(result.scansRemaining)

      if (!result.items?.length) {
        setError('No food was recognised in this photo. Try a clearer photo or add the food from the Diet Library.')
        setStatus('ready')
        return
      }

      setItems(result.items.map(toEditable))
      // One id per analysis: retries and double taps of "Add to Food Log"
      // reuse it, so the backend can never save this scan twice.
      setClientId(newClientId())
      setSaveError('')
      setStatus('review')
      setResultsVersion((version) => version + 1)
    } catch (analyzeError) {
      if (analyzeError.code === 'DAILY_LIMIT_REACHED') {
        setScansRemaining(0)
      }
      setError(ERROR_MESSAGES[analyzeError.code] || analyzeError.message)
      setStatus('ready')
    }
  }

  function updateItem(index, field, value) {
    setSaveError('')
    setItems((current) => current.map((item, i) => (i === index ? { ...item, [field]: value, needsConfirmation: false } : item)))
  }

  function removeItem(index) {
    setSaveError('')
    setItems((current) => current.filter((_, i) => i !== index))
  }

  async function saveToFoodLog() {
    if (status === 'saving') {
      return
    }

    const validationError = validateItems(items)
    if (validationError) {
      setSaveError(validationError)
      return
    }

    setSaveError('')
    setStatus('saving')

    try {
      const result = await api.confirmFoodScan({
        clientId,
        dateKey: getTodayKey(),
        meal,
        items: items.map((item) => ({
          name: item.name.trim(),
          portion: item.portion.trim(),
          calories: Number(item.calories),
          protein: Number(item.protein),
          carbs: Number(item.carbs),
          fat: Number(item.fat)
        }))
      })
      setSaved(result)
      setPhoto(null) // nothing about the photo is kept after saving
      setStatus('saved')
    } catch (confirmError) {
      setSaveError(`Could not add to your food log: ${confirmError.message}`)
      setStatus('review')
    }
  }

  function startOver() {
    setPhoto(null)
    setPreviewUrl('')
    setItems([])
    setSaved(null)
    setError('')
    setSaveError('')
    setClientId('')
    setStatus('idle')
  }

  const uncertainCount = items.filter((item) => item.needsConfirmation).length

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card md:flex-row md:items-center md:justify-between md:p-8">
        <div>
          <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-accent">AI Food Scanner</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-normal text-navy">📸 Scan Your Meal</h1>
          <p className="mt-2 text-sm font-medium text-slate-500">
            Take a photo of your food to get estimated calories, protein, carbs and fat. Review and edit before saving.
          </p>
        </div>
        {scansRemaining !== null && (
          <div className="rounded-2xl bg-slate-50 px-4 py-3 text-center">
            <p className="text-2xl font-extrabold text-navy">{scansRemaining}</p>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">scans left today</p>
          </div>
        )}
      </section>

      {status !== 'saved' && (
        <section className="rounded-3xl bg-white p-6 shadow-card">
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFile} />
          <input ref={galleryInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFile} />

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => cameraInput.current?.click()}
              disabled={isBusy}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-slate-400"
            >
              <Camera className="h-5 w-5" /> Take Photo
            </button>
            <button
              type="button"
              onClick={() => galleryInput.current?.click()}
              disabled={isBusy}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-extrabold text-navy shadow-sm disabled:cursor-not-allowed disabled:text-slate-400"
            >
              <ImagePlus className="h-5 w-5" /> Gallery
            </button>
          </div>

          {status === 'preparing' && (
            <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Preparing photo…
            </p>
          )}

          {previewUrl && (
            <div className="mt-5">
              <img src={previewUrl} alt="Selected food" className="max-h-80 w-full rounded-2xl bg-slate-100 object-contain" />
              {(status === 'ready' || status === 'analyzing') && (
                <button
                  type="button"
                  onClick={analyzePhoto}
                  disabled={status === 'analyzing' || outOfScans}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-slate-400"
                >
                  {status === 'analyzing' ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" /> Analysing food…
                    </>
                  ) : (
                    <>
                      <ScanLine className="h-5 w-5" /> Analyze Food
                    </>
                  )}
                </button>
              )}
              {outOfScans && status === 'ready' && (
                <p className="mt-2 text-center text-xs font-semibold text-slate-500">No AI scans left today. Resets at midnight (India time).</p>
              )}
            </div>
          )}

          {!previewUrl && status === 'idle' && (
            <p className="mt-4 text-center text-xs font-medium text-slate-400">
              Your photo is only used for this analysis and is never saved.
            </p>
          )}
        </section>
      )}

      {error && <ErrorState message={error} />}

      {(status === 'review' || status === 'saving') && (
        <section ref={resultsRef} className="scroll-mt-28 rounded-3xl bg-white p-6 shadow-card">
          <div className="flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-800">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <p>
              All values are <strong>AI estimates</strong> and may be wrong. Check each food name and portion before adding.
              {uncertainCount > 0 && ` ${uncertainCount} item${uncertainCount > 1 ? 's are' : ' is'} marked “Please confirm”.`}
            </p>
          </div>

          <div className="mt-5 space-y-4">
            {items.map((item, index) => (
              <div
                key={index}
                className={`rounded-2xl border p-4 ${item.needsConfirmation ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                    Item {index + 1}
                    {item.needsConfirmation && <span className="ml-2 rounded-full bg-amber-200 px-2 py-0.5 text-amber-900">Please confirm</span>}
                  </p>
                  <button
                    type="button"
                    onClick={() => removeItem(index)}
                    disabled={status === 'saving'}
                    className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label={`Remove ${item.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-bold text-slate-500">
                    Food name
                    <input
                      value={item.name}
                      maxLength={80}
                      onChange={(event) => updateItem(index, 'name', event.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-navy"
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-500">
                    Portion
                    <input
                      value={item.portion}
                      maxLength={60}
                      onChange={(event) => updateItem(index, 'portion', event.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-navy"
                    />
                  </label>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {NUTRIENTS.map((nutrient) => (
                    <label key={nutrient.key} className="text-xs font-bold text-slate-500">
                      {nutrient.label} ({nutrient.unit}) ≈
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max={nutrient.max}
                        step="0.1"
                        value={item[nutrient.key]}
                        onChange={(event) => updateItem(index, nutrient.key, event.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-navy"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {NUTRIENTS.map((nutrient) => (
              <div key={nutrient.key} className="rounded-2xl bg-slate-50 p-3 text-center">
                <p className="text-lg font-extrabold text-navy">
                  ≈ {totals[nutrient.key]} {nutrient.unit}
                </p>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Est. {nutrient.label}</p>
              </div>
            ))}
          </div>

          <label className="mt-5 block text-xs font-bold text-slate-500">
            Meal
            <select
              value={meal}
              onChange={(event) => setMeal(event.target.value)}
              disabled={status === 'saving'}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-navy"
            >
              {MEALS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>

          {saveError && (
            <div
              ref={saveErrorRef}
              role="alert"
              className="mt-5 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700"
            >
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
              <p>{saveError}</p>
            </div>
          )}

          <button
            type="button"
            onClick={saveToFoodLog}
            disabled={status === 'saving' || items.length === 0}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-slate-400"
          >
            {status === 'saving' ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" /> Saving…
              </>
            ) : (
              'Confirm & Add to Food Log'
            )}
          </button>
        </section>
      )}

      {status === 'saved' && saved && (
        <section className="rounded-3xl bg-white p-6 text-center shadow-card">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <h2 className="mt-3 text-xl font-extrabold text-navy">
            {saved.duplicate ? 'Already added to your food log' : 'Added to your food log'}
          </h2>
          <p className="mt-1 text-sm font-medium text-slate-500">
            {saved.entry.items.length} item{saved.entry.items.length > 1 ? 's' : ''} added to {saved.entry.meal} (estimated values).
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {NUTRIENTS.map((nutrient) => (
              <div key={nutrient.key} className="rounded-2xl bg-slate-50 p-3">
                <p className="text-lg font-extrabold text-navy">
                  {saved.totals[nutrient.key]} {nutrient.unit}
                </p>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Today's {nutrient.label}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <Link to="/" className="rounded-xl bg-accent px-5 py-3 text-sm font-extrabold text-white shadow-sm">
              View Dashboard
            </Link>
            <button
              type="button"
              onClick={startOver}
              className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-extrabold text-navy shadow-sm"
            >
              Scan Another Meal
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
