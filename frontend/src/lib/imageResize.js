// Resizes a photo on the device before upload: longest edge at most
// `maxEdge` px, re-encoded as JPEG. Keeps uploads small (well under the 2 MB
// server limit), fast on mobile data, and cheap in AI tokens.
const DEFAULT_MAX_EDGE = 1000
const DEFAULT_QUALITY = 0.8
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

async function loadBitmap(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      // Applies the photo's EXIF orientation so portrait shots stay upright.
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      // Fall through to the <img> path (e.g. older WebViews).
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('This file could not be read as an image.'))
    }
    image.src = url
  })
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not compress the photo.'))),
      'image/jpeg',
      quality
    )
  })
}

export async function resizeImageToJpeg(file, { maxEdge = DEFAULT_MAX_EDGE, quality = DEFAULT_QUALITY } = {}) {
  if (!file || !file.type?.startsWith('image/')) {
    throw new Error('Please choose a photo (JPEG, PNG or WebP).')
  }

  const bitmap = await loadBitmap(file)
  const width = bitmap.width || bitmap.naturalWidth
  const height = bitmap.height || bitmap.naturalHeight

  if (!width || !height) {
    throw new Error('This file could not be read as an image.')
  }

  const scale = Math.min(1, maxEdge / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)

  const context = canvas.getContext('2d')
  // JPEG has no transparency; paint white so transparent PNGs don't go black.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()

  let blob = await canvasToBlob(canvas, quality)

  // Very detailed photos can still be large; step quality down if needed.
  for (let q = quality - 0.15; blob.size > MAX_UPLOAD_BYTES && q >= 0.4; q -= 0.15) {
    blob = await canvasToBlob(canvas, q)
  }

  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error('Photo is too large even after compression. Please try another photo.')
  }

  return blob
}
