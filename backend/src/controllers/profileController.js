import Profile from '../models/Profile.js'
import ProfileImage from '../models/ProfileImage.js'
import { sniffImageType } from '../utils/foodScanValidation.js'

// The app resizes photos to ~512 px JPEG before upload (well under 200 KB);
// this is the hard server-side limit.
export const MAX_PROFILE_IMAGE_BYTES = 1024 * 1024

export const PROFILE_IMAGE_PATH = '/api/profile/image'

function profileImageUrl(updatedAt) {
  return `${PROFILE_IMAGE_PATH}?v=${new Date(updatedAt).getTime()}`
}

async function getOrCreateProfile() {
  let profile = await Profile.findOne()

  if (!profile) {
    profile = await Profile.create({ name: 'Vidya' })
  }

  // Photos used to live on the server's disk under /uploads, which Render
  // wipes on every restart, so such links are already broken. Treat them as
  // "no photo" so the app shows the default avatar.
  if (profile.imageUrl && profile.imageUrl.startsWith('/uploads/')) {
    profile.imageUrl = ''
    await profile.save()
  }

  return profile
}

export async function getProfile(_req, res, next) {
  try {
    res.json(await getOrCreateProfile())
  } catch (error) {
    next(error)
  }
}

export async function updateProfile(req, res, next) {
  try {
    const profile = await getOrCreateProfile()

    if (typeof req.body.name === 'string' && req.body.name.trim()) {
      profile.name = req.body.name.trim()
    }

    await profile.save()
    res.json(profile)
  } catch (error) {
    next(error)
  }
}

export async function uploadProfileImage(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ code: 'IMAGE_REQUIRED', message: 'An image file is required' })
    }

    // The client's mimetype is only a claim; the bytes must really be an image
    // of the claimed type.
    const detectedType = sniffImageType(req.file.buffer)

    if (!detectedType || detectedType !== req.file.mimetype) {
      return res
        .status(415)
        .json({ code: 'INVALID_IMAGE_CONTENT', message: 'This file is not a valid JPEG, PNG or WebP photo.' })
    }

    const image = await ProfileImage.findOneAndUpdate(
      { key: 'profile' },
      { $set: { data: req.file.buffer, contentType: detectedType, size: req.file.size } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true, projection: { data: 0 } }
    )

    const profile = await getOrCreateProfile()
    profile.imageUrl = profileImageUrl(image.updatedAt)
    await profile.save()

    res.json(profile)
  } catch (error) {
    next(error)
  }
}

export async function getProfileImage(req, res, next) {
  try {
    // Not .lean(): a hydrated document gives the bytes as a Buffer.
    const image = await ProfileImage.findOne({ key: 'profile' })

    if (!image) {
      return res.status(404).json({ message: 'No profile photo' })
    }

    const bytes = Buffer.from(image.data)

    res.set({
      'Content-Type': image.contentType,
      'Content-Length': String(bytes.length),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition': 'inline; filename="profile-photo"',
      // Versioned URLs (?v=<updatedAt>) never change content, so they can be
      // cached; an unversioned request always revalidates.
      'Cache-Control': req.query.v ? 'private, max-age=31536000, immutable' : 'no-cache'
    })

    res.send(bytes)
  } catch (error) {
    next(error)
  }
}
