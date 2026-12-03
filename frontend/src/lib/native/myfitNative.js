import { Capacitor, registerPlugin } from '@capacitor/core'

// Custom Kotlin plugin: frontend/android/app/src/main/java/com/inkyank/myfit/health/MyFitNativePlugin.kt
export const MyFitNative = registerPlugin('MyFitNative')

export function isNativeHealthAvailable() {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('MyFitNative')
}

// Wraps a plugin call so web builds (and older APKs without the plugin) get
// `fallback` instead of an exception.
export async function callNative(method, options, fallback = null) {
  if (!isNativeHealthAvailable()) {
    return fallback
  }

  try {
    return await MyFitNative[method](options)
  } catch (error) {
    console.warn(`MyFitNative.${method} failed:`, error)
    return fallback
  }
}
