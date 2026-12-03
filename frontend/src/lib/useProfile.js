import { useCallback, useEffect, useState } from 'react'
import { api } from './api.js'
import { resizeImageToJpeg } from './imageResize.js'

// Profile photos are shown at most ~56 px; 512 px keeps them sharp on any
// screen while staying far below the server's 1 MB limit.
const PROFILE_PHOTO_MAX_EDGE = 512

export function useProfile() {
  const [profile, setProfile] = useState(null)
  const [isLoading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const data = await api.getProfile()
      setProfile(data)
      setError('')
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  async function uploadImage(file) {
    setError('')

    try {
      const resized = await resizeImageToJpeg(file, { maxEdge: PROFILE_PHOTO_MAX_EDGE, quality: 0.85 })
      const updated = await api.uploadProfileImage(resized)
      setProfile(updated)
      return true
    } catch (uploadError) {
      setError(uploadError.message)
      return false
    }
  }

  async function updateName(name) {
    setError('')

    try {
      const updated = await api.updateProfile(name)
      setProfile(updated)
      return true
    } catch (updateError) {
      setError(updateError.message)
      return false
    }
  }

  return { profile, isLoading, error, refresh, uploadImage, updateName }
}
