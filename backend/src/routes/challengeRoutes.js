import { withDateValidation } from '../utils/dateKey.js'
import { Router } from 'express'
import { getTodayChallenges, getWeeklyChallenges } from '../controllers/challengeController.js'

const router = withDateValidation(Router())

router.get('/today', getTodayChallenges)
router.get('/weekly', getWeeklyChallenges)

export default router
