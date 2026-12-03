import { Bell, Droplets, Flame, Footprints, ShieldCheck, Smartphone } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import Toast from '../components/common/Toast.jsx'
import { getQuoteForWeekday, weekdayName } from '../data/motivationQuotes.js'
import { countWaterReminders, updateHealthSettings, useHealthSettings } from '../lib/healthSettings.js'
import { applyNativeConfig } from '../lib/healthSync.js'
import { callNative, isNativeHealthAvailable } from '../lib/native/myfitNative.js'
import { useToast } from '../lib/useToast.js'

const INTERVAL_OPTIONS = [15, 20, 30, 45, 60, 90, 120]

function Toggle({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-accent' : 'bg-slate-300'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  )
}

function Row({ title, description, children }) {
  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-extrabold text-navy">{title}</p>
        {description && <p className="mt-0.5 text-xs font-semibold text-slate-500">{description}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  )
}

function StatusPill({ ok, okLabel = 'Allowed', badLabel = 'Not allowed' }) {
  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-extrabold ${
        ok ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
      }`}
    >
      {ok ? okLabel : badLabel}
    </span>
  )
}

function SmallButton({ onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-extrabold text-slate-700 hover:bg-slate-100"
    >
      {children}
    </button>
  )
}

const inputClass =
  'rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold outline-none focus:border-accent disabled:bg-slate-50 disabled:text-slate-400'

function formatNext(timestamp) {
  if (!timestamp) return '—'
  return new Date(timestamp).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

function SectionCard({ icon: Icon, tone, title, children }) {
  return (
    <section className="dashboard-card p-5">
      <div className="flex items-center gap-3">
        <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <h2 className="text-lg font-extrabold text-navy">{title}</h2>
      </div>
      <div className="mt-2 divide-y divide-slate-100">{children}</div>
    </section>
  )
}

export default function NotificationSettings() {
  const settings = useHealthSettings()
  const native = isNativeHealthAvailable()
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const { toastMessage, showToast } = useToast()

  const refreshStatus = useCallback(async () => {
    setStatus(await callNative('getStatus', undefined, null))
  }, [])

  useEffect(() => {
    refreshStatus()
    // Re-check after returning from Android settings screens.
    const onVisible = () => document.visibilityState === 'visible' && refreshStatus()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refreshStatus])

  async function update(section, patch) {
    setError('')
    const next = updateHealthSettings(section, patch)
    if (native) {
      // HealthBridge also re-applies on change; awaiting here gives fresh status.
      setStatus(await applyNativeConfig(next))
    }
  }

  function updateTimeRange(patch) {
    const next = { ...settings.water, ...patch }
    if (next.startTime >= next.endTime) {
      setError('Water reminder end time must be after the start time.')
      return
    }
    update('water', patch)
  }

  async function requestPermission(kind) {
    const method = kind === 'notifications' ? 'requestNotificationPermission' : 'requestActivityPermission'
    const result = await callNative(method, undefined, null)
    if (result) setStatus(result)
    const key = kind === 'notifications' ? 'notifications' : 'activityRecognition'
    if (result?.permissions?.[key] !== 'granted') {
      // Android stops showing the dialog after repeated denials; send the user to settings.
      await callNative('openSettings', { target: kind === 'notifications' ? 'notifications' : 'app' })
    }
  }

  async function sendTest(type) {
    const result = await callNative('sendTestNotification', { type }, false)
    showToast(result === false ? 'Could not post — check notification permission' : 'Test notification sent')
  }

  const permissions = status?.permissions || {}
  const notificationsOk = permissions.notifications === 'granted' && permissions.notificationsEnabledInSystem !== false
  const activityOk = permissions.activityRecognition === 'granted'
  const reminderCount = countWaterReminders(settings.water)
  const todaysQuote = getQuoteForWeekday(weekdayName())
  const sourceLabel = {
    counter: 'Hardware step counter',
    detector: 'Hardware step detector',
    accelerometer: 'Accelerometer (fallback)',
    none: 'No step sensor found'
  }[status?.stepSource] || '—'

  return (
    <div className="space-y-6">
      <Toast message={toastMessage} />
      <section className="rounded-3xl bg-white p-6 shadow-card md:p-8">
        <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-accent">Settings</p>
        <h1 className="mt-2 flex items-center gap-2 text-3xl font-extrabold text-navy">
          <Bell className="h-7 w-7 text-accent" aria-hidden="true" />
          Notifications & Tracking
        </h1>
        <p className="mt-2 max-w-2xl text-sm font-semibold leading-6 text-slate-500">
          Step tracking, water reminders and your daily motivation quote.
        </p>
      </section>

      {!native && (
        <p className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-800">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Step counting and scheduled reminders run in the MyFit Android app. Goals set here are saved on this device.
        </p>
      )}

      {error && (
        <p className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700">{error}</p>
      )}

      {native && (
        <SectionCard icon={ShieldCheck} tone="bg-slate-100 text-navy" title="Permissions">
          <Row title="Notifications" description="Needed for water reminders and the daily quote.">
            <StatusPill ok={notificationsOk} />
            {!notificationsOk && <SmallButton onClick={() => requestPermission('notifications')}>Allow</SmallButton>}
          </Row>
          <Row title="Physical activity" description="Needed to read your phone's step sensor.">
            <StatusPill ok={activityOk} />
            {!activityOk && <SmallButton onClick={() => requestPermission('activity')}>Allow</SmallButton>}
          </Row>
          <Row
            title="Exact reminder times"
            description="Without this, Android may deliver reminders late (the 07:00 quote by up to an hour)."
          >
            <StatusPill ok={Boolean(permissions.exactAlarms)} />
            {!permissions.exactAlarms && (
              <SmallButton onClick={() => callNative('openSettings', { target: 'exactAlarm' })}>Allow</SmallButton>
            )}
          </Row>
          <Row
            title="Battery optimisation"
            description="Optional. Exempting MyFit makes background step counting more reliable."
          >
            <StatusPill ok={Boolean(permissions.ignoringBatteryOptimizations)} okLabel="Unrestricted" badLabel="Optimised" />
            {!permissions.ignoringBatteryOptimizations && (
              <SmallButton onClick={() => callNative('openSettings', { target: 'battery' })}>Change</SmallButton>
            )}
          </Row>
        </SectionCard>
      )}

      <SectionCard icon={Footprints} tone="bg-emerald-50 text-emerald-700" title="Step tracking">
        {native && (
          <>
            <Row title="Status" description={`Sensor: ${sourceLabel}`}>
              <StatusPill
                ok={settings.steps.enabled && activityOk && status?.stepSource !== 'none'}
                okLabel={status?.backgroundServiceRunning ? 'Tracking (background)' : 'Tracking'}
                badLabel={!settings.steps.enabled ? 'Off' : !activityOk ? 'Needs permission' : 'Unavailable'}
              />
            </Row>
            <Row title="Automatic step tracking">
              <Toggle
                label="Automatic step tracking"
                checked={settings.steps.enabled}
                onChange={(enabled) => update('steps', { enabled })}
              />
            </Row>
            <Row
              title="Count steps in the background"
              description="Android shows a silent “MyFit is counting your steps” notification while this runs. Tracking stops if you force-stop the app."
            >
              <Toggle
                label="Background step tracking"
                checked={settings.steps.background}
                disabled={!settings.steps.enabled}
                onChange={(background) => update('steps', { background })}
              />
            </Row>
          </>
        )}
        <Row title="Daily step goal">
          <input
            type="number"
            min="500"
            max="100000"
            step="500"
            defaultValue={settings.steps.goal}
            key={`goal-${settings.steps.goal}`}
            onBlur={(event) => {
              const goal = Math.round(Number(event.target.value))
              if (goal >= 500 && goal <= 100000) update('steps', { goal })
              else event.target.value = settings.steps.goal
            }}
            className={`${inputClass} w-28`}
            aria-label="Daily step goal"
          />
        </Row>
        <Row title="Stride length" description="Used to calculate distance. Average adult: 0.65–0.80 m.">
          <input
            type="number"
            min="0.3"
            max="1.5"
            step="0.01"
            defaultValue={settings.steps.strideM}
            key={`stride-${settings.steps.strideM}`}
            onBlur={(event) => {
              const strideM = Number(event.target.value)
              if (strideM >= 0.3 && strideM <= 1.5) update('steps', { strideM })
              else event.target.value = settings.steps.strideM
            }}
            className={`${inputClass} w-24`}
            aria-label="Stride length in metres"
          />
          <span className="text-xs font-bold text-slate-500">m</span>
        </Row>
      </SectionCard>

      <SectionCard icon={Droplets} tone="bg-blue-50 text-blue-700" title="Water reminders">
        {native && (
          <>
            <Row
              title="Water reminders"
              description={
                settings.water.remindersEnabled
                  ? `${reminderCount} reminders per day · next: ${formatNext(status?.waterNextAt)}`
                  : 'Off'
              }
            >
              <Toggle
                label="Water reminders"
                checked={settings.water.remindersEnabled}
                onChange={(remindersEnabled) => update('water', { remindersEnabled })}
              />
            </Row>
            <Row title="Remind me every">
              <select
                value={settings.water.intervalMinutes}
                disabled={!settings.water.remindersEnabled}
                onChange={(event) => update('water', { intervalMinutes: Number(event.target.value) })}
                className={inputClass}
                aria-label="Reminder interval"
              >
                {INTERVAL_OPTIONS.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes < 60 ? `${minutes} minutes` : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`}
                  </option>
                ))}
              </select>
            </Row>
            <Row title="Start time">
              <input
                type="time"
                value={settings.water.startTime}
                disabled={!settings.water.remindersEnabled}
                onChange={(event) => updateTimeRange({ startTime: event.target.value })}
                className={inputClass}
                aria-label="Water reminder start time"
              />
            </Row>
            <Row title="End time">
              <input
                type="time"
                value={settings.water.endTime}
                disabled={!settings.water.remindersEnabled}
                onChange={(event) => updateTimeRange({ endTime: event.target.value })}
                className={inputClass}
                aria-label="Water reminder end time"
              />
            </Row>
            <Row title="“I Drank” logs" description="Amount recorded when you tap the notification button.">
              <select
                value={settings.water.reminderAmountMl}
                onChange={(event) => update('water', { reminderAmountMl: Number(event.target.value) })}
                className={inputClass}
                aria-label="Amount logged by I Drank"
              >
                {[150, 200, 250, 300, 500, 750].map((amount) => (
                  <option key={amount} value={amount}>
                    {amount} ml
                  </option>
                ))}
              </select>
            </Row>
          </>
        )}
        <Row title="Daily water goal">
          <input
            type="number"
            min="250"
            max="10000"
            step="50"
            defaultValue={settings.water.goalMl}
            key={settings.water.goalMl}
            onBlur={(event) => {
              const goalMl = Math.round(Number(event.target.value))
              if (goalMl >= 250 && goalMl <= 10000) update('water', { goalMl })
              else event.target.value = settings.water.goalMl
            }}
            className={`${inputClass} w-28`}
            aria-label="Daily water goal in ml"
          />
          <span className="text-xs font-bold text-slate-500">ml</span>
        </Row>
        {native && (
          <Row title="Test" description="Shows a water reminder now. Tapping “I Drank” on it logs real water.">
            <SmallButton onClick={() => sendTest('water')}>Send test reminder</SmallButton>
          </Row>
        )}
      </SectionCard>

      <SectionCard icon={Flame} tone="bg-pink-50 text-accent" title="Daily motivation">
        {native ? (
          <>
            <Row
              title="Daily quote notification"
              description={settings.quote.enabled ? `Next: ${formatNext(status?.quoteNextAt)}` : 'Off'}
            >
              <Toggle
                label="Daily quote notification"
                checked={settings.quote.enabled}
                onChange={(enabled) => update('quote', { enabled })}
              />
            </Row>
            <Row title="Notification time">
              <input
                type="time"
                value={settings.quote.time}
                disabled={!settings.quote.enabled}
                onChange={(event) => event.target.value && update('quote', { time: event.target.value })}
                className={inputClass}
                aria-label="Daily quote time"
              />
            </Row>
            <Row title="Today's quote" description={`“${todaysQuote.text}”${todaysQuote.author ? ` — ${todaysQuote.author}` : ''}`}>
              <SmallButton onClick={() => sendTest('quote')}>Send test</SmallButton>
            </Row>
          </>
        ) : (
          <Row title="Daily quote notification" description="Available in the MyFit Android app." />
        )}
      </SectionCard>
    </div>
  )
}
