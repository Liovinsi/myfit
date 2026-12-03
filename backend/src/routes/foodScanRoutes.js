import { Router } from 'express'
import multer from 'multer'
import { createFoodScanController } from '../controllers/foodScanController.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { ALLOWED_IMAGE_TYPES } from '../utils/foodScanValidation.js'

export const MAX_SCAN_IMAGE_BYTES = 2 * 1024 * 1024

// Memory storage only: the photo never touches disk or the database.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SCAN_IMAGE_BYTES, files: 1, fields: 5 },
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
      return res.status(413).json({ code: 'IMAGE_TOO_LARGE', message: 'Photo is too large (max 2 MB). Please try again.' })
    }

    if (error.code === 'INVALID_IMAGE_TYPE') {
      return res.status(415).json({ code: 'INVALID_IMAGE', message: error.message })
    }

    return res.status(400).json({ code: 'INVALID_UPLOAD', message: 'Upload a single photo in the "image" field.' })
  })
}

export function createFoodScanRouter(options = {}) {
  const controller = createFoodScanController(options)
  const router = Router()

  const analyzeLimiter = rateLimit({
    windowMs: 60_000,
    max: options.analyzePerMinute ?? 3,
    message: 'Too many scans at once. Please wait a minute and try again.'
  })
  const confirmLimiter = rateLimit({
    windowMs: 60_000,
    max: options.confirmPerMinute ?? 20,
    message: 'Too many requests. Please wait a minute and try again.'
  })

  router.get('/usage', controller.getUsage)
  router.post('/analyze', analyzeLimiter, uploadImage, controller.analyzePhoto)
  router.post('/confirm', confirmLimiter, controller.confirmScan)

  return router
}

export default createFoodScanRouter()
