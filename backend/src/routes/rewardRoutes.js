import { withDateValidation } from '../utils/dateKey.js'
import { Router } from 'express'
import { getRewards, getRewardsForDate } from '../controllers/rewardController.js'

const router = withDateValidation(Router())

router.get('/', getRewards)
router.get('/:date', getRewardsForDate)

export default router
