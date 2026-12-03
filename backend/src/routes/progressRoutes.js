import { withDateValidation } from '../utils/dateKey.js'
import { Router } from 'express'
import { getProgressHistory } from '../controllers/progressController.js'

const router = withDateValidation(Router())

router.get('/history', getProgressHistory)

export default router
