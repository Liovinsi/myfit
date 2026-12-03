import { Camera, User } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { resolveAssetUrl } from '../../lib/api.js'
import { useProfile } from '../../lib/useProfile.js'

export default function ProfileAvatar({ compact = false }) {
  const { profile, uploadImage, error } = useProfile()
  const fileInputRef = useRef(null)
  const [isUploading, setUploading] = useState(false)
  // Set when the photo can't be loaded (e.g. deleted or offline) so the
  // default avatar is shown instead of a broken image.
  const [failedImageUrl, setFailedImageUrl] = useState('')
  const [visibleError, setVisibleError] = useState('')

  useEffect(() => {
    setVisibleError(error)

    if (!error) {
      return undefined
    }

    const timeoutId = setTimeout(() => setVisibleError(''), 6000)
    return () => clearTimeout(timeoutId)
  }, [error])

  async function handleFileChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) {
      return
    }

    setUploading(true)
    await uploadImage(file)
    setUploading(false)
  }

  const resolvedImageUrl = profile?.imageUrl ? resolveAssetUrl(profile.imageUrl) : ''
  const imageUrl = resolvedImageUrl && resolvedImageUrl !== failedImageUrl ? resolvedImageUrl : ''
  const name = profile?.name || 'Vidya'
  const sizeClasses = compact ? 'h-10 w-10' : 'h-14 w-14'

  return (
    <div className={`relative flex items-center gap-3 ${compact ? '' : 'rounded-2xl bg-slate-50 p-3'}`}>
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className={`group relative shrink-0 overflow-hidden rounded-full border-2 border-white shadow-sm ring-2 ring-slate-200 ${sizeClasses}`}
        aria-label="Update profile photo"
        title="Update profile photo"
      >
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={name}
            className="h-full w-full object-cover"
            onError={() => setFailedImageUrl(imageUrl)}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-navy text-white">
            <User className={compact ? 'h-5 w-5' : 'h-6 w-6'} aria-hidden="true" />
          </span>
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-slate-950/50 opacity-0 transition group-hover:opacity-100">
          <Camera className="h-4 w-4 text-white" aria-hidden="true" />
        </span>
      </button>
      {!compact && (
        <div className="min-w-0">
          <p className="truncate text-sm font-extrabold text-navy">{name}</p>
          <p className="text-xs font-semibold text-slate-500">{isUploading ? 'Uploading...' : 'Tap photo to change'}</p>
        </div>
      )}
      {visibleError && (
        <p
          role="alert"
          className={`${
            compact ? 'absolute right-0 top-12 z-30 w-56' : 'absolute left-0 right-0 top-full z-10 mt-1'
          } rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 shadow-sm ring-1 ring-red-200`}
        >
          {visibleError}
        </p>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  )
}
