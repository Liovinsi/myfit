import { Router } from 'express'
import multer from 'multer'
import {
  getProfile,
  getProfileImage,
  MAX_PROFILE_IMAGE_BYTES,
  updateProfile,
  uploadProfileImage
} from '../controllers/profileController.js'
import { ALLOWED_IMAGE_TYPES } from '../utils/foodScanValidation.js'

// Memory storage only: the photo is checked and then stored in MongoDB; it is
// never written to the server's disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PROFILE_IMAGE_BYTES, files: 1, fields: 5 },
  fileFilter(_req, file, cb) {
    if (!ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      const error = new Error('Only JPEG, PNG or WebP photos are supported.')
      error.code = 'INVALID_IMAGE_TYPE'
      return cb(error)
    }
    cb(null, true)
  }
}).single('image')

function uploadImage(req, res, next) {
  upload(req, res, (error) => {
    if (!error) {
      return next()
    }

    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ code: 'IMAGE_TOO_LARGE', message: 'Photo is too large (max 1 MB).' })
    }

    if (error.code === 'INVALID_IMAGE_TYPE') {
      return res.status(415).json({ code: 'INVALID_IMAGE_TYPE', message: error.message })
    }

    return res.status(400).json({ code: 'UPLOAD_FAILED', message: 'Photo upload failed. Please try again.' })
  })
}

const router = Router()

router.get('/', getProfile)
router.put('/', updateProfile)
router.get('/image', getProfileImage)
router.post('/image', uploadImage, uploadProfileImage)

export default router
