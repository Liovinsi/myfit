import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { onHealthSettingsChange } from '../../lib/healthSettings.js'
import {
  MyFitNative,
  applyNativeConfig,
  importNativeWaterEntries,
  requestHealthPermissions,
  runHealthSync
} from '../../lib/healthSync.js'
import { callNative, isNativeHealthAvailable } from '../../lib/native/myfitNative.js'

const ONBOARDED_KEY = 'myfit-health-permissions-asked-v1'
const SYNC_INTERVAL_MS = 5 * 60 * 1000

// Invisible app-level component: keeps native reminders in sync with the
// settings, imports notification actions, syncs to the backend, and opens
// the right screen when a notification is tapped.
export default function HealthBridge() {
  const navigate = useNavigate()

  useEffect(() => {
    const native = isNativeHealthAvailable()
    const handles = []
    let disposed = false

    async function start() {
      if (native) {
        if (!localStorage.getItem(ONBOARDED_KEY)) {
          localStorage.setItem(ONBOARDED_KEY, 'true')
          await requestHealthPermissions()
        }

        await applyNativeConfig()

        const launch = await callNative('getLaunchRoute', undefined, null)
        if (launch?.route && !disposed) {
          navigate(launch.route)
        }

        handles.push(
          await MyFitNative.addListener('openRoute', (event) => {
            if (event?.route) navigate(event.route)
          }),
          await MyFitNative.addListener('appResumed', () => runHealthSync()),
          await MyFitNative.addListener('waterLogged', () => {
            importNativeWaterEntries().then(() => runHealthSync())
          })
        )

        if (disposed) {
          handles.forEach((handle) => handle?.remove()) // unmounted while awaiting
        }
      }

      runHealthSync()
    }

    start()

    const unsubscribeSettings = onHealthSettingsChange((settings) => {
      if (native) applyNativeConfig(settings)
    })

    const onVisible = () => {
      if (document.visibilityState === 'visible') runHealthSync()
    }
    const onOnline = () => runHealthSync()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    const intervalId = setInterval(() => runHealthSync(), SYNC_INTERVAL_MS)

    return () => {
      disposed = true
      unsubscribeSettings()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      clearInterval(intervalId)
      handles.forEach((handle) => handle?.remove())
    }
  }, [navigate])

  return null
}
